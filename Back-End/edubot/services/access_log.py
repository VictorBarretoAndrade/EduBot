"""Registro de acessos (migration_029): quem usa a aplicação, com qual e-mail e quando.

A leitura é só do DONO da aplicação, identificado pelo e-mail que o Google verificou
(EDUBOT_OWNER_EMAILS). O papel admin não serve: na demo todo visitante é admin da
própria turma."""
import datetime
import logging
import os

from peewee import PeeweeException, fn

from edubot.api.google_auth import google_login_enabled
from edubot.data.models.access_log import AccessLog
from edubot.data.models.ovas import OVAs
from edubot.data.models.students import Students

logger = logging.getLogger("edubot.access_log")

GOOGLE, PASSWORD, DEMO, SESSION = "google", "senha", "demo", "sessao"


def _utcnow():
    return datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)


def _person_id(student):
    """O aluno de teste é a mesma pessoa que o coordenador da demo (troca de visão)."""
    if student.demo_kind == "aluno_teste" and student.demo_owner_id:
        return student.demo_owner_id
    return student.student_id


def record(student, method):
    """Grava uma entrada. Falha aqui não pode impedir o login: só vai para o log."""
    try:
        AccessLog.create(student_id=student.student_id, method=method, email=student.email,
                         accessed_at=_utcnow())
    except PeeweeException:
        logger.exception("Não foi possível registrar o acesso")


def record_session(student):
    """Uma linha por dia para quem volta com a sessão aberta, sem passar pelo login."""
    try:
        now, pid = _utcnow(), _person_id(student)
        today = now.replace(hour=0, minute=0, second=0, microsecond=0)
        if (AccessLog.select().where((AccessLog.student_id == pid) &
                                     (AccessLog.accessed_at >= today)).exists()):
            return
        email = (student.email if pid == student.student_id else
                 Students.select(Students.email).where(Students.student_id == pid).scalar())
        AccessLog.create(student_id=pid, method=SESSION, email=email, accessed_at=now)
    except PeeweeException:
        logger.exception("Não foi possível registrar o acesso")


def is_owner(student):
    """Conta Google (nunca a demo anônima) cujo e-mail verificado está na lista de donos."""
    owners = {e.strip().lower() for e in os.environ.get("EDUBOT_OWNER_EMAILS", "").split(",") if e.strip()}
    sub = student.google_sub or ""
    return (google_login_enabled() and bool(sub) and not sub.startswith("anon:")
            and (student.email or "").lower() in owners)


def _iso_utc(value):
    if isinstance(value, str):  # SQLite devolve texto em agregações
        value = datetime.datetime.fromisoformat(value)
    return value.replace(microsecond=0).isoformat() + "Z" if value else None


def people():
    """Uma linha por pessoa, da que entrou por último para a mais antiga."""
    rows = list(AccessLog
                .select(AccessLog.student_id.alias("sid"),
                        fn.MIN(AccessLog.accessed_at).alias("first"),
                        fn.MAX(AccessLog.accessed_at).alias("last"),
                        fn.COUNT(AccessLog.access_id).alias("total"))
                .group_by(AccessLog.student_id)
                .order_by(fn.MAX(AccessLog.accessed_at).desc()).dicts())
    students = {s.student_id: s for s in Students.select()
                .where(Students.student_id.in_([r["sid"] for r in rows]))} if rows else {}
    created = dict(OVAs.select(OVAs.created_by, fn.COUNT(OVAs.ova_id))
                   .where(OVAs.created_by.is_null(False)).group_by(OVAs.created_by).tuples())
    result = []
    for r in rows:
        s = students[r["sid"]]
        sub = s.google_sub or ""
        result.append({
            "nome": s.student_name, "email": s.email,
            "conta": "demo" if sub.startswith("anon:") else "google" if sub else "senha",
            "primeiro_acesso": _iso_utc(r["first"]), "ultimo_acesso": _iso_utc(r["last"]),
            "acessos": r["total"], "ovas_criados": created.get(s.student_id, 0),
        })
    return result
