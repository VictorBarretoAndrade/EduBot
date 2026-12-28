"""Cadastro de alunos pela coordenação (migration_036): planilha, turmas e desativação.

A planilha tem nome e matrícula; a turma é a da página em que ela foi aberta. `plan` diz o
que vai acontecer com cada linha e não grava nada; `apply` grava o mesmo plano. Repetir a
mesma planilha não duplica ninguém."""
import csv
import datetime
import io
import re
import secrets
import unicodedata
from concurrent.futures import ThreadPoolExecutor

from peewee import fn

from edubot.api.auth import hash_password
from edubot.data.models.base import db
from edubot.data.models.classes import Classes, ClassSubjects
from edubot.data.models.offerings import Offerings
from edubot.data.models.students import Students
from edubot.services import demo

MAX_ROWS = 200
MAX_CHARS = 100_000
MAX_NAME = 100
RA_RE = re.compile(r"^[A-Za-z0-9._/-]{1,32}$")
# Sem caracteres ambíguos (0/O, 1/l/I): alguém vai ditar ou anotar.
ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"
NAME_HEADERS = {"nome", "aluno", "nome completo", "nome do aluno", "name", "student", "full name"}
RA_HEADERS = {"ra", "matricula", "codigo", "id", "registro", "student id", "registration"}


class RosterError(Exception):
    pass


def can_manage(user):
    """Só a coordenação cadastra: o professor vê a turma, mas não cria conta."""
    return (user.role or "aluno") == "admin" or bool(user.is_admin)


def _norm(text):
    text = unicodedata.normalize("NFKD", str(text)).encode("ascii", "ignore").decode()
    return " ".join(text.lower().replace("_", " ").split()).strip(" .:º")


def parse(text):
    """[(linha, nome, matrícula)] de um CSV com ; , ou tabulação, com ou sem cabeçalho."""
    if not isinstance(text, str) or not text.strip():
        raise RosterError("A planilha está vazia.")
    if len(text) > MAX_CHARS:
        raise RosterError("A planilha é grande demais. Envie até 200 alunos por vez.")
    text = text.lstrip("\ufeff")
    first = next(line for line in text.splitlines() if line.strip())
    sep = max(";\t,", key=first.count)
    try:                                             # newline=None aceita também o \r sozinho
        rows = [(i, [c.strip() for c in r]) for i, r in
                enumerate(csv.reader(io.StringIO(text, newline=None), delimiter=sep), 1)
                if any(c.strip() for c in r)]
    except csv.Error:
        raise RosterError("Não deu para ler a planilha. Copie as colunas nome e matrícula e cole de novo.")
    if not rows:
        raise RosterError("A planilha está vazia.")
    head = [_norm(c) for c in rows[0][1]]
    name_col = next((i for i, h in enumerate(head) if h in NAME_HEADERS), None)
    ra_col = next((i for i, h in enumerate(head) if h in RA_HEADERS), None)
    if name_col is not None and ra_col is not None:
        rows = rows[1:]
    elif name_col is None and ra_col is None:
        name_col, ra_col = 0, 1                      # sem cabeçalho: nome, matrícula
    else:
        raise RosterError("A planilha precisa das colunas nome e matrícula.")
    if not rows:
        raise RosterError("A planilha só tem o cabeçalho.")
    if len(rows) > MAX_ROWS:
        raise RosterError(f"Envie até {MAX_ROWS} alunos por vez.")
    cell = lambda r, i: r[i] if i < len(r) else ""   # noqa: E731
    return [(n, " ".join(cell(r, name_col).split()), cell(r, ra_col)) for n, r in rows]


