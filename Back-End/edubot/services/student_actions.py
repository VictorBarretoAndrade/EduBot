"""Registro do que a equipe fez com cada aluno (migration_035)."""
import datetime

from peewee import fn

from edubot.data.models.base import db
from edubot.data.models.interventions import Interventions
from edubot.data.models.student_actions import StudentActions
from edubot.data.models.students import Students
from edubot.services.events import emit

# O que o professor registra na ficha. Os outros tipos são gravados pela plataforma.
MANUAL = ("mensagem", "conversa", "outro")
# Contato de verdade com o aluno: é o que aparece na linha dele na página da turma.
CONTACT = ("mensagem", "conversa", "outro", "recado_aprovado")
OUTCOMES = ("acompanhar", "resolvido")
TEXT_MAX = 1000
HISTORY = 50


def record(student_id, author, kind, note=None, **extra):
    return StudentActions.create(student_id=student_id, author_id=author.student_id, kind=kind, note=note,
                                 created_at=datetime.datetime.now(), **extra)


def send_message(student, author, text):
    """Recado do professor: chega em "Para fazer" e no sino do aluno."""
    with db.atomic():
        it = Interventions.create(student_id=student.student_id, date=datetime.date.today(),
                                  type="mensagem_tutor", description=text, result="pendente")
        action = record(student.student_id, author, "mensagem", text, intervention_id=it.intervention_id)
    emit(student, "received_intervention", "intervention", it.intervention_id,
         tipo="mensagem_tutor", trigger="tutor")
    return action


def _names(ids):
    ids = {i for i in ids if i}
    return dict(Students.select(Students.student_id, Students.student_name)
                .where(Students.student_id.in_(ids)).tuples()) if ids else {}


def history(student, lang="pt"):
    rows = list(StudentActions.select().where(StudentActions.student_id == student.student_id)
                .order_by(StudentActions.created_at.desc(), StudentActions.action_id.desc()).limit(HISTORY))
    names = _names(r.author_id for r in rows)
    sent = [r.intervention_id for r in rows if r.intervention_id]
    seen = {i for (i,) in Interventions.select(Interventions.intervention_id).where(
        Interventions.intervention_id.in_(sent) & (Interventions.result != "pendente")).tuples()} if sent else set()
    return {"acoes": [{
        "action_id": r.action_id, "tipo": r.kind, "texto": r.note, "resultado": r.outcome,
        "autor": names.get(r.author_id), "quando": r.created_at.isoformat(timespec="seconds"),
        # None = não é recado; False = o aluno ainda não abriu nem dispensou.
        "visto": (r.intervention_id in seen) if r.intervention_id else None,
    } for r in rows]}


def last_contacts(student_ids):
    """{student_id: {tipo, quando, autor}} do último contato de cada aluno (sem N+1)."""
    ids = list(student_ids)
    if not ids:
        return {}
    newest = (StudentActions.select(fn.MAX(StudentActions.action_id))
              .where(StudentActions.student_id.in_(ids) & StudentActions.kind.in_(CONTACT))
              .group_by(StudentActions.student_id))
    rows = list(StudentActions.select().where(StudentActions.action_id.in_(newest)))
    names = _names(r.author_id for r in rows)
    return {r.__data__["student_id"]: {"tipo": r.kind, "autor": names.get(r.author_id),
                                       "quando": r.created_at.isoformat(timespec="seconds")} for r in rows}
