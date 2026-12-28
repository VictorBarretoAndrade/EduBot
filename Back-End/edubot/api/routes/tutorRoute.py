# MELHORIA (Roteiro Cena 4) — Painel do Tutor + Central de Alertas.
#
#   GET  /tutor/classes   -> "Minhas turmas": um bloco por (matéria, turma)
#   GET  /tutor/turma     -> alunos (com atividade) do curso do tutor + KPIs
#   GET  /tutor/alerts    -> alertas preventivos da turma
#   POST /tutor/evaluate  -> roda as regras do EduBot sobre a turma, gerando
#                            intervenções e alertas para alunos em risco
#
# Todas exigem token (@require_auth) E papel de tutor/admin (g.student.role).
import logging
from flask import Blueprint, g, request
from peewee import Case, JOIN, PeeweeException, fn
import json

from edubot.data.models.students import Students
from edubot.data.models.student_actions import StudentActions
from edubot.data.models.base import db
from edubot.data.models.ova_progress import OVAProgress
from edubot.data.models.attempts import Attempts
from edubot.data.models.alerts import Alerts
from edubot.data.models.competencies import Competencies
from edubot.data.models.subjects import Subjects
from edubot.data.models.offerings import Offerings
from edubot.data.models.student_mastery import StudentMastery
# Plano 5 (17.4): modelos usados só no rollup do gestor (/tutor/overview).
from edubot.data.models.answers import Answers
from edubot.data.models.questions import Questions
from edubot.data.models.interactions import Interactions
from edubot.data.models.learning_events import LearningEvents
from edubot.data.models.resource_progress import ResourceProgress
from edubot.data.models.tracking_sessions import TrackingSessions
from edubot.data.models.ova_section_progress import OVASectionProgress
from edubot.data.models.resources import Resources
from edubot.data.models.ovas import OVAs
from edubot.data.models.consents import Consents

from edubot.api.auth import require_auth, is_staff
from edubot.api.http import get_lang, get_payload
from edubot.i18n import tr
from edubot.data.models.review_schedule import ReviewSchedule
from edubot.services.coverage import coverage_gaps
from edubot.services import classes as classes_service
from edubot.services import rastreio
from edubot.services import student_actions
from edubot.services.atividade import atividade_do_aluno, videos_da_turma
from edubot.services.ova_content import competency_in_course, visible_in_course
from edubot.services.risk import compute_risk
from edubot.services.mastery import (status_from_mastery, mastery_trend,
                                     mastery_trend_batch,
                                     DEVELOPING_THRESHOLD, DEVELOPED_THRESHOLD)
from edubot.services.proactivity import evaluate_student, active_student_ids
# A15: inatividade vem da fonte única (multi-sinal). A cópia local antiga só
# olhava `interactions` — um aluno que lia e respondia quiz todo dia aparecia
# como "inativo" no painel do tutor.
# Plano 5 (17.3): build_student_profile monta o perfil detalhado de UM aluno
# para o professor — mesmo shape de /student/me, reuso total da lógica de métrica.
from edubot.services.student_context import (_days_without_access, build_student_profile,
                                             days_without_access_batch)

app_tutor = Blueprint("tutor", __name__)

# Máximo de alunos avaliados por requisição (proteção: o curso de exemplo tem 500)
MAX_TURMA = 60

# RAs dos alunos de demonstração calibrados que sempre pertencem à turma do professor
DEMO_RAS = ("1", "3", "5", "6", "Sanval", "Edon")


def _is_tutor():
    # A15/A.3: papel de gestão vem da fonte única (edubot.api.auth.is_staff).
    return is_staff(g.student)


class _ScopeError(Exception):
    """?class_id= / ?subject_id= inválido ou de outro curso."""


@app_tutor.errorhandler(_ScopeError)
def _handle_scope_error(err):
    return json.dumps({"Error": str(err)}), 404


def _int_arg(name):
    raw = request.args.get(name)
    if raw in (None, ""):
        return None
    try:
        return int(raw)
    except ValueError:
        raise _ScopeError("Turma ou matéria inválida")


def _valid_class(class_id):
    """Confere que a turma é do curso do professor (0 = alunos sem turma)."""
    if class_id in (None, classes_service.NO_CLASS):
        return class_id
    if classes_service.class_in_course(class_id, g.student.__data__.get("course_id")) is None:
        raise _ScopeError("Turma não encontrada")
    return class_id


def _class_arg():
    """?class_id= opcional: sem ele, as rotas valem para o curso todo (como antes)."""
    return _valid_class(_int_arg("class_id"))


def _class_cond(class_id):
    """Recorte de Students por turma, dentro do filtro de curso já aplicado."""
    if class_id is None:
        return Students.student_id.is_null(False)
    if class_id == classes_service.NO_CLASS:
        return Students.class_id.is_null()
    return Students.class_id == class_id


def _subject_arg():
    """?subject_id= opcional, só de matéria oferecida no curso do professor."""
    subject_id = _int_arg("subject_id")
    if subject_id is not None and not Offerings.select().where(
            (Offerings.course_id == g.student.__data__.get("course_id")) &
            (Offerings.subject_id == subject_id)).exists():
        raise _ScopeError("Matéria não encontrada")
    return subject_id


def _turma_students(class_id=None):
    course_id = g.student.course_id
    cond = ((Students.course_id == course_id) & (Students.role == "aluno") & _class_cond(class_id) &
            Students.deactivated_at.is_null())
    # Migration 026: no curso-sandbox do modo DEMO a turma é pequena e criada pelo
    # próprio coordenador — lista todo mundo, inclusive quem ainda não estudou.
    if getattr(course_id, "is_demo", False):
        return list(Students.select().where(cond).order_by(Students.student_id).limit(MAX_TURMA))
    # Turma cadastrada é uma lista fechada: mostra também quem ainda não entrou.
    if class_id:
        return classes_service.students_of(course_id, class_id)
    active = set(active_student_ids())  # fonte única (edubot.services.proactivity)
    if active:
        cond = cond & ((Students.student_id.in_(list(active))) | (Students.ra.in_(DEMO_RAS)))
    else:
        cond = cond & (Students.ra.in_(DEMO_RAS))

    query = (Students
             .select()
             .where(cond)
             .limit(MAX_TURMA))
    return list(query)


def _student_summary(student):
    consumo = (OVAProgress
               .select(fn.AVG(OVAProgress.perc_scrolled))
               .where(OVAProgress.student_id == student)
               .scalar())
    total = Attempts.select().where(Attempts.student_id == student).count()
    wrong = (Attempts
             .select()
             .where((Attempts.student_id == student) & (Attempts.is_correct == False))
             .count())
    abertos = (Alerts
               .select()
               .where((Alerts.student_id == student) & (Alerts.read == False))
               .count())

    dias = _days_without_access(student)
    consumo_perc = int(consumo) if consumo is not None else 0
    taxa_erro = round(wrong / total, 2) if total else None

    # Fase 3 — risco COMPOSTO. O critério anterior (taxa_erro > 0.5) não via o
    # aluno que sumiu (quem não tenta não erra) nem o que está esquecendo.
    vencidas = (ReviewSchedule
                .select()
                .where((ReviewSchedule.student_id == student) &
                       (ReviewSchedule.status == "vencida"))
                .count())
    caindo = sum(1 for t in mastery_trend(student.student_id).values()
                 if t["direcao"] == "down")
    risco = compute_risk(taxa_erro=taxa_erro, dias_sem_acesso=dias,
                         revisoes_vencidas=vencidas, consumo_perc=consumo_perc,
                         tendencia_queda=caindo)

    return {
        "student_id": student.student_id,
        "nome": student.student_name,
        "ra": student.ra,
        "dias_sem_acesso": dias,
        "consumo_percentual": consumo_perc,
        "taxa_erro": taxa_erro,
        "alertas_abertos": abertos,
        "revisoes_vencidas": vencidas,
        # `componentes`/`principal` explicam POR QUE o aluno está em risco — sem
        # isso o professor recebe um número e nenhuma pista de como agir.
        "risco": risco,
    }


