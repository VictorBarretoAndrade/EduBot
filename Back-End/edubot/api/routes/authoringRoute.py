import logging
import os
# Autoria de OVAs por IA (CONTRATO.md §4): o professor cria um rascunho a partir
# do plano de aula, a IA gera esboço/seções/questões/mídias, o professor revisa e
# publica. Tudo sob /authoring/*, só para tutor/admin.
#
# Segurança: o autor vem do TOKEN (nunca do payload); a matéria precisa estar em
# Offerings do curso do professor; rascunho de outro autor responde 404.
import copy
import datetime
import time
from collections import defaultdict, deque
from functools import wraps
from urllib.parse import urlparse

from flask import Blueprint, g, jsonify, request
from peewee import PeeweeException

from edubot.agent import authoring, llm
from edubot.api.auth import is_staff, require_auth
from edubot.api.http import get_lang, get_payload
from edubot.data.models.competencies import Competencies
from edubot.data.models.offerings import Offerings
from edubot.data.models.ova_draft import OvaDraft
from edubot.data.models.ovas import OVAs
from edubot.data.models.subjects import Subjects
from edubot.services import demo, ova_schema
from edubot.services.classes import classes_by_subject
from edubot.services.ova_content import (cancel_edition, competency_in_course, draft_to_dict,
                                         duplicate_draft, publish_draft, reopen_draft, set_on_air)

app_authoring = Blueprint("authoring", __name__)

MAX_TOPICS = 10
MAX_SOURCE_CHARS = 200_000
MAX_URL_CHARS = 2000

# Rate limit simples em memória das chamadas de geração (por autor).
GEN_LIMIT = 30
GEN_WINDOW_SECONDS = 60
_gen_calls = defaultdict(deque)


# Cota diária da DEMO pública com IA real (as contas da demo são anônimas: sem
# isto, visitantes esgotariam o teto diário da autoria de todo mundo). Conta
# chamadas de geração. Com IA real um OVA completo gasta ~25 (medido em 16/12 com
# tools/smoke_autoria.py), então os padrões dão ~10 OVAs por conta e ~48 por dia.
# O gasto em dinheiro continua limitado pelo teto EDUBOT_AUTHORING_DAILY_BUDGET_USD.
# Em memória: zera ao reiniciar o processo, o que é aceitável aqui.
_demo_day = {"day": None, "total": 0, "by_author": defaultdict(int)}


def _demo_limits():
    return (int(os.environ.get("EDUBOT_AUTHORING_DEMO_CALLS_PER_AUTHOR_DAY") or 250),
            int(os.environ.get("EDUBOT_AUTHORING_DEMO_CALLS_PER_DAY") or 1200))


def reset_generation_limit():
    _gen_calls.clear()
    _demo_day.update(day=None, total=0, by_author=defaultdict(int))


class _ApiError(Exception):
    def __init__(self, status, message, details=None):
        super().__init__(message)
        self.status = status
        self.message = message
        self.details = details or []


@app_authoring.errorhandler(_ApiError)
def _handle_api_error(err):
    return jsonify({"error": err.message, "details": err.details}), err.status


def staff_only(view):
    """
    require_auth + papel de gestão (tutor/admin): aluno recebe 403."""
    @wraps(view)
    @require_auth
    def wrapper(*args, **kwargs):
        if not is_staff(g.student):
            return jsonify({"error": "Acesso restrito a professores", "details": []}), 403
        return view(*args, **kwargs)
    return wrapper


def _now():
    return datetime.datetime.now()


def _is_admin():
    """Coordenação geral (vê e publica em qualquer curso).

    Auditoria 2026-12-16: o coordenador da DEMO (anônimo ou login Google) também é
    role="admin", mas só do curso-sandbox dele; sem esta exclusão um visitante
    listava/lia rascunhos de professores reais e publicava em cursos reais."""
    data = getattr(g.student, "__data__", {}) or {}
    if data.get("demo_kind") or data.get("demo_owner_id"):
        return False
    return (getattr(g.student, "role", None) or "aluno") == "admin"


def _own_course_id():
    # __data__ evita a query de resolver a FK.
    return g.student.__data__.get("course_id")


def _check_rate_limit():
    calls = _gen_calls[g.student.student_id]
    cutoff = time.monotonic() - GEN_WINDOW_SECONDS
    while calls and calls[0] < cutoff:
        calls.popleft()
    if len(calls) >= GEN_LIMIT:
        raise _ApiError(429, "Muitas gerações em pouco tempo; aguarde um minuto.")
    calls.append(time.monotonic())
    _check_demo_quota()


