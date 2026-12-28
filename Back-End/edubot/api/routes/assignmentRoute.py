# Atividade com prazo (migration_034): um módulo passado a uma turma.
#
#   GET    /tutor/assignments?class_id=&subject_id=  -> atividades e quem fez
#   POST   /tutor/assignments                        -> {class_id, ova_id, due_date, note}
#   PUT    /tutor/assignments/<id>                   -> {due_date, note}
#   DELETE /tutor/assignments/<id>                   -> tira a atividade (o progresso fica)
#   GET    /student/assignments                      -> as do aluno do token
import datetime
import logging
from functools import wraps

from flask import Blueprint, g, jsonify, request
from peewee import IntegrityError, PeeweeException

from edubot.api.auth import is_staff, require_auth
from edubot.api.http import get_lang, get_payload
from edubot.api.routes.tutorRoute import _turma_students
from edubot.data.models.assignments import Assignments
from edubot.data.models.classes import ClassSubjects
from edubot.data.models.offerings import Offerings
from edubot.data.models.ovas import OVAs
from edubot.i18n import tr
from edubot.services import assignments, classes
from edubot.services.ova_content import visible_in_course

app_assignment = Blueprint("assignment", __name__)


class _Bad(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


@app_assignment.errorhandler(_Bad)
def _bad(err):
    return jsonify({"Error": str(err)}), err.status


@app_assignment.errorhandler(PeeweeException)
def _db(err):
    logging.getLogger(__name__).exception("Erro de banco de dados")
    return jsonify({"Error": "Erro interno"}), 500


def staff_only(fn):
    @wraps(fn)
    @require_auth
    def wrapper(*args, **kwargs):
        if not is_staff(g.student):
            raise _Bad(403, "Acesso restrito a tutores.")
        return fn(*args, **kwargs)
    return wrapper


def _course():
    return g.student.__data__.get("course_id")


def _class(value):
    """Turma do curso do professor; 0 = alunos sem turma."""
    if isinstance(value, bool) or not isinstance(value, int):
        raise _Bad(400, "Informe a turma.")
    if value != classes.NO_CLASS and classes.class_in_course(value, _course()) is None:
        raise _Bad(404, "Turma não encontrada")
    return value


def _due(value, current=None):
    try:
        due = datetime.date.fromisoformat(str(value))
    except ValueError:
        raise _Bad(400, "Escolha uma data de entrega válida.")
    if due != current and due < assignments.today():
        raise _Bad(400, "O prazo não pode ser um dia que já passou.")
    if due > assignments.today() + datetime.timedelta(days=730):
        raise _Bad(400, "Escolha um prazo de até dois anos.")
    return due


def _note(value):
    if value is not None and not isinstance(value, str):
        raise _Bad(400, "Recado inválido.")
    text = (value or "").strip()
    if len(text) > assignments.NOTE_MAX:
        raise _Bad(400, f"O recado pode ter até {assignments.NOTE_MAX} caracteres.")
    return text or None


def _mine(assignment_id):
    row = Assignments.get_or_none((Assignments.assignment_id == assignment_id) &
                                  (Assignments.course_id == _course()))
    if row is None:
        raise _Bad(404, "Atividade não encontrada")
    return row


@app_assignment.route("/tutor/assignments", methods=["GET"])
@staff_only
def list_for_class():
    try:
        class_id, subject_id = int(request.args["class_id"]), int(request.args["subject_id"])
    except (KeyError, ValueError):
        raise _Bad(400, "Informe a turma e a matéria.")
    _class(class_id)
    if not Offerings.select().where((Offerings.course_id == _course()) &
                                    (Offerings.subject_id == subject_id)).exists():
        raise _Bad(404, "Matéria não encontrada")
    lang = get_lang()
    students = _turma_students(class_id)        # os mesmos alunos da página da turma
    rows = assignments.for_class(_course(), class_id, subject_id, students, lang)
    modules = (OVAs.select().where((OVAs.subject_id == subject_id) & visible_in_course(_course()))
               .order_by(OVAs.position.is_null(), OVAs.position, OVAs.ova_id))
    return jsonify({"atividades": rows,
                    "modulos": [{"ova_id": o.ova_id, "nome": tr(o.ova_name, o.ova_name_en, lang)}
                                for o in modules]})


@app_assignment.route("/tutor/assignments", methods=["POST"])
@staff_only
def create():
    data = get_payload()
    class_id = _class(data.get("class_id"))
    ova_id = data.get("ova_id")
    ova = None
    if isinstance(ova_id, int) and not isinstance(ova_id, bool):
        ova = OVAs.get_or_none((OVAs.ova_id == ova_id) & visible_in_course(_course()))
    subject_id = ova.__data__["subject_id"] if ova else None
    if ova is None or not Offerings.select().where((Offerings.course_id == _course()) &
                                                   (Offerings.subject_id == subject_id)).exists():
        raise _Bad(404, "Módulo não encontrado")
    if class_id != classes.NO_CLASS and not ClassSubjects.select().where(
            (ClassSubjects.class_id == class_id) & (ClassSubjects.subject_id == subject_id)).exists():
        raise _Bad(400, "Esta turma não cursa a matéria do módulo.")
    due, note = _due(data.get("due_date")), _note(data.get("note"))
    try:
        row = Assignments.create(course_id=_course(), class_id=class_id, ova_id=ova.ova_id, due_date=due,
                                 note=note, created_by=g.student.student_id,
                                 created_at=datetime.datetime.now())
    except IntegrityError:
        raise _Bad(409, "Este módulo já foi passado a esta turma. Mude o prazo na lista.")
    return jsonify({"ok": True, "assignment_id": row.assignment_id}), 201


@app_assignment.route("/tutor/assignments/<int:assignment_id>", methods=["PUT"])
@staff_only
def update(assignment_id):
    row, data = _mine(assignment_id), get_payload()
    row.due_date = _due(data.get("due_date"), current=row.due_date)
    row.note = _note(data.get("note"))
    row.save()
    return jsonify({"ok": True})


@app_assignment.route("/tutor/assignments/<int:assignment_id>", methods=["DELETE"])
@staff_only
def remove(assignment_id):
    _mine(assignment_id).delete_instance()
    return jsonify({"ok": True})


@app_assignment.route("/student/assignments", methods=["GET"])
@require_auth
def mine():
    return jsonify({"atividades": assignments.for_student(g.student, get_lang())})