def _student_summaries(students):
    """Mesmo resultado de `[_student_summary(s) for s in students]`, sem N+1 (B6).

    Cada métrica vem de UMA consulta agregada (GROUP BY aluno) para a turma toda,
    em vez de ~8 queries por aluno. A regra de risco é a mesma (`compute_risk`)."""
    students = list(students)
    ids = [s.student_id for s in students]
    if not ids:
        return []

    consumo = {sid: avg for sid, avg in (OVAProgress
               .select(OVAProgress.student_id, fn.AVG(OVAProgress.perc_scrolled))
               .where(OVAProgress.student_id.in_(ids))
               .group_by(OVAProgress.student_id).tuples())}
    tentativas = {sid: (total, int(wrong or 0)) for sid, total, wrong in (Attempts
                  .select(Attempts.student_id, fn.COUNT(Attempts.attempt_id),
                          fn.SUM(Case(None, [(Attempts.is_correct == False, 1)], 0)))
                  .where(Attempts.student_id.in_(ids))
                  .group_by(Attempts.student_id).tuples())}
    abertos = dict((Alerts
                    .select(Alerts.student_id, fn.COUNT(Alerts.alert_id))
                    .where((Alerts.student_id.in_(ids)) & (Alerts.read == False))
                    .group_by(Alerts.student_id).tuples()))
    vencidas = dict((ReviewSchedule
                     .select(ReviewSchedule.student_id, fn.COUNT(ReviewSchedule.review_id))
                     .where((ReviewSchedule.student_id.in_(ids)) &
                            (ReviewSchedule.status == "vencida"))
                     .group_by(ReviewSchedule.student_id).tuples()))
    dias_map = days_without_access_batch(ids)
    tendencias = mastery_trend_batch(ids)

    out = []
    for student in students:
        sid = student.student_id
        avg = consumo.get(sid)
        total, wrong = tentativas.get(sid, (0, 0))
        dias = dias_map.get(sid)
        consumo_perc = int(avg) if avg is not None else 0
        taxa_erro = round(wrong / total, 2) if total else None
        n_vencidas = vencidas.get(sid, 0)
        caindo = sum(1 for t in tendencias.get(sid, {}).values() if t["direcao"] == "down")
        risco = compute_risk(taxa_erro=taxa_erro, dias_sem_acesso=dias,
                             revisoes_vencidas=n_vencidas, consumo_perc=consumo_perc,
                             tendencia_queda=caindo)
        out.append({
            "student_id": sid,
            "nome": student.student_name,
            "ra": student.ra,
            "dias_sem_acesso": dias,
            "consumo_percentual": consumo_perc,
            "taxa_erro": taxa_erro,
            "alertas_abertos": abertos.get(sid, 0),
            "revisoes_vencidas": n_vencidas,
            "risco": risco,
        })
    return out


def _apply_subject(rows, subject_id):
    """Consumo e taxa de erro só da matéria aberta. O `risco` continua sendo o do
    aluno no curso inteiro: duas definições de risco na plataforma confundiriam."""
    ids = [r["student_id"] for r in rows]
    if not ids:
        return rows
    # Média sobre TODOS os módulos da matéria: contar só os abertos dava 100% a quem
    # leu um de dois.
    da_materia = (OVAs.subject_id == subject_id) & visible_in_course(g.student.course_id_id)
    modulos = OVAs.select().where(da_materia).count()
    consumo = {sid: (lido or 0) / modulos for sid, lido in (OVAProgress
               .select(OVAProgress.student_id, fn.SUM(OVAProgress.perc_scrolled))
               .join(OVAs, on=(OVAProgress.ova_id == OVAs.ova_id))
               .where(OVAProgress.student_id.in_(ids) & da_materia)
               .group_by(OVAProgress.student_id).tuples())} if modulos else {}
    erros = {sid: (total, int(wrong or 0)) for sid, total, wrong in (Attempts
             .select(Attempts.student_id, fn.COUNT(Attempts.attempt_id),
                     fn.SUM(Case(None, [(Attempts.is_correct == False, 1)], 0)))
             .join(Questions, on=(Attempts.question_id == Questions.question_id))
             .join(Competencies, on=(Questions.competency_id == Competencies.competency_id))
             .where(Attempts.student_id.in_(ids) & (Competencies.subject_id == subject_id))
             .group_by(Attempts.student_id).tuples())}
    for r in rows:
        total, wrong = erros.get(r["student_id"], (0, 0))
        r["consumo_percentual"] = int(consumo.get(r["student_id"]) or 0)
        r["taxa_erro"] = round(wrong / total, 2) if total else None
    return rows


@app_tutor.route("/tutor/classes", methods=["GET"])
@require_auth
def tutor_classes():
    """"Minhas turmas" (modelo Canvas): um bloco por matéria e turma que a cursa.

    Curso sem turmas cadastradas devolve um bloco por matéria com class_id 0 e o
    nome do curso, para a tela nunca ficar vazia."""
    if not _is_tutor():
        return json.dumps({"Error": "Acesso restrito a tutores."}), 403
    try:
        course = g.student.course_id
        if course is None:
            return json.dumps({"turmas": []}), 200
        if course.is_demo:
            # Turma-sandbox criada antes da migration_028: ganha as turmas aqui.
            from edubot.services import demo
            demo.ensure_classes(course)
        cards = classes_service.class_cards(course, get_lang(), _turma_students, _student_summaries)
        return json.dumps({"turmas": cards}, default=str), 200
    except PeeweeException:
        logging.getLogger(__name__).exception("Erro de banco de dados")
        return json.dumps({"Error": "Erro interno"}), 500


@app_tutor.route("/tutor/turma", methods=["GET"])
@require_auth
def tutor_turma():
    if not _is_tutor():
        return json.dumps({"Error": "Acesso restrito a tutores."}), 403
    try:
        subject_id = _subject_arg()
        alunos = _student_summaries(_turma_students(_class_arg()))
        if subject_id is not None:
            alunos = _apply_subject(alunos, subject_id)
        # Último contato da equipe, para dois professores não chamarem o mesmo aluno.
        contatos = student_actions.last_contacts([a["student_id"] for a in alunos])
        for a in alunos:
            if a["student_id"] in contatos:
                a["ultimo_contato"] = contatos[a["student_id"]]
        # ordena por mais críticos primeiro (mais alertas, depois menos consumo)
        alunos.sort(key=lambda a: (-a["alertas_abertos"], a["consumo_percentual"]))
        return json.dumps({"total": len(alunos), "alunos": alunos}, default=str), 200
    except PeeweeException:
        logging.getLogger(__name__).exception("Erro de banco de dados")
        return json.dumps({"Error": "Erro interno"}), 500


@app_tutor.route("/tutor/alerts", methods=["GET"])
@require_auth
def tutor_alerts():
    if not _is_tutor():
        return json.dumps({"Error": "Acesso restrito a tutores."}), 403
    try:
        lang = get_lang()
        course_id = g.student.course_id
        rows = (Alerts
                .select(Alerts, Students)
                .join(Students)
                .where((Students.course_id == course_id) & _class_cond(_class_arg()) &
                       # Conta desativada sai das listas; o pedido de exclusão de dados, não.
                       (Students.deactivated_at.is_null() | (Alerts.type == "delete_request")) &
                       # B.5: itens da fila de aprovação vivem em /tutor/queue,
                       # não poluem a central de alertas informativos.
                       (Alerts.status != "aguardando_aprovacao"))
                .order_by(Alerts.created_at.desc())
                .limit(50))
        out = [{
            "alert_id": a.alert_id,
            "student_id": a.student_id.student_id,
            "aluno": a.student_id.student_name,
            "type": a.type,
            "message": tr(a.message, a.message_en, lang),
            "severity": a.severity,
            "created_at": str(a.created_at),
            "read": bool(a.read),
        } for a in rows]
        return json.dumps({"alertas": out}, default=str), 200
    except PeeweeException:
        logging.getLogger(__name__).exception("Erro de banco de dados")
        return json.dumps({"Error": "Erro interno"}), 500