def _check_demo_quota():
    if not llm.is_real(breaker="authoring"):
        return  # mock: sem custo
    if not demo.is_demo_course(_own_course_id()):
        return
    today = datetime.date.today()
    if _demo_day["day"] != today:
        _demo_day.update(day=today, total=0, by_author=defaultdict(int))
    per_author, per_day = _demo_limits()
    author = g.student.student_id
    if _demo_day["by_author"][author] >= per_author or _demo_day["total"] >= per_day:
        raise _ApiError(429, "A demonstração atingiu o limite diário de gerações com IA. "
                             "Tente de novo amanhã.")
    _demo_day["by_author"][author] += 1
    _demo_day["total"] += 1


def _generate(fn, *args):
    """Chama o gerador mapeando seus erros para HTTP (429/502/501)."""
    _check_rate_limit()
    try:
        return fn(*args)
    except authoring.AuthoringPaused as err:
        raise _ApiError(503, str(err))
    except authoring.AuthoringBudgetExceeded as err:
        raise _ApiError(429, str(err) or "Teto diário de geração atingido.")
    except authoring.AuthoringError as err:
        raise _ApiError(502, str(err) or "Falha na geração.")
    except NotImplementedError:
        raise _ApiError(501, "Geração ainda não disponível.")
    except (KeyError, TypeError, ValueError, IndexError) as err:
        # Saída da LLM num formato inesperado que escapou da validação: 502 (tente
        # de novo), não 500.
        logging.getLogger(__name__).exception("Falha inesperada no gerador: %s", err)
        raise _ApiError(502, "A IA devolveu um resultado inesperado. Tente de novo.")


def _resolve_course(subject_id, course_id_param):
    """Curso em que a matéria será trabalhada (e confere o escopo)."""
    course_id = _own_course_id()
    if _is_admin() and course_id_param is not None:
        if isinstance(course_id_param, bool) or not isinstance(course_id_param, int):
            raise _ApiError(400, "course_id inválido")
        course_id = course_id_param
    elif _is_admin():
        # Admin sem course_id no corpo: usa o próprio curso se ele oferece a
        # matéria; senão a primeira oferta válida da matéria.
        own_ok = course_id is not None and Offerings.select().where(
            (Offerings.course_id == course_id) & (Offerings.subject_id == subject_id)).exists()
        if not own_ok:
            first = (Offerings.select(Offerings.course_id)
                     .where(Offerings.subject_id == subject_id)
                     .order_by(Offerings.offering_id).first())
            course_id = first.__data__["course_id"] if first is not None else None
    in_scope = (course_id is not None and
                Offerings.select().where((Offerings.course_id == course_id) &
                                         (Offerings.subject_id == subject_id)).exists())
    if not in_scope:
        raise _ApiError(404, "Matéria não encontrada no seu curso")
    return course_id


def _subject_dict(subject_id, course_id):
    subject = Subjects.get_or_none(Subjects.subject_id == subject_id)
    if subject is None:
        raise _ApiError(404, "Matéria não encontrada")
    comps = (Competencies.select()
             .where((Competencies.subject_id == subject_id) & competency_in_course(course_id))
             .order_by(Competencies.competency_id))
    return {
        "subject_id": subject.subject_id,
        "name": subject.subject_name,
        "competencies": [{"id": c.competency_id, "description": c.competency_description}
                         for c in comps],
    }


def _load_draft(draft_id, editable=False):
    draft = OvaDraft.get_or_none(OvaDraft.draft_id == draft_id)
    mine = draft is not None and (draft.author_id == g.student.student_id or _is_admin())
    if not mine or draft.status == "descartado":
        raise _ApiError(404, "Rascunho não encontrado")
    if editable and draft.status != "rascunho":
        raise _ApiError(409, "Rascunho já publicado; não pode mais ser alterado")
    return draft


def _pkg(draft):
    pkg = copy.deepcopy(draft.package_json) if isinstance(draft.package_json, dict) else {}
    pkg.setdefault("outline_approved", False)
    pkg.setdefault("sections", {})
    pkg.setdefault("questions", [])
    pkg.setdefault("media", [])
    pkg.setdefault("quiz_gate_perc", None)
    return pkg


