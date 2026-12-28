"""Atividade com prazo (migration_034): um módulo passado a uma turma.

"Feita" segue a mesma regra da bandeira que o aluno vê no módulo: leitura concluída e, se
o módulo tem quiz, ao menos uma questão certa. Exigir todas não funcionaria, porque o quiz
é adaptativo e cada aluno recebe uma quantidade. O professor vê também quantas respondeu e
quantas acertou."""
import datetime
from collections import defaultdict

from peewee import fn, Case

from edubot.data.models.assignments import Assignments
from edubot.data.models.attempts import Attempts
from edubot.data.models.ova_progress import OVAProgress
from edubot.data.models.ovas import OVAs
from edubot.data.models.questions import Questions
from edubot.data.models.students import Students
from edubot.data.models.subjects import Subjects
from edubot.i18n import tr
from edubot.services.ova_content import visible_in_course

# O prazo vale até o fim do dia no Brasil; o servidor roda em UTC.
BRAZIL = datetime.timezone(datetime.timedelta(hours=-3))
NOTE_MAX = 300


def today():
    return datetime.datetime.now(BRAZIL).date()


def deadline(due_date):
    """Primeiro instante depois do prazo, no relógio do servidor (como os horários do banco)."""
    end = datetime.datetime.combine(due_date + datetime.timedelta(days=1), datetime.time(), BRAZIL)
    return end.astimezone().replace(tzinfo=None)


def progress(ova_ids, student_ids):
    """{(ova_id, student_id): {iniciada, feita, feita_em, leitura, respondidas, acertos}}."""
    ova_ids, student_ids = list(ova_ids), list(student_ids)
    if not ova_ids or not student_ids:
        return {}
    with_quiz = {oid for (oid,) in Questions.select(Questions.ova_id).where(
        Questions.ova_id.in_(ova_ids) & (Questions.retired == False)).distinct().tuples()}
    out = defaultdict(lambda: {"iniciada": False, "leitura": 0, "lida": False, "lida_em": None,
                               "respondidas": 0, "acertos": 0, "acertou_em": None})
    for oid, sid, perc, completed, at in (OVAProgress.select(
            OVAProgress.ova_id, OVAProgress.student_id, OVAProgress.perc_scrolled,
            OVAProgress.completed, OVAProgress.completed_at)
            .where(OVAProgress.ova_id.in_(ova_ids) & OVAProgress.student_id.in_(student_ids)).tuples()):
        out[(oid, sid)].update(iniciada=True, leitura=perc or 0, lida=bool(completed), lida_em=at)
    # Conta também a questão trocada numa edição do módulo: quem já fez não volta a dever.
    hit = Case(None, [(Attempts.is_correct == True, Attempts.question_id)], None)
    hit_time = Case(None, [(Attempts.is_correct == True, Attempts.attempt_time)], None)
    for oid, sid, tried, right, at in (Attempts.select(
            Questions.ova_id, Attempts.student_id, fn.COUNT(Attempts.question_id.distinct()),
            fn.COUNT(hit.distinct()), fn.MIN(hit_time))
            .join(Questions, on=(Attempts.question_id == Questions.question_id))
            .where(Questions.ova_id.in_(ova_ids) & Attempts.student_id.in_(student_ids))
            .group_by(Questions.ova_id, Attempts.student_id).tuples()):
        if isinstance(at, str):                     # SQLite devolve o MIN como texto
            at = datetime.datetime.fromisoformat(at)
        out[(oid, sid)].update(iniciada=True, respondidas=tried, acertos=right, acertou_em=at)
    for (oid, _), p in out.items():
        quiz = oid in with_quiz
        p["tem_quiz"] = quiz
        p["feita"] = p["lida"] and (not quiz or p["acertos"] > 0)
        # Leitura concluída antes da 034 não tem horário: vale só o do quiz.
        read_at, hit_at = p.pop("lida_em"), p.pop("acertou_em")
        times = [t for t in (read_at, hit_at if quiz else None) if t]
        p["feita_em"] = max(times) if p["feita"] and times else None
    return dict(out)


def situation(p, due_date):
    """feita | feita_atrasada | atrasada | fazendo | nao_comecou"""
    if p and p["feita"]:
        return "feita_atrasada" if p["feita_em"] and p["feita_em"] >= deadline(due_date) else "feita"
    if today() > due_date:
        return "atrasada"
    return "fazendo" if p and p["iniciada"] else "nao_comecou"


def _base(a, lang):
    return {"assignment_id": a.assignment_id, "ova_id": a.ova_id.ova_id,
            "modulo": tr(a.ova_id.ova_name, a.ova_id.ova_name_en, lang),
            "prazo": a.due_date.isoformat(), "recado": a.note or None}


def for_class(course_id, class_id, subject_id, students, lang="pt"):
    """Atividades da turma numa matéria, com a situação de cada aluno."""
    rows = list(Assignments.select(Assignments, OVAs).join(OVAs)
                .where((Assignments.course_id == course_id) & (Assignments.class_id == class_id) &
                       (OVAs.subject_id == subject_id) & visible_in_course(course_id))
                .order_by(Assignments.due_date, Assignments.assignment_id))
    done = progress([a.ova_id.ova_id for a in rows], [s.student_id for s in students])
    out = []
    for a in rows:
        people = []
        for s in students:
            p = done.get((a.ova_id.ova_id, s.student_id))
            people.append({"student_id": s.student_id, "nome": s.student_name,
                           "situacao": situation(p, a.due_date),
                           "leitura": p["leitura"] if p else 0,
                           "respondidas": p["respondidas"] if p else 0,
                           "acertos": p["acertos"] if p else 0})
        out.append({**_base(a, lang), "vencida": today() > a.due_date, "alunos": people})
    return out


def for_student(student, lang="pt"):
    """Atividades do aluno: as da turma dele (ou do curso, se ele não tem turma)."""
    course_id = student.__data__.get("course_id")
    if course_id is None:
        return []
    rows = list(Assignments.select(Assignments, OVAs, Subjects).join(OVAs).join(Subjects)
                .where((Assignments.course_id == course_id) &
                       (Assignments.class_id == (student.__data__.get("class_id") or 0)) &
                       visible_in_course(course_id))
                .order_by(Assignments.due_date, Assignments.assignment_id))
    done = progress([a.ova_id.ova_id for a in rows], [student.student_id])
    names = dict(Students.select(Students.student_id, Students.student_name).where(
        Students.student_id.in_([a.created_by for a in rows if a.created_by])).tuples()) if rows else {}
    out = []
    for a in rows:
        subject = a.ova_id.subject_id
        out.append({**_base(a, lang), "materia": tr(subject.subject_name, subject.subject_name_en, lang),
                    "professor": names.get(a.created_by),
                    "dias": (a.due_date - today()).days,
                    "situacao": situation(done.get((a.ova_id.ova_id, student.student_id)), a.due_date)})
    return out