# A.4 — marca um alerta como TRATADO (read=True).
#
# Sem isto, a dedup de alertas ("por tipo enquanto não lido", em
# proactivity.evaluate_student) congelava: o primeiro alerta de cada tipo ficava
# aberto para sempre e SUPRIMIA todos os futuros do mesmo tipo daquele aluno — a
# central de alertas do tutor parava de crescer após o primeiro dia.
@app_tutor.route("/tutor/alert/ack", methods=["POST"])
@require_auth
def tutor_alert_ack():
    if not _is_tutor():
        return json.dumps({"Error": "Acesso restrito a tutores."}), 403
    try:
        data = get_payload()
        alert_id = data.get("alert_id")
        # Só alertas de alunos do curso do tutor (não vaza/edita outra turma).
        alert = (Alerts
                 .select(Alerts, Students)
                 .join(Students)
                 .where((Alerts.alert_id == alert_id) &
                        (Students.course_id == g.student.course_id))
                 .first())
        if alert is None:
            return json.dumps({"Error": "Alerta não encontrado"}), 404
        with db.atomic():
            # Só a primeira vez registra: dois cliques não viram duas ações.
            if (Alerts.update(read=True)
                    .where((Alerts.alert_id == alert.alert_id) & (Alerts.read == False)).execute()):
                student_actions.record(alert.__data__["student_id"], g.student, "alerta_tratado",
                                       alert.message, alert_id=alert.alert_id)
        return json.dumps({"ok": True, "alert_id": alert_id}), 200
    except PeeweeException:
        logging.getLogger(__name__).exception("Erro de banco de dados")
        return json.dumps({"Error": "Erro interno"}), 500


@app_tutor.route("/tutor/reset-password", methods=["POST"])
@require_auth
def tutor_reset_password():
    """Plano 6 — atende o pedido "Esqueci minha senha": gera uma senha temporária
    para o aluno do alerta, mostrada UMA vez ao professor (que a entrega ao aluno).
    Só para alertas `redefinir_senha` de alunos do curso do professor."""
    if not _is_tutor():
        return json.dumps({"Error": "Acesso restrito a tutores."}), 403
    try:
        import secrets
        from edubot.api.auth import hash_password
        data = get_payload()
        alert = (Alerts
                 .select(Alerts, Students)
                 .join(Students)
                 .where((Alerts.alert_id == data.get("alert_id")) &
                        (Students.course_id == g.student.course_id))
                 .first())
        if alert is None:
            return json.dumps({"Error": "Alerta não encontrado"}), 404
        if alert.type != "redefinir_senha":
            return json.dumps({"Error": "Este alerta não é um pedido de senha."}), 400
        student = alert.student_id
        # Professor só redefine senha de ALUNO: "esqueci a senha" é público, então
        # qualquer um abre o pedido em nome de um admin, e quem atende recebe a senha.
        if is_staff(student) and (g.student.role or "aluno") != "admin":
            return json.dumps({"Error": "Só a coordenação redefine a senha desta conta."}), 403
        if student.deactivated_at is not None:
            return json.dumps({"Error": "Esta conta está desativada. Reative antes de redefinir a senha."}), 400
        # Sem caracteres ambíguos (0/O, 1/l/I): o professor vai ditar ou anotar.
        alphabet = "abcdefghjkmnpqrstuvwxyz23456789"
        temp = "".join(secrets.choice(alphabet) for _ in range(8))
        hashed = hash_password(temp)
        # B7: senha nova + alerta tratado gravam juntos (senão o pedido ficaria
        # aberto com a senha já trocada). O UPDATE condicional garante que cada
        # pedido gera uma senha só, mesmo com dois cliques ao mesmo tempo.
        with db.atomic():
            claimed = (Alerts.update(read=True)
                       .where((Alerts.alert_id == alert.alert_id) & (Alerts.read == False))
                       .execute())
            if claimed:
                (Students.update(student_password=hashed, must_change_password=True)
                 .where(Students.student_id == student.student_id).execute())
                student_actions.record(student.student_id, g.student, "senha_redefinida",
                                       alert_id=alert.alert_id)
        if not claimed:
            return json.dumps({"Error": "Este pedido já foi atendido. Peça ao aluno para solicitar de novo."}), 409
        return json.dumps({"ok": True, "aluno": student.student_name, "ra": student.ra,
                           "senha_temporaria": temp}), 200
    except PeeweeException:
        logging.getLogger(__name__).exception("Erro de banco de dados")
        return json.dumps({"Error": "Erro interno"}), 500


@app_tutor.route("/tutor/students", methods=["POST"])
@require_auth
def tutor_create_student():
    """Migration 026 — coordenador do modo DEMO cria um aluno na própria turma.

    Body: {nome, perfil?, class_id?} (sem class_id, entra na primeira turma). `perfil` (destaque | mediano | em_risco | inativo) gera
    um histórico de exemplo pelos serviços reais (BKT + regras da proatividade);
    sem perfil, o aluno nasce zerado. Devolve RA e senha UMA vez — com eles, dá
    para entrar como esse aluno na tela de login normal.
    Por ora só em curso DEMO: em curso real, as contas vêm da instituição."""
    if not _is_tutor():
        return json.dumps({"Error": "Acesso restrito a tutores."}), 403
    from edubot.services import demo
    if not demo.is_demo_course(g.student.course_id_id):
        return json.dumps({"Error": "Disponível só no modo DEMO."}), 403
    data = get_payload() or {}
    nome = str(data.get("nome") or "").strip()
    if not nome or len(nome) > 100:
        return json.dumps({"Error": "Informe o nome do aluno (até 100 caracteres)."}), 400
    perfil = data.get("perfil") or None
    if perfil is not None and perfil not in demo.PROFILES:
        return json.dumps({"Error": "Perfil inválido."}), 400
    if Students.select().where((Students.course_id == g.student.course_id) &
                               (Students.role == "aluno")).count() >= MAX_TURMA:
        return json.dumps({"Error": f"A turma de demonstração aceita até {MAX_TURMA} alunos."}), 400
    class_id = data.get("class_id") or None
    if class_id is not None:
        if isinstance(class_id, bool) or not isinstance(class_id, int):
            return json.dumps({"Error": "Turma inválida."}), 400
        _valid_class(class_id)
    try:
        student, senha = demo.create_student(g.student, nome, profile=perfil, class_id=class_id)
        return json.dumps({"ok": True, "aluno": _student_summary(student),
                           "ra": student.ra, "senha": senha}, default=str), 201
    except PeeweeException:
        logging.getLogger(__name__).exception("Erro de banco de dados")
        return json.dumps({"Error": "Erro interno"}), 500