def _save(draft, pkg, extra=None, expect_updated_at=None):
    # Revisão Opus: UPDATE condicional (só o pacote, só se ainda for rascunho).
    # Um save() completo regravaria status/published_ova_id lidos ANTES de uma
    # publicação concorrente e reabriria o rascunho já publicado.
    # `extra`: outras colunas a gravar junto (ex.: plano). `expect_updated_at`:
    # só grava se ninguém alterou o rascunho desde a leitura (edição concorrente).
    now = _now()
    cond = (OvaDraft.draft_id == draft.draft_id) & (OvaDraft.status == "rascunho")
    if expect_updated_at is not None:
        cond = cond & (OvaDraft.updated_at == expect_updated_at)
    changed = (OvaDraft.update(package_json=pkg, updated_at=now, **(extra or {}))
               .where(cond).execute())
    if not changed:
        if expect_updated_at is not None:
            fresh = OvaDraft.get_or_none(OvaDraft.draft_id == draft.draft_id)
            if fresh is not None and fresh.status == "rascunho":
                raise _ApiError(409, "O rascunho foi alterado em outra aba; recarregue e tente de novo.")
        raise _ApiError(409, "O rascunho não está mais em edição (publicado ou descartado).")
    draft.package_json = pkg
    draft.updated_at = now
    for key, value in (extra or {}).items():
        setattr(draft, key, value)
    return jsonify(draft_to_dict(draft))


def _reload_editable(draft):
    """Recarrega o rascunho DEPOIS de uma geração demorada.

    A LLM pode levar minutos; nesse tempo o professor pode ter editado ou publicado.
    Devolve o rascunho fresco (para mesclar só a fatia gerada) ou 409 se ele já não
    estiver em edição."""
    fresh = OvaDraft.get_or_none(OvaDraft.draft_id == draft.draft_id)
    if fresh is None or fresh.status != "rascunho":
        raise _ApiError(409, "O rascunho não está mais em edição (publicado ou descartado).")
    return fresh


def _hydrate_descriptions(outline, subject_id, course_id):
    """Preenche `description` das competências existing_id a partir do banco."""
    ids = [c["existing_id"] for c in outline.get("competencies") or []
           if isinstance(c, dict) and c.get("existing_id")]
    if not ids:
        return outline
    desc = {c.competency_id: c.competency_description for c in Competencies.select().where(
        (Competencies.competency_id.in_(ids)) & (Competencies.subject_id == subject_id) &
        competency_in_course(course_id))}
    for c in outline["competencies"]:
        if isinstance(c, dict) and c.get("existing_id") in desc:
            c["description"] = desc[c["existing_id"]]
    return outline


def _mark_en_stale(pkg):
    if isinstance(pkg.get("en"), dict):
        pkg["en"]["status"] = "desatualizado"


def _need_outline(pkg, approved=False):
    if not isinstance(pkg.get("outline"), dict):
        raise _ApiError(409, "Gere o esboço antes")
    if approved and not pkg.get("outline_approved"):
        raise _ApiError(409, "Aprove o esboço antes")
    return pkg["outline"]


def _prune_to_outline(pkg):
    """Remove seções/questões/mídias que apontam para algo que o esboço não tem mais."""
    outline = pkg["outline"]
    sids = {s["id"] for s in outline["sections"]}
    refs = {c["ref"] for c in outline["competencies"]}
    pkg["sections"] = {k: v for k, v in pkg["sections"].items() if k in sids}
    pkg["questions"] = [q for q in pkg["questions"] if q.get("competency_ref") in refs]
    pkg["media"] = [m for m in pkg["media"]
                    if (not m.get("competency_ref") or m["competency_ref"] in refs)
                    and (not m.get("section_id") or m["section_id"] in sids)]


def _plan_errors(plan, source_text):
    if not isinstance(plan, dict):
        return ["plan: precisa ser objeto"]
    errors = []
    title = plan.get("title")
    if not isinstance(title, str) or not title.strip():
        errors.append("plan.title: obrigatório")
    topics = plan.get("topics")
    if (not isinstance(topics, list) or not 1 <= len(topics) <= MAX_TOPICS
            or not all(isinstance(t, str) and t.strip() for t in topics)):
        errors.append(f"plan.topics: lista com 1 a {MAX_TOPICS} tópicos")
    for key in ("capacities", "socioemotional"):
        value = plan.get(key)
        if value is not None and (not isinstance(value, list)
                                  or not all(isinstance(t, str) for t in value)):
            errors.append(f"plan.{key}: lista de textos")
    for key in ("strategy", "objective", "assessment", "instructions"):
        value = plan.get(key)
        if value is not None and not isinstance(value, str):
            errors.append(f"plan.{key}: precisa ser texto")
    hours = plan.get("workload_hours")
    if hours is not None and (isinstance(hours, bool) or not isinstance(hours, (int, float))):
        errors.append("plan.workload_hours: precisa ser número")
    if source_text is not None:
        if not isinstance(source_text, str):
            errors.append("source_text: precisa ser texto")
        elif len(source_text) > MAX_SOURCE_CHARS:
            errors.append(f"source_text: máximo de {MAX_SOURCE_CHARS} caracteres")
        elif source_text.strip() and plan.get("rights_ack") is not True:
            errors.append("plan.rights_ack: confirme que tem direito de usar o material")
    return errors


