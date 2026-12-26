"""Conteúdo de OVAs gravado no banco: leitura e publicação de rascunhos.

Contrato: docs/geracao-ova/CONTRATO.md (§5). A publicação roda numa transação
e é idempotente (duplo clique devolve o mesmo ova_id sem duplicar nada).
"""
import copy
import datetime
from urllib.parse import urlparse

from peewee import fn

from edubot.data.models.base import db
from edubot.data.models.classes import ClassSubjects
from edubot.data.models.competencies import Competencies
from edubot.data.models.ova_content import OvaContent
from edubot.data.models.ova_draft import OvaDraft
from edubot.data.models.offerings import Offerings
from edubot.data.models.ovas import OVAs
from edubot.data.models.questions import Questions
from edubot.data.models.resources import Resources
from edubot.services import ova_schema

DEFAULT_QUIZ_GATE = 70
_YOUTUBE_HOSTS = ("youtube.com", "youtu.be")


def _iso(value):
    return value.isoformat() if hasattr(value, "isoformat") else value


def get_content(ova_id, lang="pt"):
    """Última versão do conteúdo do OVA no idioma pedido.

    EN sem tradução publicada cai no PT. Devolve None se o OVA não tem
    conteúdo no banco (OVA antigo, em HTML)."""
    def _latest(code):
        return (OvaContent.select()
                .where((OvaContent.ova_id == ova_id) & (OvaContent.lang == code))
                .order_by(OvaContent.version.desc())
                .first())
    row = _latest("en") if lang == "en" else None
    if row is None:
        row = _latest("pt")
    return row.content_json if row is not None else None


def draft_to_dict(draft, include_package=True):
    """Serialização do rascunho para a API (CONTRATO.md §4)."""
    data = {
        "draft_id": draft.draft_id,
        "status": draft.status,
        "subject_id": draft.__data__.get("subject_id"),
        "course_id": draft.course_id,
        "lesson_date": _iso(draft.lesson_date),
        "plan": draft.plan_json or {},
        "published_ova_id": draft.published_ova_id,
        "created_at": _iso(draft.created_at),
        "updated_at": _iso(draft.updated_at),
    }
    if include_package:
        data["source_text"] = draft.source_text
        data["package"] = draft.package_json or {}
        if isinstance(data["package"], dict) and data["package"].get("plan_changed_after_outline"):
            data["plan_changed_after_outline"] = True
    return data


def _host(url):
    """Hostname em minúsculas (ou "" se a URL não tiver/for inválida)."""
    try:
        return (urlparse(str(url or "").strip()).hostname or "").lower()
    except ValueError:
        return ""


def _host_is(url, domains):
    host = _host(url)
    return any(host == d or host.endswith("." + d) for d in domains)


def _is_youtube(url):
    return _host_is(url, _YOUTUBE_HOSTS)


def _media_resource_kinds(kind, url):
    """(resource_type, media_type) de uma mídia aceita (CONTRATO.md §5, passo 7)."""
    if kind == "video":
        return "video", ("youtube" if _is_youtube(url) else "link")
    if kind == "podcast":
        return "podcast", ("spotify" if _host_is(url, ("spotify.com", "spoti.fi")) else "link")
    return "texto", "link"  # link e leitura


def _en_alternatives(en_question):
    alts = (en_question or {}).get("alternatives")
    if isinstance(alts, dict) and all(alts.get(k) for k in ova_schema.LETTERS):
        return {"alternatives": [alts[k] for k in ova_schema.LETTERS]}
    if isinstance(alts, list) and len(alts) == 4:
        return {"alternatives": list(alts)}
    return None


def visible_in_course(course_id):
    """Expressão peewee: OVAs visíveis para um curso (globais ou do próprio curso)."""
    if course_id is None:
        return OVAs.course_id.is_null()
    return OVAs.course_id.is_null() | (OVAs.course_id == course_id)