@app_tutor.route("/tutor/mastery", methods=["GET"])
@require_auth
def tutor_mastery():
    """D.6 — heatmap turma × competência a partir de `student_mastery`.

    Devolve, para o curso do tutor:
      - `competencias`: por competência, média de domínio e distribuição
        (frágil / em desenvolvimento / desenvolvida) — o KPI da turma;
      - `matriz`: linha por aluno (com atividade) e célula por competência com
        o domínio estimado — o grid colorido do painel."""
    if not _is_tutor():
        return json.dumps({"Error": "Acesso restrito a tutores."}), 403
    try:
        lang = get_lang()
        course_id = g.student.course_id
        class_id, subject_id = _class_arg(), _subject_arg()
        offered = Offerings.course_id == course_id
        if subject_id is not None:
            offered = offered & (Offerings.subject_id == subject_id)

        # Competências do curso (colunas do heatmap), ordenadas POR ASSUNTO para o
        # front conseguir agrupar as colunas por disciplina (Plano 5).
        comps = list(Competencies
                     .select(Competencies.competency_id,
                             Competencies.competency_description,
                             Competencies.competency_description_en,
                             Subjects.subject_id.alias("subject_id"),
                             Subjects.subject_name.alias("subject_nome"),
                             Subjects.subject_name_en.alias("subject_nome_en"))
                     .join(Subjects, on=(Competencies.subject_id == Subjects.subject_id))
                     .join(Offerings, on=(Offerings.subject_id == Subjects.subject_id))
                     .where(offered & competency_in_course(g.student.__data__.get("course_id")))
                     .order_by(Subjects.subject_id, Competencies.competency_id)
                     .distinct()
                     .dicts())
        comp_meta = [{"competency_id": c["competency_id"],
                      "subject_id": c["subject_id"],
                      "subject_nome": tr(c["subject_nome"], c["subject_nome_en"], lang),
                      "nome": tr(c["competency_description"], c["competency_description_en"], lang)}
                     for c in comps]

        # Mastery da turma (1 query): student_mastery ∩ alunos do curso.
        # .dicts() devolve os ids crus das FKs (evita ambiguidade do join).
        rows = (StudentMastery
                .select(StudentMastery.student_id.alias("student_id"),
                        StudentMastery.competency_id.alias("competency_id"),
                        StudentMastery.p_mastery.alias("p_mastery"),
                        Students.student_name.alias("nome"))
                .join(Students, on=(StudentMastery.student_id == Students.student_id))
                .where((Students.course_id == course_id) & (Students.role == "aluno") &
                       _class_cond(class_id) & Students.deactivated_at.is_null())
                .dicts())
        if subject_id is not None:
            # Só quem tem domínio medido NESTA matéria entra na matriz dela.
            shown = {c["competency_id"] for c in comp_meta}
            rows = [r for r in rows if r["competency_id"] in shown]

        by_student = {}      # sid -> {nome, celulas:{cid:p}}
        by_comp = {}         # cid -> [p, ...]
        for r in rows:
            sid = r["student_id"]
            cid = r["competency_id"]
            p = r["p_mastery"]
            st = by_student.setdefault(sid, {"student_id": sid,
                                             "nome": r["nome"], "celulas": {}})
            st["celulas"][cid] = round(p, 2)
            by_comp.setdefault(cid, []).append(p)

        for c in comp_meta:
            vals = by_comp.get(c["competency_id"], [])
            c["n"] = len(vals)
            c["media"] = round(sum(vals) / len(vals), 2) if vals else None
            c["distribuicao"] = {
                "fragil": sum(1 for v in vals if v < DEVELOPING_THRESHOLD),
                "em_desenvolvimento": sum(1 for v in vals
                                          if DEVELOPING_THRESHOLD <= v < DEVELOPED_THRESHOLD),
                "desenvolvida": sum(1 for v in vals if v >= DEVELOPED_THRESHOLD),
            }

        matriz = [{
            "student_id": s["student_id"],
            "nome": s["nome"],
            "celulas": [{"competency_id": c["competency_id"],
                         "p_mastery": s["celulas"].get(c["competency_id"]),
                         "status": status_from_mastery(s["celulas"].get(c["competency_id"]))}
                        for c in comp_meta],
        } for s in sorted(by_student.values(), key=lambda x: x["nome"])]

        return json.dumps({"competencias": comp_meta, "matriz": matriz}, default=str), 200
    except PeeweeException:
        logging.getLogger(__name__).exception("Erro de banco de dados")
        return json.dumps({"Error": "Erro interno"}), 500


# ---------------------------------------------------------------------------
# B.5 — Fila de aprovação: ações de tier alto do agente esperam o tutor.
# ---------------------------------------------------------------------------
def _execute_proposed_action(alert):
    """Executa a `proposed_action` de um item da fila ao ser aprovado. Hoje:
    intervenção assinada 'do seu tutor'. Retorna um resumo do que foi feito."""
    import datetime
    from edubot.data.models.interventions import Interventions
    from edubot.services.events import emit

    action = alert.proposed_action or {}
    if action.get("type") == "intervencao_do_tutor":
        it = Interventions.create(
            student_id=alert.student_id, date=datetime.date.today(),
            type="mensagem_tutor", description=action.get("mensagem_aluno", ""),
            result="pendente")
        emit(alert.student_id, "received_intervention", "intervention",
             it.intervention_id, tipo="mensagem_tutor", trigger="tutor_approval")
        return {"intervention_id": it.intervention_id}
    return {}


def _queue_alert(alert_id):
    """Item da fila (aguardando_aprovacao) do curso do tutor, ou None."""
    return (Alerts
            .select(Alerts, Students)
            .join(Students)
            .where((Alerts.alert_id == alert_id) &
                   (Students.course_id == g.student.course_id) &
                   Students.deactivated_at.is_null() &
                   (Alerts.status == "aguardando_aprovacao"))
            .first())


@app_tutor.route("/tutor/queue", methods=["GET"])
@require_auth
def tutor_queue():
    """Ações propostas pelo EduBot que aguardam aprovação do tutor (B.5)."""
    if not _is_tutor():
        return json.dumps({"Error": "Acesso restrito a tutores."}), 403
    try:
        lang = get_lang()
        rows = (Alerts
                .select(Alerts, Students)
                .join(Students)
                .where((Students.course_id == g.student.course_id) & _class_cond(_class_arg()) &
                       Students.deactivated_at.is_null() &
                       (Alerts.status == "aguardando_aprovacao"))
                .order_by(Alerts.created_at.desc())
                .limit(50))
        out = [{
            "alert_id": a.alert_id,
            "student_id": a.student_id.student_id,
            "aluno": a.student_id.student_name,
            "type": a.type,
            "message": tr(a.message, a.message_en, lang),
            "severity": a.severity,
            "proposed_action": a.proposed_action,
            "created_at": str(a.created_at),
        } for a in rows]
        return json.dumps({"fila": out}, default=str), 200
    except PeeweeException:
        logging.getLogger(__name__).exception("Erro de banco de dados")
        return json.dumps({"Error": "Erro interno"}), 500


@app_tutor.route("/tutor/queue/approve", methods=["POST"])
@require_auth
def tutor_queue_approve():
    if not _is_tutor():
        return json.dumps({"Error": "Acesso restrito a tutores."}), 403
    try:
        alert = _queue_alert(get_payload().get("alert_id"))
        if alert is None:
            # 404 também se já foi tratado (idempotência: aprova UMA vez).
            return json.dumps({"Error": "Item da fila não encontrado ou já tratado"}), 404
        # B7: ação proposta + status do item + outcome da decisão: tudo ou nada.
        with db.atomic():
            done = _execute_proposed_action(alert)
            alert.status = "aprovado"
            alert.read = True
            alert.save()
            _set_decision_outcome(alert.decision_id, "aceita")
            student_actions.record(alert.__data__["student_id"], g.student, "recado_aprovado",
                                   (alert.proposed_action or {}).get("mensagem_aluno") or alert.message,
                                   alert_id=alert.alert_id, intervention_id=done.get("intervention_id"))
        return json.dumps({"ok": True, "alert_id": alert.alert_id, "executado": done}), 200
    except PeeweeException:
        logging.getLogger(__name__).exception("Erro de banco de dados")
        return json.dumps({"Error": "Erro interno"}), 500


@app_tutor.route("/tutor/queue/reject", methods=["POST"])
@require_auth
def tutor_queue_reject():
    if not _is_tutor():
        return json.dumps({"Error": "Acesso restrito a tutores."}), 403
    try:
        alert = _queue_alert(get_payload().get("alert_id"))
        if alert is None:
            return json.dumps({"Error": "Item da fila não encontrado ou já tratado"}), 404
        with db.atomic():
            alert.status = "rejeitado"
            alert.read = True
            alert.save()
            _set_decision_outcome(alert.decision_id, "dispensada")
            student_actions.record(alert.__data__["student_id"], g.student, "recado_recusado",
                                   (alert.proposed_action or {}).get("mensagem_aluno") or alert.message,
                                   alert_id=alert.alert_id)
        return json.dumps({"ok": True, "alert_id": alert.alert_id}), 200
    except PeeweeException:
        logging.getLogger(__name__).exception("Erro de banco de dados")
        return json.dumps({"Error": "Erro interno"}), 500