def _parse_date(value):
    if not value:
        return None
    try:
        return datetime.date.fromisoformat(value)
    except (TypeError, ValueError):
        raise _ApiError(422, "Dados inválidos", ["plan.lesson_date: use YYYY-MM-DD"])


# --------------------------------------------------------------------- matérias
@app_authoring.route("/authoring/subjects", methods=["GET"])
@staff_only
def list_subjects():
    query = (Offerings.select(Offerings.course_id, Subjects)
             .join(Subjects, on=(Offerings.subject_id == Subjects.subject_id))
             .order_by(Subjects.subject_id))
    own = _own_course_id()
    if not _is_admin() or own is not None:
        query = query.where(Offerings.course_id == own)
    offerings = list(query)
    if _is_admin() and own is None:
        # Admin sem curso vê todas as ofertas, sem repetir a matéria.
        seen, unique = set(), []
        for o in offerings:
            if o.subject_id.subject_id not in seen:
                seen.add(o.subject_id.subject_id)
                unique.append(o)
        offerings = unique
    subject_ids = {o.subject_id.subject_id for o in offerings}
    comps = defaultdict(list)
    for c in (Competencies.select().where(Competencies.subject_id.in_(list(subject_ids)))
              .order_by(Competencies.competency_id)):
        comps[c.__data__["subject_id"]].append(c)
    # Turmas que recebem o OVA de cada matéria (migration_028); vazio = curso sem turmas.
    lang = get_lang()
    by_course = {cid: classes_by_subject(cid, lang)
                 for cid in {o.__data__["course_id"] for o in offerings}}
    return jsonify([{
        "subject_id": o.subject_id.subject_id,
        "name": o.subject_id.subject_name,
        "name_en": o.subject_id.subject_name_en,
        "course_id": o.__data__["course_id"],
        "competencies": [{"id": c.competency_id, "description": c.competency_description}
                         for c in comps[o.subject_id.subject_id]
                         if c.course_id in (None, o.__data__["course_id"])],
        "classes": by_course[o.__data__["course_id"]].get(o.subject_id.subject_id, []),
    } for o in offerings])


# ------------------------------------------------------- vários módulos de um material
@app_authoring.route("/authoring/plan-modules", methods=["POST"])
@staff_only
def plan_modules():
    """Propõe uma aula por módulo a partir do material da matéria. Não grava nada."""
    body = get_payload()
    errors = []
    subject_id = body.get("subject_id")
    if isinstance(subject_id, bool) or not isinstance(subject_id, int):
        errors.append("subject_id: obrigatório (inteiro)")
    source_text = body.get("source_text")
    if not isinstance(source_text, str) or not source_text.strip():
        errors.append("source_text: obrigatório (texto não vazio)")
    elif len(source_text) > MAX_SOURCE_CHARS:
        errors.append(f"source_text: máximo de {MAX_SOURCE_CHARS} caracteres")
    if body.get("rights_ack") is not True:
        errors.append("rights_ack: confirme que tem direito de usar o material")
    max_modules = body.get("max_modules", 6)
    if max_modules is None:
        max_modules = 6
    if isinstance(max_modules, bool) or not isinstance(max_modules, int) or not 1 <= max_modules <= 12:
        errors.append("max_modules: inteiro de 1 a 12")
    instructions = body.get("instructions")
    if instructions is not None and (not isinstance(instructions, str) or len(instructions) > 2000):
        errors.append("instructions: texto de até 2000 caracteres")
    if errors:
        raise _ApiError(422, "Dados inválidos", errors)
    course_id = _resolve_course(subject_id, body.get("course_id"))
    subject = _subject_dict(subject_id, course_id)
    lang = get_lang()

    def run():
        mock = authoring._is_mock()
        return authoring.plan_modules(source_text, subject, max_modules, instructions, lang), mock

    modules, mock = _generate(run)
    return jsonify({"modules": modules, "mock": bool(mock)})


