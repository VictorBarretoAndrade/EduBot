

# Import necessary libraries
import logging
from flask import Blueprint, g, request
from edubot.api.http import get_payload
from peewee import PeeweeException, fn # ORM library
import json

# Import ORM classes used in the routes
from edubot.data.models.students import Students
from edubot.data.models.courses import Courses

# MELHORIA (4.2): token de sessão emitido no login (ver api/auth.py)
# Fase 4d (A5): verificação por hash PBKDF2 + upgrade-on-login do seed legado
# A.3: rate-limit contra força bruta (RA enumerável, senha do seed = RA)
from edubot.api.auth import (MAX_LOGIN_ID_CHARS, generate_token, hash_password, is_hashed,
                             login_throttled, password_login_enabled,
                             record_login_failure, require_auth, verify_password)

from edubot.services import access_log

# Create a route blueprint as a reusable component
app_login = Blueprint('login', __name__)

def _find_account(login):
    """Conta ativa pelo RA; se não houver, pelo nome, desde que seja de uma pessoa só."""
    active = Students.deactivated_at.is_null()
    by_ra = Students.select().where((fn.LOWER(Students.ra) == login.lower()) & active).first()
    if by_ra is not None:
        return by_ra
    # Contas da demonstração ficam fora: um visitante criaria um homônimo e travaria a entrada do aluno.
    by_name = list(Students.select().where((fn.LOWER(Students.student_name) == login.lower()) & active &
                                           Students.demo_kind.is_null()).limit(2))
    return by_name[0] if len(by_name) == 1 else None


# Define a route to verify if a user is in the database
@app_login.route("/login", methods=["POST"])
def login():
    if request.method == "POST":
        if not password_login_enabled():
            return json.dumps({"Error": "A entrada por RA e senha está desligada."}), 403
        try:
            # Retrieve the JSON payload sent by the front-end
            login_data = get_payload()

            # A.3: rate-limit por (RA, IP). Bloqueia força bruta antes de tocar o
            # banco. 429 com Retry-After.
            ra = str(login_data.get("ra", "")).strip()
            if not ra or len(ra) > MAX_LOGIN_ID_CHARS:
                return "Wrong RA or Password", 401

            if login_throttled(ra, request.remote_addr or "?"):
                return json.dumps({"Error": "Muitas tentativas. Tente novamente em instantes."}), 429, {"Retry-After": "60"}

            # Retrieve the student trying to log in (aceita RA ou nome de usuário)
            student = _find_account(ra)

            # Fase 4d (A5): a comparação em texto plano virou verificação por
            # hash. Senhas legadas do seed (texto plano) ainda são aceitas UMA
            # vez e imediatamente reescritas como hash (upgrade-on-login).
            password = login_data.get("password") or ""
            if not student or not verify_password(password, student.student_password):
                record_login_failure(request.remote_addr or "?")
                return "Wrong RA or Password", 401

            if not is_hashed(student.student_password):
                student.student_password = hash_password(password)
                student.save()

            access_log.record(student, access_log.PASSWORD)

            # G.2 (Plano 2) — conquistas retroativas: no login, desbloqueia o que
            # o aluno já cumpre (ex.: dados anteriores à gamificação). Best-effort.
            try:
                from edubot.services.gamification import check_achievements
                check_achievements(student.student_id)
            except Exception:
                pass
            
            # Retrieve the student's course
            course = Courses.select().where(Courses.course_id == student.course_id_id).first()
            
            ids = {
                # Admin sem curso: course é None -> course_id None (sem 500).
                "course_id": course.course_id if course is not None else None,
                "student_id": student.student_id
            }

            # MELHORIA (4.2): a signed session token is now returned along with the
            # IDs. The frontend stores it and sends "Authorization: Bearer <token>"
            # on subsequent requests, so protected routes know who is logged in.
            body = {
                "Message": "Logged successfully!",
                "ids": ids,
                "is_admin": student.is_admin,
                "role": getattr(student, "role", "aluno") or "aluno",
                "token": generate_token(student.student_id)
            }
            if student.must_change_password:
                body["must_change_password"] = True
            # Campo opcional: só aparece para contas de demo (como no demoRoute).
            demo_kind = getattr(student, "demo_kind", None)
            if demo_kind:
                body["demo"] = demo_kind
            return json.dumps(body), 200
        # Handle errors and return the error description
        except PeeweeException:
            logging.getLogger(__name__).exception("Erro de banco de dados")
            return json.dumps({"Error": "Erro interno"}), 500
    else:
        # Return a message if the HTTP method is not POST
        return "Wrong Request Methods. Only POST Allowed", 405