def _set_decision_outcome(decision_id, outcome):
    """Marca o outcome da decisão do agente ligada ao item (B.6). No-op se não há
    decisão vinculada."""
    if not decision_id:
        return
    from edubot.data.models.agent_decisions import AgentDecisions
    (AgentDecisions
     .update(outcome=outcome)
     .where(AgentDecisions.decision_id == decision_id)
     .execute())


@app_tutor.route("/tutor/agent-kpi", methods=["GET"])
@require_auth
def tutor_agent_kpi():
    """B.6 — KPI do agente: taxa de aceitação das intervenções por tipo, na
    turma do tutor (últimos 60 dias). aceita/melhorou contam como sucesso."""
    if not _is_tutor():
        return json.dumps({"Error": "Acesso restrito a tutores."}), 403
    try:
        import datetime
        from edubot.data.models.agent_decisions import AgentDecisions

        since = datetime.datetime.now() - datetime.timedelta(days=60)
        # decisões dos alunos do curso do tutor (join p/ filtrar por curso).
        rows = (AgentDecisions
                .select(AgentDecisions.input_digest, AgentDecisions.trigger_type,
                        AgentDecisions.outcome)
                .join(Students, on=(AgentDecisions.student_id == Students.student_id))
                .where((Students.course_id == g.student.course_id) &
                       (AgentDecisions.created_at >= since))
                .dicts())

        SUCCESS = ("aceita", "melhorou")

        def _new_bucket(chave, valor):
            return {chave: valor, "total": 0, "classificadas": 0, "aceita": 0,
                    "melhorou": 0, "dispensada": 0, "expirada": 0, "pendente": 0}

        def _finalize(buckets, chave):
            out = []
            for b in buckets.values():
                sucesso = b["aceita"] + b["melhorou"]
                b["taxa_aceitacao"] = round(sucesso / b["classificadas"], 2) \
                    if b["classificadas"] else None
                out.append(b)
            out.sort(key=lambda x: (-(x["taxa_aceitacao"] or -1), -x["total"]))
            return out

        by_type = {}
        by_format = {}   # P.3 — taxa de aceitação × formato SUGERIDO
        for r in rows:
            digest = r["input_digest"] or {}
            outcome = r["outcome"] or "pendente"
            tipo = digest.get("tipo") or r["trigger_type"] or "outro"
            b = by_type.setdefault(tipo, _new_bucket("tipo", tipo))
            b["total"] += 1
            b[outcome] = b.get(outcome, 0) + 1
            if outcome != "pendente":
                b["classificadas"] += 1

            formato = digest.get("formato_sugerido")
            if formato:
                f = by_format.setdefault(formato, _new_bucket("formato", formato))
                f["total"] += 1
                f[outcome] = f.get(outcome, 0) + 1
                if outcome != "pendente":
                    f["classificadas"] += 1

        return json.dumps({"kpis": _finalize(by_type, "tipo"),
                           "kpis_por_formato": _finalize(by_format, "formato")},
                          default=str), 200
    except PeeweeException:
        logging.getLogger(__name__).exception("Erro de banco de dados")
        return json.dumps({"Error": "Erro interno"}), 500


@app_tutor.route("/tutor/engagement", methods=["GET"])
@require_auth
def tutor_engagement():
    """E.4 (Plano 2) — engajamento da turma: participação no ranking, distribuição
    de sequências, XP médio da semana, alunos prestes a perder a sequência, e a
    validação ANTES×DEPOIS da gamificação (dias ativos/aluno em duas janelas)."""
    if not _is_tutor():
        return json.dumps({"Error": "Acesso restrito a tutores."}), 403
    try:
        import datetime
        from edubot.data.models.consents import Consents
        from edubot.data.models.learning_events import LearningEvents
        from edubot.services.gamification import streak_state, xp_week

        alunos = _turma_students()
        today = datetime.date.today()
        ids = [s.student_id for s in alunos]
        n = len(alunos)

        # participação no ranking (opt-in)
        opt_in = 0
        if ids:
            opt_in = (Consents.select()
                      .where((Consents.student_id.in_(ids)) &
                             (Consents.purpose == "ranking_turma") &
                             (Consents.granted == True)).count())

        # distribuição de sequências + XP médio + em risco (B6: streak e XP em lote)
        from edubot.services.gamification import (streak_state_from_row, streaks_batch,
                                                  xp_week_batch)
        streaks = streaks_batch(ids)
        xp_semana = xp_week_batch(ids)
        dist = {"0": 0, "1-2": 0, "3-6": 0, "7+": 0}
        soma_xp = 0
        em_risco = []
        for s in alunos:
            row = streaks.get(s.student_id)
            st = streak_state_from_row(row, today)
            d = st["current_days"]
            bucket = "0" if d == 0 else "1-2" if d <= 2 else "3-6" if d <= 6 else "7+"
            dist[bucket] += 1
            soma_xp += xp_semana.get(s.student_id, 0)
            # estudou ONTEM e ainda não hoje -> quebra amanhã se não voltar
            if row and row.last_activity_date == today - datetime.timedelta(days=1) and d > 0:
                em_risco.append({"student_id": s.student_id, "nome": s.student_name,
                                 "sequencia": d})

        # validação antes×depois: dias ativos distintos por aluno em 2 janelas de 28d.
        # AUDITORIA P2: DISTINCT sobre occurred_at (DATETIME) contava TIMESTAMPS
        # (cada evento é quase único) — inflava a métrica para "nº de eventos".
        # COUNT(DISTINCT DATE(...)) conta DIAS de verdade (DATE() existe em
        # MySQL e SQLite).
        def _active_days_avg(start, end):
            if not ids:
                return 0.0
            # 1 query agregada: dias distintos por aluno, somados em Python.
            por_aluno = (LearningEvents
                         .select(LearningEvents.student_id,
                                 fn.COUNT(fn.DATE(LearningEvents.occurred_at).distinct()))
                         .where((LearningEvents.student_id.in_(ids)) &
                                (LearningEvents.occurred_at >= start) &
                                (LearningEvents.occurred_at < end))
                         .group_by(LearningEvents.student_id)
                         .tuples())
            total_days = sum(c or 0 for _, c in por_aluno)
            return round(total_days / len(ids), 2)

        win = datetime.timedelta(days=28)
        now = datetime.datetime.now()
        depois = _active_days_avg(now - win, now)
        antes = _active_days_avg(now - 2 * win, now - win)

        # EX.4 (Plano 3) — uso do companheiro de estudo, tudo de learning_events
        # (verbos de CP.2/CP.4/CP.5), sem migration. O tutor enxerga se o
        # personagem está sendo usado ou ignorado — critério honesto p/ manter/ajustar.
        week_start = now - datetime.timedelta(days=7)

        def _count(verb, obj_type=None, start=week_start):
            if not ids:
                return 0
            q = (LearningEvents
                 .select()
                 .where((LearningEvents.student_id.in_(ids)) &
                        (LearningEvents.verb == verb) &
                        (LearningEvents.occurred_at >= start)))
            if obj_type:
                q = q.where(LearningEvents.object_type == obj_type)
            return q.count()

        def _distinct_students(verb, start):
            if not ids:
                return 0
            return (LearningEvents
                    .select(fn.COUNT(LearningEvents.student_id.distinct()))
                    .where((LearningEvents.student_id.in_(ids)) &
                           (LearningEvents.verb == verb) &
                           (LearningEvents.occurred_at >= start))
                    .scalar()) or 0

        companheiro = {
            "alunos_ativos": _distinct_students("companion_spoke", now - win),  # 28d
            "total_alunos": n,
            "secoes_ouvidas_semana": _count("played", "ova_section"),   # CP.5
            "falas_ouvidas_semana": _count("companion_listened"),        # CP.2 (▶ no balão)
            "explicacoes_semana": _count("companion_explain"),           # CP.4
        }

        return json.dumps({
            "total_alunos": n,
            "participacao_ranking": {"opt_in": opt_in, "total": n},
            "distribuicao_sequencia": dist,
            "xp_medio_semana": round(soma_xp / n, 1) if n else 0,
            "em_risco": em_risco,
            "antes_depois": {"dias_ativos_antes": antes, "dias_ativos_depois": depois},
            "companheiro": companheiro,
        }, default=str), 200
    except PeeweeException:
        logging.getLogger(__name__).exception("Erro de banco de dados")
        return json.dumps({"Error": "Erro interno"}), 500