# -------------------------------------------------------------------- rascunhos
@app_authoring.route("/authoring/drafts", methods=["GET"])
@staff_only
def list_drafts():
    query = OvaDraft.select().where(OvaDraft.status != "descartado")
    if not _is_admin():
        query = query.where(OvaDraft.author_id == g.student.student_id)
    query = query.order_by(OvaDraft.updated_at.desc(), OvaDraft.draft_id.desc())
    drafts = list(query)
    ova_ids = [d.published_ova_id for d in drafts if d.published_ova_id]
    off = {o.ova_id for o in OVAs.select(OVAs.ova_id).where(
        OVAs.ova_id.in_(ova_ids) & OVAs.unpublished_at.is_null(False))} if ova_ids else set()
    items = []
    for d in drafts:
        item = draft_to_dict(d, include_package=False, unpublished=d.published_ova_id in off)
        item["title"] = (d.plan_json or {}).get("title")
        items.append(item)
    return jsonify(items)


@app_authoring.route("/authoring/drafts", methods=["POST"])
@staff_only
def create_draft():
    body = get_payload()
    subject_id = body.get("subject_id")
    if isinstance(subject_id, bool) or not isinstance(subject_id, int):
        raise _ApiError(422, "Dados inválidos", ["subject_id: obrigatório (inteiro)"])
    plan = body.get("plan")
    source_text = body.get("source_text")
    errors = _plan_errors(plan, source_text)
    if errors:
        raise _ApiError(422, "Plano inválido", errors)
    lesson_date = _parse_date(plan.get("lesson_date"))
    course_id = _resolve_course(subject_id, body.get("course_id"))
    now = _now()
    draft = OvaDraft.create(
        author_id=g.student.student_id, course_id=course_id, subject_id=subject_id,
        status="rascunho", lesson_date=lesson_date, plan_json=plan,
        source_text=source_text or None,
        package_json={"outline_approved": False, "sections": {}, "questions": [],
                      "media": [], "quiz_gate_perc": None},
        created_at=now, updated_at=now)
    return jsonify(draft_to_dict(draft)), 201


@app_authoring.route("/authoring/drafts/<int:draft_id>", methods=["GET"])
@staff_only
def get_draft(draft_id):
    return jsonify(draft_to_dict(_load_draft(draft_id)))


@app_authoring.route("/authoring/drafts/<int:draft_id>", methods=["DELETE"])
@staff_only
def discard_draft(draft_id):
    draft = _load_draft(draft_id, editable=True)
    if draft.published_ova_id is not None:      # módulo no ar: descarta só as mudanças
        cancel_edition(draft)
        return jsonify({"ok": True, "restored": True})
    draft.status = "descartado"
    draft.updated_at = _now()
    draft.save()
    return jsonify({"ok": True})


# ------------------------------------------- depois de publicado (migration_033)
def _load_published(draft_id):
    draft = _load_draft(draft_id)
    if draft.published_ova_id is None:
        raise _ApiError(409, "Este módulo ainda não foi publicado.")
    return draft


@app_authoring.route("/authoring/drafts/<int:draft_id>/reopen", methods=["POST"])
@staff_only
def reopen(draft_id):
    """Editar um módulo publicado. Os alunos seguem vendo a versão no ar até republicar."""
    draft = _load_published(draft_id)
    if draft.status == "publicado":
        reopen_draft(draft)
    return jsonify(draft_to_dict(OvaDraft.get_by_id(draft_id)))


@app_authoring.route("/authoring/drafts/<int:draft_id>/on-air", methods=["PUT"])
@staff_only
def on_air(draft_id):
    """Tira o módulo do ar ({"on_air": false}) ou devolve ({"on_air": true})."""
    draft = _load_published(draft_id)
    value = get_payload().get("on_air")
    if not isinstance(value, bool):
        raise _ApiError(422, "Dados inválidos", ["on_air: true ou false"])
    set_on_air(draft.published_ova_id, value)
    return jsonify(draft_to_dict(OvaDraft.get_by_id(draft_id)))


@app_authoring.route("/authoring/drafts/<int:draft_id>/duplicate", methods=["POST"])
@staff_only
def duplicate(draft_id):
    draft = _load_draft(draft_id)
    base = str((draft.plan_json or {}).get("title") or "").strip()
    title = f"{base} ({'copy' if get_lang() == 'en' else 'cópia'})"[:200]
    return jsonify(draft_to_dict(duplicate_draft(draft, g.student, title))), 201