def offered_to(student):
    """Expressão peewee sobre Offerings: matérias que o usuário cursa.

    Curso do usuário e, se ele tem turma (migration_028), só as matérias dela. É
    subconsulta (não query à parte), então não muda a contagem de consultas."""
    data = getattr(student, "__data__", {}) or {}
    cond = Offerings.course_id == data.get("course_id")
    if data.get("class_id"):
        cond = cond & Offerings.subject_id.in_(
            ClassSubjects.select(ClassSubjects.subject_id)
            .where(ClassSubjects.class_id == data["class_id"]))
    return cond


def competency_in_course(course_id):
    """Expressão peewee: competências que um curso enxerga (as globais e as dele).

    Sem isto, a competência criada por um visitante da demo aparecia para alunos e
    professores reais da mesma matéria (e entrava nos prompts deles)."""
    if course_id is None:
        return Competencies.course_id.is_null()
    return Competencies.course_id.is_null() | (Competencies.course_id == course_id)


def ova_visible_to(student, ova):
    """O usuário do token pode ver este OVA?

    - OVA de um curso (course_id preenchido): só quem é desse curso; admin sem
      curso (coordenação geral) vê tudo.
    - OVA global: staff vê; aluno só se a matéria é oferecida no curso dele.
    - Aluno com turma (migration_028): só OVAs das matérias da turma."""
    if ova is None:
        return False
    data = getattr(student, "__data__", {}) or {}
    course_id = data.get("course_id")
    role = data.get("role")
    is_admin = role == "admin" or bool(data.get("is_admin"))
    owner = ova.__data__.get("course_id")
    staff = role in ("tutor", "admin") or is_admin
    if owner is not None:
        if owner != course_id:
            return is_admin and course_id is None
        if staff or not data.get("class_id"):
            return True
    elif staff:
        return True
    return course_id is not None and Offerings.select().where(
        offered_to(student) &
        (Offerings.subject_id == ova.__data__["subject_id"])).exists()