def plan(course_id, class_id, text):
    """O que vai acontecer com cada linha: novo, ja_na_turma, muda_de_turma, reativa ou erro."""
    rows = parse(text)
    if demo.is_demo_course(course_id):
        # A matrícula vale para a plataforma inteira: sem o prefixo, um visitante da
        # demonstração ocuparia a de um aluno de verdade.
        prefix = f"d{course_id}-"
        own = {s.ra.lower() for s in Students.select(Students.ra).where(Students.course_id == course_id)}
        rows = [(n, name, ra if not ra or ra.lower().startswith(prefix) or ra.lower() in own else prefix + ra)
                for n, name, ra in rows]
    wanted = {ra.lower() for _, _, ra in rows if ra}
    known = {s.ra.lower(): s for s in Students.select().where(fn.LOWER(Students.ra).in_(wanted))} if wanted else {}
    classes = dict(Classes.select(Classes.class_id, Classes.class_name)
                   .where(Classes.course_id == course_id).tuples())
    seen, out = set(), []
    for line, name, ra in rows:
        item = {"linha": line, "nome": name, "ra": ra, "situacao": "novo", "detalhe": None}
        out.append(item)
        old = known.get(ra.lower())

        def error(code):
            item.update(situacao="erro", detalhe=code)
        if not ra:
            error("sem_matricula")
        elif not RA_RE.match(ra):
            error("matricula_invalida")
        elif ra.lower() in seen:
            error("repetida")
        elif old is None and not name:
            error("sem_nome")
        elif len(name) > MAX_NAME:
            error("nome_longo")
        elif old is not None and ((old.role or "aluno") != "aluno" or old.is_admin
                                  or old.__data__["course_id"] != course_id):
            error("matricula_em_uso")
        elif old is not None:
            item["student_id"] = old.student_id
            item["nome"] = old.student_name          # o nome cadastrado não muda pela planilha
            if old.deactivated_at is not None:
                item["situacao"] = "reativa"
            elif old.class_id == class_id:
                item["situacao"] = "ja_na_turma"
            else:
                item.update(situacao="muda_de_turma", detalhe=classes.get(old.class_id))
        seen.add(ra.lower())
    new = sum(1 for i in out if i["situacao"] == "novo")
    if demo.is_demo_course(course_id) and new:
        total = Students.select().where((Students.course_id == course_id) & (Students.role == "aluno")).count()
        if total + new > demo.MAX_STUDENTS:
            raise RosterError(f"A demonstração aceita até {demo.MAX_STUDENTS} alunos.")
    return out


def apply(author, class_id, text):
    """Grava o plano. Linhas com erro ficam de fora. Devolve o plano com a senha dos novos."""
    course_id = author.__data__["course_id"]
    items = plan(course_id, class_id, text)
    new = [i for i in items if i["situacao"] == "novo"]
    for i in new:
        i["senha"] = "".join(secrets.choice(ALPHABET) for _ in range(8))
    # O hash da senha é lento de propósito; o OpenSSL solta o GIL, então rende em paralelo.
    with ThreadPoolExecutor(4) as pool:
        hashes = list(pool.map(hash_password, [i["senha"] for i in new]))
    is_demo = demo.is_demo_course(course_id)
    with db.atomic():
        for i, hashed in zip(new, hashes):
            student = Students.create(
                ra=i["ra"], student_password=hashed, student_name=i["nome"], course_id=course_id,
                is_admin=False, role="aluno", class_id=class_id, must_change_password=True,
                demo_owner_id=(author.demo_owner_id or author.student_id) if is_demo else None,
                demo_kind=demo.KIND_CREATED if is_demo else None)
            i["student_id"] = student.student_id
        moved = [i["student_id"] for i in items if i["situacao"] in ("muda_de_turma", "reativa")]
        if moved:
            Students.update(class_id=class_id, deactivated_at=None).where(
                Students.student_id.in_(moved)).execute()
    return items


def create_class(course_id, name, term, subject_ids):
    name, term = " ".join(str(name or "").split()), " ".join(str(term or "").split())
    if not name or len(name) > 100:
        raise RosterError("Dê um nome à turma (até 100 caracteres).")
    if len(term) > 20:
        raise RosterError("O período pode ter até 20 caracteres.")
    offered = {sid for (sid,) in Offerings.select(Offerings.subject_id).where(
        Offerings.course_id == course_id).tuples()}
    if (not isinstance(subject_ids, list) or not subject_ids
            or any(isinstance(s, bool) or not isinstance(s, int) or s not in offered for s in subject_ids)):
        raise RosterError("Escolha pelo menos uma matéria do curso.")
    with db.atomic():
        if Classes.select().where((Classes.course_id == course_id) & (Classes.term == term) &
                                  (fn.LOWER(Classes.class_name) == name.lower())).exists():
            raise RosterError("Já existe uma turma com este nome neste período.")
        row = Classes.create(course_id=course_id, class_name=name, term=term,
                             created_at=datetime.datetime.now())
        for sid in sorted(set(subject_ids)):
            ClassSubjects.create(class_id=row.class_id, subject_id=sid)
    return row


def set_active(student, active):
    Students.update(deactivated_at=None if active else datetime.datetime.now()).where(
        Students.student_id == student.student_id).execute()


def deactivated(course_id, class_id):
    in_class = Students.class_id == class_id if class_id else Students.class_id.is_null()
    return [{"student_id": s.student_id, "nome": s.student_name, "ra": s.ra} for s in Students.select().where(
        (Students.course_id == course_id) & (Students.role == "aluno") & in_class &
        Students.deactivated_at.is_null(False)).order_by(Students.student_name)]