# ----------------------------------------------------------------------- esboço
@app_authoring.route("/authoring/drafts/<int:draft_id>/outline", methods=["POST"])
@staff_only
def generate_outline(draft_id):
    draft = _load_draft(draft_id, editable=True)
    pkg = _pkg(draft)
    subject = _subject_dict(draft.__data__["subject_id"], draft.__data__.get("course_id"))
    outline = _generate(authoring.generate_outline, draft.plan_json,
                        draft.source_text, subject, get_lang())
    errors = ova_schema.validate_outline(outline)
    if errors:
        raise _ApiError(502, "A IA devolveu um esboço inválido", errors)
    pkg["outline"] = outline
    pkg["outline_approved"] = False
    pkg.pop("plan_changed_after_outline", None)
    _prune_to_outline(pkg)
    _mark_en_stale(pkg)
    return _save(draft, pkg)


@app_authoring.route("/authoring/drafts/<int:draft_id>/plan", methods=["PUT"])
@staff_only
def update_plan(draft_id):
    draft = _load_draft(draft_id, editable=True)
    body = get_payload()
    plan = body.get("plan")
    source_text = body.get("source_text", draft.source_text)
    errors = _plan_errors(plan, source_text)
    if errors:
        raise _ApiError(422, "Plano inválido", errors)
    lesson_date = _parse_date(plan.get("lesson_date"))
    new_source = source_text or None
    pkg = _pkg(draft)
    # Editar o plano não apaga o esboço: só avisa que ele veio do plano anterior.
    if (isinstance(pkg.get("outline"), dict)
            and (plan != (draft.plan_json or {}) or new_source != (draft.source_text or None))):
        pkg["plan_changed_after_outline"] = True
    return _save(draft, pkg,
                 extra={"plan_json": plan, "source_text": new_source, "lesson_date": lesson_date},
                 expect_updated_at=draft.updated_at)


@app_authoring.route("/authoring/drafts/<int:draft_id>/outline", methods=["PUT"])
@staff_only
def update_outline(draft_id):
    draft = _load_draft(draft_id, editable=True)
    body = get_payload()
    outline = body.get("outline")
    errors = ova_schema.validate_outline(outline)
    if not errors:
        valid_ids = {c.competency_id for c in Competencies.select(Competencies.competency_id).where(
            (Competencies.subject_id == draft.__data__["subject_id"]) &
            competency_in_course(draft.__data__.get("course_id")))}
        seen_existing = set()
        for i, comp in enumerate(outline["competencies"]):
            existing = comp.get("existing_id")
            if existing is None:
                continue
            if isinstance(existing, bool) or not isinstance(existing, int) or existing not in valid_ids:
                errors.append(f"outline.competencies[{i}].existing_id: não é competência da matéria")
            elif existing in seen_existing:
                errors.append(f"outline.competencies[{i}].existing_id: competência repetida no esboço")
            seen_existing.add(existing)
    if errors:
        raise _ApiError(422, "Esboço inválido", errors)
    _hydrate_descriptions(outline, draft.__data__["subject_id"], draft.__data__.get("course_id"))
    pkg = _pkg(draft)
    pkg["outline"] = outline
    pkg["outline_approved"] = body.get("approve") is True
    _prune_to_outline(pkg)
    _mark_en_stale(pkg)
    return _save(draft, pkg)


# ----------------------------------------------------------------------- seções
@app_authoring.route("/authoring/drafts/<int:draft_id>/sections/<sid>/generate", methods=["POST"])
@staff_only
def generate_section(draft_id, sid):
    draft = _load_draft(draft_id, editable=True)
    pkg = _pkg(draft)
    outline = _need_outline(pkg, approved=True)
    if sid not in {s["id"] for s in outline["sections"]}:
        raise _ApiError(404, "Seção não encontrada no esboço")
    result = _generate(authoring.generate_section, draft.plan_json, outline, sid,
                       draft.source_text, get_lang())
    errors = ova_schema.validate_blocks((result or {}).get("blocks"), f"seção {sid}")
    if errors:
        raise _ApiError(502, "A IA devolveu blocos inválidos", errors)
    # Mescla só esta seção sobre o rascunho ATUAL (não o lido antes da geração).
    draft = _reload_editable(draft)
    pkg = _pkg(draft)
    outline = _need_outline(pkg, approved=True)
    if sid not in {s["id"] for s in outline["sections"]}:
        raise _ApiError(409, "O esboço mudou durante a geração; a seção não existe mais.")
    pkg["sections"][sid] = {
        "blocks": result["blocks"],
        "warnings": result.get("warnings") or [],
        "sources": result.get("sources") or [],
        "generated_at": _now().isoformat(),
    }
    _mark_en_stale(pkg)
    return _save(draft, pkg)