def publish_draft(draft, author):
    """Publica o rascunho como OVA. Devolve o ova_id.

    Levanta ValueError(lista_de_erros) se o pacote não passar na validação de
    publicação (a transação é desfeita e o rascunho continua 'rascunho')."""
    now = datetime.datetime.now()
    subject_id = draft.__data__["subject_id"]
    author_id = getattr(author, "student_id", author)

    with db.atomic():
        # 1) "Reserva" o rascunho. Se ninguém mudou (0 linhas), já foi publicado.
        claimed = (OvaDraft.update(status="publicado", updated_at=now)
                   .where((OvaDraft.draft_id == draft.draft_id) &
                          (OvaDraft.status == "rascunho"))
                   .execute())
        if not claimed:
            current = OvaDraft.get_by_id(draft.draft_id)
            if current.status == "publicado" and current.published_ova_id:
                return current.published_ova_id
            raise ValueError(["rascunho não está disponível para publicação"])

        package = copy.deepcopy(draft.package_json or {})
        # 2) validação de publicação (erro => rollback do passo 1)
        errors = ova_schema.validate_package(package, for_publish=True)
        if errors:
            raise ValueError(errors)

        outline = package["outline"]
        en = package.get("en") or {}
        en_ready = en.get("status") == "pronto"
        en_comps = (en.get("competencies") or {}) if en_ready else {}
        en_sections = (en.get("sections") or {}) if en_ready else {}
        en_questions = (en.get("questions") or {}) if en_ready else {}

        # 3) competências: existentes precisam ser da matéria; novas são criadas
        ref_to_id = {}
        for comp in outline["competencies"]:
            ref = comp["ref"]
            if comp.get("existing_id"):
                found = Competencies.get_or_none(
                    (Competencies.competency_id == comp["existing_id"]) &
                    (Competencies.subject_id == subject_id) &
                    competency_in_course(draft.__data__.get("course_id")))
                if found is None:
                    raise ValueError([f"competência {ref}: existing_id {comp['existing_id']} não pertence à matéria"])
                ref_to_id[ref] = found.competency_id
            else:
                created = Competencies.create(
                    competency_description=comp["new"].strip(),
                    competency_description_en=en_comps.get(ref) or None,
                    subject_id=subject_id,
                    course_id=draft.__data__.get("course_id"))      # mesmo escopo do OVA
                ref_to_id[ref] = created.competency_id

        # 4) OVA
        # COALESCE: OVAs antigos (sem position) contam pelo id, então o novo
        # módulo entra no fim da matéria, depois deles.
        last_pos = (OVAs.select(fn.MAX(fn.COALESCE(OVAs.position, OVAs.ova_id)))
                    .where(OVAs.subject_id == subject_id).scalar()) or 0
        gate = package.get("quiz_gate_perc")
        ova = OVAs.create(
            ova_name=outline["title"],
            ova_name_en=(en.get("title") or None) if en_ready else None,
            subject_id=subject_id,
            num_interactions=len(outline["sections"]),
            link="",
            quiz_gate_perc=DEFAULT_QUIZ_GATE if gate is None else gate,
            content_source="db",
            created_by=author_id,
            position=last_pos + 1,
            # visível só no curso em que o rascunho foi criado (demo isolada); dentro
            # dele, recebem todas as turmas que cursam a matéria (migration_028).
            course_id=draft.__data__.get("course_id"))

        # 5) conteúdo PT sempre; EN só com tradução pronta
        OvaContent.create(ova_id=ova.ova_id, lang="pt", version=1,
                          content_json=ova_schema.package_to_content(package, "pt"),
                          created_by=author_id, created_at=now)
        if en_ready:
            OvaContent.create(ova_id=ova.ova_id, lang="en", version=1,
                              content_json=ova_schema.package_to_content(package, "en"),
                              created_by=author_id, created_at=now)

        # 6) questões aceitas
        for idx, q in enumerate(package.get("questions") or []):
            if not q.get("accepted", True):
                continue
            comp_id = ref_to_id.get(q.get("competency_ref"))
            if comp_id is None:
                raise ValueError([f"questions[{idx}].competency_ref: não existe no esboço"])
            en_q = en_questions.get(str(idx)) or en_questions.get(idx) or {}
            Questions.create(
                statement=q["statement"],
                statement_en=en_q.get("statement") or None,
                alternatives={"alternatives": ova_schema.alternatives_list(q["alternatives"])},
                alternatives_en=_en_alternatives(en_q),
                answer=q["answer"],
                difficulty=q["difficulty"],
                competency_id=comp_id,
                ova_id=ova.ova_id)

        # 7) recursos: um "texto" por competência + as mídias aceitas
        sections = outline["sections"]
        section_comp = {s["id"]: s.get("competency_ref") for s in sections}
        for ref, comp_id in ref_to_id.items():
            first = next((s for s in sections if s.get("competency_ref") == ref), None)
            title = (first or {}).get("heading") or outline["title"]
            title_en = (en_sections.get((first or {}).get("id")) or {}).get("heading")
            Resources.create(ova_id=ova.ova_id, resource_type="texto",
                             resource_title=title[:255],
                             resource_title_en=title_en[:255] if title_en else None,
                             resource_url=None, media_type=None,
                             competency_id=comp_id)
        for m in package.get("media") or []:
            if not m.get("accepted"):
                continue
            rtype, mtype = _media_resource_kinds(m.get("kind"), m.get("url"))
            ref = m.get("competency_ref") or section_comp.get(m.get("section_id"))
            Resources.create(ova_id=ova.ova_id, resource_type=rtype,
                             resource_title=(m.get("title") or m["url"])[:255],
                             resource_url=m["url"], media_type=mtype,
                             competency_id=ref_to_id.get(ref))

        # 8) liga o rascunho ao OVA
        OvaDraft.update(published_ova_id=ova.ova_id).where(
            OvaDraft.draft_id == draft.draft_id).execute()
        return ova.ova_id
