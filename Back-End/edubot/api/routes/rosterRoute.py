# Cadastro de alunos e turmas pela coordenação (migration_036).
#
#   GET  /roster?class_id=         -> pode gerir?, matérias do curso, contas desativadas
#   POST /roster/import            -> {class_id, csv, dry_run}: confere ou grava a planilha
#   POST /roster/classes           -> {nome, periodo, materias: [ids]}
#   PUT  /roster/students/<id>     -> {ativo: bool}
import logging
from functools import wraps

from flask import Blueprint, g, jsonify, request
from peewee import IntegrityError, PeeweeException

from edubot.api.auth import is_staff, require_auth
from edubot.api.http import get_lang, get_payload
from edubot.data.models.offerings import Offerings
from edubot.data.models.students import Students
from edubot.data.models.subjects import Subjects
from edubot.i18n import tr
from edubot.services import classes, demo, roster

app_roster = Blueprint("roster", __name__)


@app_roster.errorhandler(roster.RosterError)
def _invalid(err):
    return jsonify({"Error": str(err)}), 400


@app_roster.errorhandler(PeeweeException)
def _db(err):
    logging.getLogger(__name__).exception("Erro de banco de dados")
    return jsonify({"Error": "Erro interno"}), 500


def coordination_only(fn):
    @wraps(fn)
    @require_auth
    def wrapper(*args, **kwargs):
        if not roster.can_manage(g.student) or _course() is None:
            return jsonify({"Error": "Só a coordenação cadastra alunos e turmas."}), 403
        return fn(*args, **kwargs)
    return wrapper


def _course():
    return g.student.__data__.get("course_id")


@app_roster.route("/roster", methods=["GET"])
@require_auth
def info():
    if not is_staff(g.student):
        return jsonify({"Error": "Acesso restrito a tutores."}), 403
    if not roster.can_manage(g.student) or _course() is None:
        return jsonify({"pode_gerir": False, "materias": [], "desativados": []})
    class_id = request.args.get("class_id", type=int)
    if class_id and classes.class_in_course(class_id, _course()) is None:
        return jsonify({"Error": "Turma não encontrada"}), 404
    lang = get_lang()
    subjects = (Subjects.select().join(Offerings, on=(Offerings.subject_id == Subjects.subject_id))
                .where(Offerings.course_id == _course()).order_by(Subjects.subject_id))
    return jsonify({
        "pode_gerir": True,
        "materias": [{"subject_id": s.subject_id, "nome": tr(s.subject_name, s.subject_name_en, lang)}
                     for s in subjects],
        "desativados": roster.deactivated(_course(), class_id) if class_id is not None else []})


@app_roster.route("/roster/import", methods=["POST"])
@coordination_only
def import_students():
    data = get_payload()
    class_id = data.get("class_id")
    if isinstance(class_id, bool) or not isinstance(class_id, int) or class_id <= 0:
        raise roster.RosterError("Escolha a turma que vai receber os alunos.")
    if classes.class_in_course(class_id, _course()) is None:
        return jsonify({"Error": "Turma não encontrada"}), 404
    # Só grava com dry_run explicitamente falso: esquecer o campo não cria conta.
    if data.get("dry_run") is not False:
        return jsonify({"linhas": roster.plan(_course(), class_id, data.get("csv")), "gravado": False})
    try:
        items = roster.apply(g.student, class_id, data.get("csv"))
    except IntegrityError:
        return jsonify({"Error": "A lista mudou enquanto você conferia. Confira de novo."}), 409
    logging.getLogger("edubot.roster").info("planilha gravada: autor=%s turma=%s linhas=%s",
                                            g.student.student_id, class_id, len(items))
    return jsonify({"linhas": items, "gravado": True})


@app_roster.route("/roster/classes", methods=["POST"])
@coordination_only
def create_class():
    data = get_payload()
    if demo.is_demo_course(_course()) and len(classes.course_classes(_course())) >= demo.MAX_CLASSES:
        raise roster.RosterError(f"A demonstração aceita até {demo.MAX_CLASSES} turmas.")
    row = roster.create_class(_course(), data.get("nome"), data.get("periodo"), data.get("materias"))
    return jsonify({"ok": True, "class_id": row.class_id}), 201


@app_roster.route("/roster/students/<int:student_id>", methods=["PUT"])
@coordination_only
def set_active(student_id):
    active = get_payload().get("ativo")
    if not isinstance(active, bool):
        raise roster.RosterError("Informe se a conta fica ativa.")
    student = Students.get_or_none((Students.student_id == student_id) & (Students.role == "aluno") &
                                   (Students.is_admin == False) & (Students.course_id == _course()))
    if student is None:
        return jsonify({"Error": "Aluno não encontrado neste curso."}), 404
    if student.demo_kind == demo.KIND_TEST_STUDENT:
        raise roster.RosterError("O aluno de teste é a sua visão de aluno e não pode ser desativado.")
    roster.set_active(student, active)
    return jsonify({"ok": True})