@app_authoring.route("/authoring/drafts/<int:draft_id>/sections/<sid>", methods=["PUT"])
@staff_only
def update_section(draft_id, sid):
    draft = _load_draft(draft_id, editable=True)
    pkg = _pkg(draft)
    outline = _need_outline(pkg)
    if sid not in {s["id"] for s in outline["sections"]}:
        raise _ApiError(404, "Seção não encontrada no esboço")
    blocks = get_payload().get("blocks")
    errors = ova_schema.validate_blocks(blocks, f"seção {sid}")
    if errors:
        raise _ApiError(422, "Blocos inválidos", errors)
    current = pkg["sections"].get(sid) or {}
    pkg["sections"][sid] = {**current, "blocks": blocks}
    _mark_en_stale(pkg)
    return _save(draft, pkg)


# ---------------------------------------------------------------------- questões
@app_authoring.route("/authoring/drafts/<int:draft_id>/questions/generate", methods=["POST"])
@staff_only
def generate_questions(draft_id):
    draft = _load_draft(draft_id, editable=True)
    pkg = _pkg(draft)
    outline = _need_outline(pkg, approved=True)
    # O esboço pode trazer competências existentes sem `description` (PUT do cliente).
    used = _hydrate_descriptions(copy.deepcopy(outline), draft.__data__["subject_id"],
                                 draft.__data__.get("course_id"))
    questions = _generate(authoring.generate_questions, draft.plan_json, used,
                          pkg["sections"], draft.source_text, get_lang())
    errors = _question_errors(questions, used)
    if errors:
        raise _ApiError(502, "A IA devolveu questões inválidas", errors)
    draft = _reload_editable(draft)
    pkg = _pkg(draft)
    if _need_outline(pkg, approved=True) != outline:
        raise _ApiError(409, "O esboço mudou durante a geração; gere as questões de novo.")
    pkg["questions"] = questions
    _mark_en_stale(pkg)
    return _save(draft, pkg)


def _question_errors(questions, outline):
    if not isinstance(questions, list):
        return ["questions: precisa ser lista"]
    refs = {c["ref"] for c in outline["competencies"]}
    errors = []
    for i, q in enumerate(questions):
        if not isinstance(q, dict):
            errors.append(f"questions[{i}]: precisa ser objeto")
            continue
        if q.get("accepted", True):
            errors.extend(ova_schema.validate_question(q, f"questions[{i}]"))
        ref = q.get("competency_ref")
        if not isinstance(ref, str) or ref not in refs:
            errors.append(f"questions[{i}].competency_ref: não existe no esboço")
    return errors


@app_authoring.route("/authoring/drafts/<int:draft_id>/questions", methods=["PUT"])
@staff_only
def update_questions(draft_id):
    draft = _load_draft(draft_id, editable=True)
    pkg = _pkg(draft)
    outline = _need_outline(pkg)
    questions = get_payload().get("questions")
    errors = _question_errors(questions, outline)
    if errors:
        raise _ApiError(422, "Questões inválidas", errors)
    pkg["questions"] = questions
    _mark_en_stale(pkg)
    return _save(draft, pkg)


# ------------------------------------------------------------------------ mídias
@app_authoring.route("/authoring/drafts/<int:draft_id>/media/search", methods=["POST"])
@staff_only
def search_media(draft_id):
    draft = _load_draft(draft_id, editable=True)
    pkg = _pkg(draft)
    outline = _need_outline(pkg, approved=True)
    found = _generate(authoring.suggest_media, draft.plan_json, outline, get_lang())
    errors = _media_errors(found, outline, require_url=True)
    if errors:
        raise _ApiError(502, "A IA devolveu mídias inválidas", errors)
    draft = _reload_editable(draft)
    pkg = _pkg(draft)
    if _need_outline(pkg, approved=True) != outline:
        raise _ApiError(409, "O esboço mudou durante a busca; busque de novo.")
    pkg["media"] = _normalize_media(found, accepted=False)
    return _save(draft, pkg)


def _normalize_media(items, accepted=None):
    out = []
    for i, m in enumerate(items):
        item = dict(m)
        item.setdefault("id", f"m{i + 1}")
        if accepted is not None:
            item["accepted"] = accepted
        else:
            item["accepted"] = item.get("accepted") is True
        out.append(item)
    return out


def _has_host(url):
    try:
        return bool(urlparse(url).hostname)
    except ValueError:
        return False