@app_tutor.route("/tutor/evaluate", methods=["POST"])
@require_auth
def tutor_evaluate():
    if not _is_tutor():
        return json.dumps({"Error": "Acesso restrito a tutores."}), 403
    try:
        # Mesma avaliação usada pelos gatilhos por evento (fonte única): perfil
        # -> regras -> intervenção/alerta deduplicados. Aqui varre a turma.
        criados = 0
        for student in _turma_students(_class_arg()):
            if evaluate_student(student) is not None:
                criados += 1
        return json.dumps({"alertas_criados": criados}), 200
    except PeeweeException:
        logging.getLogger(__name__).exception("Erro de banco de dados")
        return json.dumps({"Error": "Erro interno"}), 500


@app_tutor.route("/tutor/student/<int:student_id>", methods=["GET"])
@require_auth
def tutor_student_detail(student_id):
    """Plano 5 (17.3) — perfil DETALHADO de um aluno, para o professor.

    Reusa `build_student_profile` (mesmo contrato de /student/me), então o front
    reaproveita os componentes de desempenho do aluno para montar o detalhe
    (gráficos + números brutos por competência e por assunto).

    Segurança: só devolve aluno com `role="aluno"` do MESMO curso do tutor. Fora
    disso responde 404 — não vaza a existência de alunos de outras turmas. O
    filtro é feito no SQL (não confia no front que só mostra o link para staff)."""
    if not _is_tutor():
        return json.dumps({"Error": "Acesso restrito a tutores."}), 403
    return _sobre_aluno(student_id, build_student_profile)


@app_tutor.route("/tutor/student/<int:student_id>/atividade", methods=["GET"])
@require_auth
def tutor_student_atividade(student_id):
    """Onde o tempo do aluno foi (services/atividade.py). Mesmo escopo da ficha."""
    if not _is_tutor():
        return json.dumps({"Error": "Acesso restrito a tutores."}), 403
    return _sobre_aluno(student_id, atividade_do_aluno)


def _sobre_aluno(student_id, monta):
    """Resposta de `monta(aluno, lang=...)` para um aluno do curso do professor, ou 404."""
    try:
        student = (Students
                   .select()
                   .where((Students.student_id == student_id) &
                          (Students.course_id == g.student.course_id) &
                          (Students.role == "aluno"))
                   .first())
        if student is None:
            return json.dumps({"Error": "Aluno não encontrado nesta turma."}), 404
        return json.dumps(monta(student, lang=get_lang()), default=str), 200
    except PeeweeException:
        logging.getLogger(__name__).exception("Erro de banco de dados")
        return json.dumps({"Error": "Erro interno"}), 500


@app_tutor.route("/tutor/student/<int:student_id>/actions", methods=["GET", "POST"])
@require_auth
def tutor_student_actions(student_id):
    """Migration 035 — o que a equipe fez com o aluno. POST {kind, text, outcome?}:
    `mensagem` chega ao aluno; `conversa` e `outro` ficam só para a equipe."""
    if not _is_tutor():
        return json.dumps({"Error": "Acesso restrito a tutores."}), 403
    if request.method == "GET":
        return _sobre_aluno(student_id, student_actions.history)
    data = get_payload()
    kind, text, outcome = data.get("kind"), data.get("text"), data.get("outcome")
    text = text.strip() if isinstance(text, str) else ""
    if kind not in student_actions.MANUAL:
        return json.dumps({"Error": "Tipo de ação inválido."}), 400
    if not text or len(text) > student_actions.TEXT_MAX:
        return json.dumps({"Error": f"Escreva de 1 a {student_actions.TEXT_MAX} caracteres."}), 400
    if outcome not in (None, *student_actions.OUTCOMES):
        return json.dumps({"Error": "Resultado inválido."}), 400

    def grava(student, lang):
        if kind == "mensagem":
            student_actions.send_message(student, g.student, text)
        else:
            student_actions.record(student.student_id, g.student, kind, text, outcome=outcome)
        return student_actions.history(student, lang)
    return _sobre_aluno(student_id, grava)


@app_tutor.route("/tutor/actions/<int:action_id>", methods=["PUT"])
@require_auth
def tutor_action_outcome(action_id):
    """Marca uma conversa como resolvida (ou volta a acompanhar)."""
    if not _is_tutor():
        return json.dumps({"Error": "Acesso restrito a tutores."}), 403
    outcome = get_payload().get("outcome")
    if outcome not in student_actions.OUTCOMES:
        return json.dumps({"Error": "Resultado inválido."}), 400
    try:
        do_curso = Students.select(Students.student_id).where(Students.course_id == g.student.course_id)
        mudou = (StudentActions.update(outcome=outcome)
                 .where((StudentActions.action_id == action_id) & StudentActions.kind.in_(("conversa", "outro")) &
                        StudentActions.student_id.in_(do_curso)).execute())
        if not mudou and not StudentActions.select().where(
                (StudentActions.action_id == action_id) & (StudentActions.outcome == outcome) &
                StudentActions.student_id.in_(do_curso)).exists():
            return json.dumps({"Error": "Registro não encontrado"}), 404
        return json.dumps({"ok": True}), 200
    except PeeweeException:
        logging.getLogger(__name__).exception("Erro de banco de dados")
        return json.dumps({"Error": "Erro interno"}), 500


# Quantas seções "mais difíceis" o painel mostra. O professor age sobre poucas;
# uma lista longa vira ruído.
HARD_SECTIONS_LIMIT = 8


def _hard_sections(sids, lang="pt"):
    """Fase 2 — "onde a turma trava": seções com maior tempo médio de leitura e
    releitura. Uma agregação SQL sobre ova_section_progress (sem N+1).

    O sinal é o par (tempo médio, releituras): uma seção onde muita gente volta
    e demora é uma seção que não está ensinando bem — exatamente o que o
    rastreio do OVA inteiro não conseguia apontar."""
    rows = (OVASectionProgress
            .select(OVASectionProgress.ova_id,
                    OVASectionProgress.section_id,
                    fn.MAX(OVASectionProgress.section_index).alias("section_index"),
                    fn.MAX(OVASectionProgress.words).alias("palavras"),
                    OVAs.ova_name.alias("ova_nome"),
                    fn.MAX(OVAs.ova_name_en).alias("ova_nome_en"),
                    fn.COUNT(OVASectionProgress.section_progress_id).alias("alunos"),
                    fn.AVG(OVASectionProgress.active_seconds).alias("segundos_medios"),
                    fn.SUM(OVASectionProgress.visits).alias("visitas"))
            .join(OVAs, on=(OVASectionProgress.ova_id == OVAs.ova_id))
            .where(OVASectionProgress.student_id.in_(sids))
            .group_by(OVASectionProgress.ova_id, OVASectionProgress.section_id, OVAs.ova_name)
            .dicts())

    secoes = []
    for r in rows:
        alunos = r["alunos"] or 0
        visitas = int(r["visitas"] or 0)
        secoes.append({
            "ova_id": r["ova_id"],
            "ova_nome": tr(r["ova_nome"], r["ova_nome_en"], lang),
            "section_id": r["section_id"],
            "section_index": r["section_index"],
            "alunos": alunos,
            "segundos_medios": int(r["segundos_medios"] or 0),
            # Tempo de uma leitura corrida; None nos dados de antes da migration 032.
            "segundos_esperados": rastreio.segundos_esperados(r["palavras"]) if r["palavras"] else None,
            # > 1 significa que, em média, os alunos voltaram à seção.
            "releituras_por_aluno": round(visitas / alunos, 2) if alunos else 0,
        })
    # Demora em relação ao tamanho do texto: por segundos absolutos, seção longa sempre ganhava.
    secoes.sort(key=lambda s: (s["segundos_medios"] / max(s["segundos_esperados"] or 60, 15),
                               s["releituras_por_aluno"]), reverse=True)
    return secoes[:HARD_SECTIONS_LIMIT]


