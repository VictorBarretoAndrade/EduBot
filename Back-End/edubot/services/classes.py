"""Turmas (migration_028): que matérias cada aluno cursa e os blocos de "Minhas turmas".

O curso segue sendo o limite de isolamento; a turma recorta DENTRO dele. Aluno sem
turma (class_id nulo) vê todas as matérias do curso, como antes da migration."""
from collections import defaultdict

from peewee import fn

from edubot.data.models.classes import Classes, ClassSubjects
from edubot.data.models.competencies import Competencies
from edubot.data.models.offerings import Offerings
from edubot.data.models.ovas import OVAs
from edubot.data.models.student_mastery import StudentMastery
from edubot.data.models.students import Students
from edubot.data.models.subjects import Subjects
from edubot.i18n import tr
from edubot.services.ova_content import visible_in_course

# class_id usado na API para "alunos sem turma definida".
NO_CLASS = 0
# Teto de alunos listados numa turma cadastrada (a consulta é uma só para todos).
MAX_CLASS = 200


def course_classes(course_id):
    return list(Classes.select().where(Classes.course_id == course_id)
                .order_by(Classes.term.desc(), Classes.class_name, Classes.class_id))


def class_in_course(class_id, course_id):
    """Turma do curso, ou None (turma de outro curso conta como inexistente)."""
    return Classes.get_or_none((Classes.class_id == class_id) & (Classes.course_id == course_id))


def students_of(course_id, class_id):
    """Todos os alunos da turma, inclusive quem nunca entrou (é quem o professor mais precisa ver)."""
    return list(Students.select().where((Students.course_id == course_id) & (Students.role == "aluno") &
                                        (Students.class_id == class_id) & Students.deactivated_at.is_null())
                .order_by(Students.student_name, Students.student_id).limit(MAX_CLASS))


def class_to_dict(cls, lang="pt"):
    return {"class_id": cls.class_id, "nome": tr(cls.class_name, cls.class_name_en, lang),
            "periodo": cls.term or None}


def classes_by_subject(course_id, lang="pt"):
    """{subject_id: [turma, ...]} do curso: quem recebe um OVA de cada matéria."""
    classes = course_classes(course_id)
    links = defaultdict(set)
    if classes:
        for cid, sid in (ClassSubjects.select(ClassSubjects.class_id, ClassSubjects.subject_id)
                         .where(ClassSubjects.class_id.in_([c.class_id for c in classes])).tuples()):
            links[sid].add(cid)
    return {sid: [class_to_dict(c, lang) for c in classes if c.class_id in cids]
            for sid, cids in links.items()}


def class_cards(course, lang, load_students, summarize):
    """Um bloco por (matéria, turma). `load_students(class_id)` e `summarize(alunos)`
    vêm do painel do professor: os números do bloco são os mesmos da tela da turma."""
    course_id = course.course_id
    subjects = list(Subjects.select()
                    .join(Offerings, on=(Offerings.subject_id == Subjects.subject_id))
                    .where(Offerings.course_id == course_id).order_by(Subjects.subject_id))
    modules = dict(OVAs.select(OVAs.subject_id, fn.COUNT(OVAs.ova_id))
                   .where(visible_in_course(course_id)).group_by(OVAs.subject_id).tuples())
    classes = course_classes(course_id)
    links = defaultdict(set)
    if classes:
        for cid, sid in (ClassSubjects.select(ClassSubjects.class_id, ClassSubjects.subject_id)
                         .where(ClassSubjects.class_id.in_([c.class_id for c in classes])).tuples()):
            links[cid].add(sid)

    groups = [(class_to_dict(c, lang), links[c.class_id]) for c in classes]
    all_subjects = {s.subject_id for s in subjects}
    groups.append(({"class_id": NO_CLASS, "periodo": None,
                    "nome": (tr(course.course_name, course.course_name_en, lang) if not classes
                             else tr("Sem turma definida", "No class assigned", lang))}, all_subjects))

    cards = []
    for info, subject_ids in groups:
        students = load_students(info["class_id"])
        # O bloco "sem turma" só existe se houver alguém nele (ou se o curso não usa turmas).
        if info["class_id"] == NO_CLASS and classes and not students:
            continue
        at_risk = sum(1 for r in summarize(students) if r["risco"]["em_risco"])
        ids = [s.student_id for s in students]
        mastery = dict(StudentMastery
                       .select(Competencies.subject_id, fn.AVG(StudentMastery.p_mastery))
                       .join(Competencies, on=(StudentMastery.competency_id == Competencies.competency_id))
                       .where(StudentMastery.student_id.in_(ids))
                       .group_by(Competencies.subject_id).tuples()) if ids else {}
        for s in subjects:
            if s.subject_id not in subject_ids:
                continue
            avg = mastery.get(s.subject_id)
            cards.append({
                "class_id": info["class_id"], "turma": info["nome"], "periodo": info["periodo"],
                "subject_id": s.subject_id, "materia": tr(s.subject_name, s.subject_name_en, lang),
                "alunos": len(students), "em_risco": at_risk,
                "modulos": modules.get(s.subject_id, 0),
                "dominio_medio": round(avg, 2) if avg is not None else None,
            })
    cards.sort(key=lambda c: (c["subject_id"], c["class_id"] == NO_CLASS))
    return cards