def _media_errors(items, outline, require_url=False):
    if not isinstance(items, list):
        return ["media: precisa ser lista"]
    refs = {c["ref"] for c in outline["competencies"]}
    sids = {s["id"] for s in outline["sections"]}
    errors = []
    for i, m in enumerate(items):
        path = f"media[{i}]"
        if not isinstance(m, dict):
            errors.append(f"{path}: precisa ser objeto")
            continue
        if m.get("kind") not in ova_schema.MEDIA_KINDS:
            errors.append(f"{path}.kind: use {', '.join(ova_schema.MEDIA_KINDS)}")
        if not isinstance(m.get("title"), str) or not m["title"].strip():
            errors.append(f"{path}.title: obrigatório")
        url = m.get("url")
        if (not isinstance(url, str) or not url.startswith(("https://", "http://"))
                or len(url) > MAX_URL_CHARS or not _has_host(url)):
            errors.append(f"{path}.url: link http(s) com host, até {MAX_URL_CHARS} caracteres")
        ref = m.get("competency_ref")
        if ref and (not isinstance(ref, str) or ref not in refs):
            errors.append(f"{path}.competency_ref: não existe no esboço")
        sid = m.get("section_id")
        if sid and (not isinstance(sid, str) or sid not in sids):
            errors.append(f"{path}.section_id: não existe no esboço")
    return errors


@app_authoring.route("/authoring/drafts/<int:draft_id>/media", methods=["PUT"])
@staff_only
def update_media(draft_id):
    draft = _load_draft(draft_id, editable=True)
    pkg = _pkg(draft)
    outline = _need_outline(pkg)
    media = get_payload().get("media")
    errors = _media_errors(media, outline)
    if errors:
        raise _ApiError(422, "Mídias inválidas", errors)
    pkg["media"] = _normalize_media(media)
    return _save(draft, pkg)


# --------------------------------------------------------------------- tradução
@app_authoring.route("/authoring/drafts/<int:draft_id>/translate", methods=["POST"])
@staff_only
def translate(draft_id):
    draft = _load_draft(draft_id, editable=True)
    pkg = _pkg(draft)
    _need_outline(pkg)
    errors = ova_schema.validate_package(pkg)
    if errors:
        raise _ApiError(422, "Pacote inválido", errors)
    en = _generate(authoring.translate_package, pkg)
    if not isinstance(en, dict):
        raise _ApiError(502, "A IA devolveu uma tradução inválida")
    en.setdefault("status", "pronto")
    # Mescla só `en` sobre o rascunho ATUAL; se o resto mudou durante a tradução,
    # ela já nasce "desatualizado".
    sent = {k: v for k, v in pkg.items() if k != "en"}
    draft = _reload_editable(draft)
    pkg = _pkg(draft)
    if {k: v for k, v in pkg.items() if k != "en"} != sent:
        en["status"] = "desatualizado"
    pkg["en"] = en
    return _save(draft, pkg)


# --------------------------------------------------------------------- publicar
@app_authoring.route("/authoring/drafts/<int:draft_id>/publish", methods=["POST"])
@staff_only
def publish(draft_id):
    draft = _load_draft(draft_id)
    body = request.get_json(silent=True)
    if isinstance(body, list):
        body = body[0] if body else {}
    body = body if isinstance(body, dict) else {}
    if draft.status == "publicado" and draft.published_ova_id:
        return jsonify({"ova_id": draft.published_ova_id, "draft": draft_to_dict(draft)})

    pkg = _pkg(draft)
    if "quiz_gate_perc" in body:
        gate = body["quiz_gate_perc"]
        if gate is not None and (isinstance(gate, bool) or not isinstance(gate, int)
                                 or not 0 <= gate <= 100):
            raise _ApiError(422, "Dados inválidos", ["quiz_gate_perc: inteiro de 0 a 100"])
        pkg["quiz_gate_perc"] = gate
        # Só em memória: publish_draft usa este pacote DENTRO da transação que
        # reserva o rascunho. Gravar aqui (save completo) desfaria uma publicação
        # concorrente e duplicaria o OVA (revisão Opus).
        draft.package_json = pkg
    try:
        ova_id = publish_draft(draft, g.student)
    except ValueError as err:
        details = err.args[0] if err.args and isinstance(err.args[0], list) else [str(err)]
        raise _ApiError(422, "O rascunho ainda não pode ser publicado", details)
    except PeeweeException:
        raise
    fresh = OvaDraft.get_by_id(draft_id)
    return jsonify({"ova_id": ova_id, "draft": draft_to_dict(fresh)})