def _video_stats(sids, lang="pt"):
    """Consumo de vídeo da turma: os totais e um item por vídeo (services/atividade.py)."""
    videos = videos_da_turma(sids, lang)
    vistos = sum(v["alunos"] for v in videos)
    param = sum(v["param_alunos"] for v in videos)
    return {
        "cobertura_media": round(sum(v["assistido_perc"] * v["alunos"] for v in videos) / vistos) if vistos else 0,
        "segundos_assistidos": sum(v["segundos"] for v in videos),
        # Média entre vídeos de durações diferentes: fica só para o painel antigo.
        "ponto_abandono_medio": round(sum((v["param_em"] or 0) * v["param_alunos"] for v in videos) / param)
        if param else None,
        "videos": videos,
    }


# --- Saúde das questões (Plano de geração de OVAs, Fase 4) -------------------
QH_MIN_RESPOSTAS = 5          # abaixo disso a taxa de acerto é ruído
QH_MIN_DISTRATOR = 10         # amostra mínima para chamar um distrator de "morto"
QH_FACIL = 0.95
QH_DIFICIL = 0.10
QH_LIMITE = 50
_QH_GRAVIDADE = {"dificil_demais": 3, "facil_demais": 2, "distrator_morto": 1}
_QH_LETRAS = "abcdefgh"


def _alternativas(raw):
    """Lista de textos das alternativas, venha como {"alternatives": [...]},
    lista direta ou dict letra->texto."""
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except ValueError:
            return []
    if isinstance(raw, dict):
        raw = raw.get("alternatives", raw)
        if isinstance(raw, dict):
            raw = [raw[k] for k in sorted(raw)]
    return list(raw) if isinstance(raw, list) else []


@app_tutor.route("/tutor/question-health", methods=["GET"])
@require_auth
def tutor_question_health():
    """Questões com comportamento estranho (fácil/difícil demais, distrator morto).

    Escopo: só OVAs visíveis no curso do tutor e só respostas de alunos do curso.
    Consultas agregadas (sem query por questão). Nunca devolve o gabarito."""
    if not _is_tutor():
        return json.dumps({"Error": "Acesso restrito a tutores."}), 403
    try:
        lang = get_lang()
        course = g.student.course_id
        course_id = course.course_id if course else None

        acertos_expr = fn.SUM(Case(None, [(Attempts.is_correct == True, 1)], 0))  # noqa: E712
        agg = (Attempts
               .select(Attempts.question_id.alias("qid"),
                       fn.COUNT(Attempts.attempt_id).alias("total"),
                       acertos_expr.alias("acertos"))
               .join(Students, on=(Attempts.student_id == Students.student_id))
               .join(Questions, on=(Attempts.question_id == Questions.question_id))
               .join(OVAs, on=(Questions.ova_id == OVAs.ova_id))
               .where((Students.course_id == course_id) & visible_in_course(course_id))
               .group_by(Attempts.question_id)
               .having(fn.COUNT(Attempts.attempt_id) >= QH_MIN_RESPOSTAS)
               .dicts())
        stats = {r["qid"]: (int(r["total"]), int(r["acertos"] or 0)) for r in agg}
        if not stats:
            return json.dumps({"min_respostas": QH_MIN_RESPOSTAS, "questoes": []}), 200
        qids = list(stats)

        # alternativas escolhidas: 1 consulta nos eventos "answered" (context.selected)
        escolhidas = {}
        ev = (LearningEvents
              .select(LearningEvents.object_id, LearningEvents.context)
              .join(Students, on=(LearningEvents.student_id == Students.student_id))
              .where((LearningEvents.verb == "answered") &
                     (LearningEvents.object_type == "question") &
                     (LearningEvents.object_id.in_(qids)) &
                     (Students.course_id == course_id))
              .tuples())
        for oid, ctx in ev:
            if isinstance(ctx, str):
                try:
                    ctx = json.loads(ctx)
                except ValueError:
                    continue
            sel = str((ctx or {}).get("selected") or "").strip().lower()
            if sel:
                escolhidas.setdefault(oid, {}).setdefault(sel, 0)
                escolhidas[oid][sel] += 1

        meta = {q["question_id"]: q for q in
                (Questions
                 .select(Questions.question_id, Questions.statement, Questions.statement_en,
                         Questions.alternatives, Questions.answer, Questions.ova_id,
                         OVAs.ova_name, OVAs.ova_name_en)
                 .join(OVAs, on=(Questions.ova_id == OVAs.ova_id))
                 .where(Questions.question_id.in_(qids) & (Questions.retired == False))
                 .dicts())}

        saida = []
        for qid, (total, acertos) in stats.items():
            m = meta.get(qid)
            if m is None:
                continue
            taxa = acertos / total
            anomalias = []
            if taxa >= QH_FACIL:
                anomalias.append("facil_demais")
            if taxa <= QH_DIFICIL:
                anomalias.append("dificil_demais")
            n_alts = len(_alternativas(m["alternatives"]))
            certa = str(m["answer"] or "").strip().lower()
            contagem = escolhidas.get(qid, {})
            com_escolha = sum(contagem.values())
            nunca = []
            if com_escolha >= QH_MIN_DISTRATOR:
                nunca = [l for l in _QH_LETRAS[:n_alts] if l != certa and not contagem.get(l)]
                if nunca:
                    anomalias.append("distrator_morto")
            if not anomalias:
                continue
            enun = tr(m["statement"], m["statement_en"], lang) or ""
            saida.append({
                "question_id": qid,
                "enunciado": enun if len(enun) <= 120 else enun[:117] + "...",
                "ova_id": m["ova_id"],
                "ova_nome": tr(m["ova_name"], m["ova_name_en"], lang),
                "respostas": total,
                "taxa_acerto": round(taxa, 2),
                "alternativas_nunca_escolhidas": nunca,
                "anomalias": anomalias,
            })
        saida.sort(key=lambda q: (-max(_QH_GRAVIDADE[a] for a in q["anomalias"]),
                                  -len(q["anomalias"]), -q["respostas"]))
        return json.dumps({"min_respostas": QH_MIN_RESPOSTAS,
                           "questoes": saida[:QH_LIMITE]}), 200
    except PeeweeException:
        logging.getLogger(__name__).exception("Erro de banco de dados")
        return json.dumps({"Error": "Erro interno"}), 500