MIN_PASSWORD = 8


@app_login.route("/login/change-password", methods=["POST"])
@require_auth
def change_password():
    """Troca a própria senha (obrigatória no primeiro acesso com senha temporária)."""
    if not password_login_enabled():
        return json.dumps({"Error": "A entrada por RA e senha está desligada."}), 403
    data = get_payload()
    current, new = data.get("current"), data.get("new")
    if not isinstance(current, str) or not isinstance(new, str) or len(current) > 200:
        return json.dumps({"Error": "Informe a senha atual e a nova."}), 400
    if login_throttled(f"change:{g.student.student_id}", request.remote_addr or "?"):
        return json.dumps({"Error": "Muitas tentativas. Tente novamente em instantes."}), 429, {"Retry-After": "60"}
    if not verify_password(current, g.student.student_password):
        record_login_failure(request.remote_addr or "?")
        return json.dumps({"error": "wrong_password", "Error": "A senha atual não confere."}), 400
    if len(new.strip()) < MIN_PASSWORD or len(new) > 200 or new.strip().lower() == str(g.student.ra).lower() or new == current:
        return json.dumps({"error": "weak_password", "Error": "A nova senha precisa ter 8 caracteres ou mais e ser diferente da atual e da matrícula."}), 400
    try:
        Students.update(student_password=hash_password(new), must_change_password=False).where(
            Students.student_id == g.student.student_id).execute()
        return json.dumps({"ok": True}), 200
    except PeeweeException:
        logging.getLogger(__name__).exception("Erro de banco de dados")
        return json.dumps({"Error": "Erro interno"}), 500


# Plano 6 — "Esqueci minha senha". Não há e-mail cadastrado nem envio de e-mail
# na plataforma: o pedido vira um alerta para a coordenação/professor da turma
# (Minha turma), que gera uma senha temporária e a entrega ao aluno.
# A resposta é SEMPRE a mesma, exista a conta ou não (não revela quem é aluno).
FORGOT_TYPE = "redefinir_senha"


@app_login.route("/login/forgot-password", methods=["POST"])
def forgot_password():
    import datetime
    from edubot.data.models.alerts import Alerts

    if not password_login_enabled():
        return json.dumps({"Error": "A entrada por RA e senha está desligada."}), 403
    generic = json.dumps({"ok": True}), 202
    try:
        data = get_payload()
        ra = str(data.get("ra", "")).strip()
        if not ra:
            return json.dumps({"Error": "Informe seu RA ou usuário."}), 400
        if len(ra) > MAX_LOGIN_ID_CHARS:
            return generic      # não existe conta assim; mesma resposta de sempre
        if login_throttled(f"forgot:{ra}", request.remote_addr or "?"):
            return json.dumps({"Error": "Muitas tentativas. Tente novamente em instantes."}), 429, {"Retry-After": "60"}
        record_login_failure(request.remote_addr or "?")

        student = _find_account(ra)
        if student is None:
            return generic
        pending = (Alerts
                   .select()
                   .where((Alerts.student_id == student) &
                          (Alerts.type == FORGOT_TYPE) &
                          (Alerts.read == False))
                   .exists())
        if not pending:
            Alerts.create(
                student_id=student, type=FORGOT_TYPE, severity="media",
                message=f"{student.student_name} (RA {student.ra}) pediu para redefinir a senha.",
                message_en=f"{student.student_name} (ID {student.ra}) asked to reset their password.",
                created_at=datetime.datetime.now(), read=False)
        return generic
    except PeeweeException:
        logging.getLogger(__name__).exception("Erro de banco de dados")
        return json.dumps({"Error": "Erro interno"}), 500