@app_tutor.route("/tutor/overview", methods=["GET"])
@require_auth
def tutor_overview():
    """Plano 5 (17.4) — rollup da turma para o painel do GESTOR.

    Mostra "tudo que o sistema consegue medir" da turma: totais de quiz,
    acertos/erros POR ASSUNTO (disciplina), consumo médio e um catálogo de quanto
    de cada sinal já está registrado. Tudo em agregações SQL — NÃO monta
    build_student_profile por aluno (o curso de exemplo tem 500)."""
    if not _is_tutor():
        return json.dumps({"Error": "Acesso restrito a tutores."}), 403
    try:
        lang = get_lang()
        course = g.student.course_id
        course_id = course.course_id if course else None
        turma = _turma_students()
        sids = [s.student_id for s in turma]
        n_alunos = len(sids)

        if not sids:
            return json.dumps({
                "turma": {"alunos_ativos": 0, "em_risco": 0, "alertas_abertos": 0},
                "quiz": {"acertos": 0, "erros": 0, "tentativas": 0, "taxa_erro": None},
                "consumo": {"percentual_medio": 0},
                "por_assunto": [],
                "rastreamento": {},
            }, default=str), 200

        # --- Totais de quiz da turma (2 queries) -----------------------------
        att = (Attempts
               .select(fn.COUNT(Attempts.attempt_id).alias("tentativas"),
                       fn.SUM(Case(None, [(Attempts.is_correct == False, 1)], 0)).alias("erros"))
               .where(Attempts.student_id.in_(sids))
               .dicts().get())
        tentativas = att["tentativas"] or 0
        erros = int(att["erros"] or 0)
        acertos = (Answers
                   .select(fn.COUNT(Answers.answer_id))
                   .where(Answers.student_id.in_(sids))
                   .scalar()) or 0
        taxa_erro = round(erros / tentativas, 2) if tentativas else None

        # --- Em risco: score COMPOSTO (Fase 3), a MESMA regra do painel do
        # professor — duas definições de "risco" na mesma plataforma seria pior
        # do que uma definição imperfeita. Ter um alerta aberto NÃO conta como
        # risco (um alerta pode ser positivo, ex.: "aprofundamento"); alertas têm
        # KPI próprio.
        alertas_abertos = (Alerts
                           .select(fn.COUNT(Alerts.alert_id))
                           .where((Alerts.student_id.in_(sids)) & (Alerts.read == False))
                           .scalar()) or 0
        risco = {r["student_id"] for r in _student_summaries(turma)
                 if r["risco"]["em_risco"]}

        # --- Por assunto (disciplina) ----------------------------------------
        # Base: todos os assuntos do curso + total de questões (nível curso, para
        # a cobertura aparecer mesmo em assunto sem nenhuma tentativa).
        by_subject = {}
        for r in (Subjects
                  .select(Subjects.subject_id, Subjects.subject_name, Subjects.subject_name_en,
                          fn.COUNT(Questions.question_id.distinct()).alias("total_q"))
                  .join(Offerings, on=(Offerings.subject_id == Subjects.subject_id))
                  .switch(Subjects)
                  .join(Competencies, JOIN.LEFT_OUTER,
                        on=((Competencies.subject_id == Subjects.subject_id) &
                            competency_in_course(g.student.__data__.get("course_id"))))
                  .join(Questions, JOIN.LEFT_OUTER,
                        on=(Questions.competency_id == Competencies.competency_id))
                  .where(Offerings.course_id == course_id)
                  .group_by(Subjects.subject_id)
                  .order_by(Subjects.subject_id)
                  .dicts()):
            by_subject[r["subject_id"]] = {
                "subject_id": r["subject_id"],
                "subject_nome": tr(r["subject_name"], r["subject_name_en"], lang),
                "acertos": 0, "erros": 0, "tentativas": 0,
                "total_questoes": r["total_q"] or 0,
                "taxa_erro": None, "dominio_medio": None,
            }

        # acertos por assunto (Answers é ≤1 por (aluno,questão) — sem fan-out)
        for r in (Answers
                  .select(Subjects.subject_id.alias("sid"),
                          fn.COUNT(Answers.answer_id).alias("c"))
                  .join(Questions, on=(Answers.question_id == Questions.question_id))
                  .join(Competencies, on=(Questions.competency_id == Competencies.competency_id))
                  .join(Subjects, on=(Competencies.subject_id == Subjects.subject_id))
                  .where(Answers.student_id.in_(sids))
                  .group_by(Subjects.subject_id).dicts()):
            if r["sid"] in by_subject:
                by_subject[r["sid"]]["acertos"] = r["c"] or 0

        # tentativas/erros por assunto
        for r in (Attempts
                  .select(Subjects.subject_id.alias("sid"),
                          fn.COUNT(Attempts.attempt_id).alias("t"),
                          fn.SUM(Case(None, [(Attempts.is_correct == False, 1)], 0)).alias("w"))
                  .join(Questions, on=(Attempts.question_id == Questions.question_id))
                  .join(Competencies, on=(Questions.competency_id == Competencies.competency_id))
                  .join(Subjects, on=(Competencies.subject_id == Subjects.subject_id))
                  .where(Attempts.student_id.in_(sids))
                  .group_by(Subjects.subject_id).dicts()):
            if r["sid"] in by_subject:
                by_subject[r["sid"]]["tentativas"] = r["t"] or 0
                by_subject[r["sid"]]["erros"] = int(r["w"] or 0)

        # domínio médio (BKT) por assunto
        for r in (StudentMastery
                  .select(Subjects.subject_id.alias("sid"),
                          fn.AVG(StudentMastery.p_mastery).alias("m"))
                  .join(Competencies, on=(StudentMastery.competency_id == Competencies.competency_id))
                  .join(Subjects, on=(Competencies.subject_id == Subjects.subject_id))
                  .where(StudentMastery.student_id.in_(sids))
                  .group_by(Subjects.subject_id).dicts()):
            if r["sid"] in by_subject and r["m"] is not None:
                by_subject[r["sid"]]["dominio_medio"] = round(r["m"], 2)

        for s in by_subject.values():
            s["taxa_erro"] = round(s["erros"] / s["tentativas"], 2) if s["tentativas"] else None
        por_assunto = sorted(by_subject.values(), key=lambda x: x["subject_id"])

        # --- Consumo médio de leitura (proxy honesto já usado no painel) ------
        consumo = (OVAProgress
                   .select(fn.AVG(OVAProgress.perc_scrolled))
                   .where(OVAProgress.student_id.in_(sids))
                   .scalar())
        consumo_medio = int(consumo) if consumo is not None else 0

        # --- Catálogo: quanto de cada sinal está registrado hoje --------------
        def _count(model, pk):
            return (model.select(fn.COUNT(pk)).where(model.student_id.in_(sids)).scalar()) or 0

        rastreamento = {
            "interacoes": _count(Interactions, Interactions.interaction_id),
            "ova_progress": _count(OVAProgress, OVAProgress.progress_id),
            "progresso_recursos": _count(ResourceProgress, ResourceProgress.resource_progress_id),
            "tentativas_quiz": tentativas,
            "eventos_aprendizado": _count(LearningEvents, LearningEvents.event_id),
            "consentimentos": _count(Consents, Consents.consent_id),
            "linhas_mastery": _count(StudentMastery, StudentMastery.student_id),
            # Fase 2 — leitura por seção do OVA (o "onde travou").
            "leitura_por_secao": _count(OVASectionProgress, OVASectionProgress.section_progress_id),
            "sessoes_estudo": _count(TrackingSessions, TrackingSessions.session_id.distinct()),
        }

        return json.dumps({
            "turma": {"alunos_ativos": n_alunos, "em_risco": len(risco), "alertas_abertos": alertas_abertos},
            "quiz": {"acertos": acertos, "erros": erros, "tentativas": tentativas, "taxa_erro": taxa_erro},
            "consumo": {"percentual_medio": consumo_medio},
            "por_assunto": por_assunto,
            "secoes_dificeis": _hard_sections(sids, lang),
            "video": _video_stats(sids, lang),
            # Fase 4 (§6.2): competências que o reforço NÃO consegue atender bem
            # (poucas questões ou formato único). É lacuna de conteúdo, e o
            # gestor é quem pode resolvê-la.
            "lacunas_conteudo": coverage_gaps(course_id, lang),
            "rastreamento": rastreamento,
        }, default=str), 200
    except PeeweeException:
        logging.getLogger(__name__).exception("Erro de banco de dados")
        return json.dumps({"Error": "Erro interno"}), 500
