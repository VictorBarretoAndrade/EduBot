"""Contrato do OVA gerado por IA (PLANO_GERACAO_OVAS.md §3.1, §3.8, §4).

Validador ÚNICO, usado pelo gerador (agent/authoring.py) a cada etapa e pela
publicação (services/ova_content.py) antes de gravar. Não chama LLM nem banco:
recebe dicts e devolve a lista de erros (vazia = válido).

O formato do conteúdo espelha o tipo `OvaContent` do front
(Front-End/react-logic-demo/src/services/ovaContent.ts), com blocos novos
opcionais (list, callout, code, formula) que o leitor antigo ignora.
"""
import re
import unicodedata

SECTION_ID_RE = re.compile(r"^[a-z0-9-]{1,80}$")
LETTERS = ("a", "b", "c", "d")
LETTER_PREFIX_RE = re.compile(r"^\s*[a-dA-D]\s*[).:\-]\s+")

MAX_SECTIONS = 30
MAX_BLOCKS_PER_SECTION = 40
CALLOUT_VARIANTS = ("atencao", "exemplo", "dica", "nota")
MEDIA_KINDS = ("video", "link", "leitura", "podcast")

# Cobertura por competência para publicar (coverage.py: MIN_QUESTIONS = 3) e
# distribuição que não trava o pool adaptativo nem o modo desafio (quiz.py).
MIN_QUESTIONS_PER_COMPETENCY = 3
MIN_EASY_OR_MEDIUM = 2   # difficulty in (1, 2)
MIN_HARD = 1             # difficulty == 3

_TEXT_LIMITS = {
    "paragraph": 4000,
    "list_item": 500,
    "callout": 2000,
    "code": 4000,
    "formula": 1000,
    "heading": 200,
    "title": 255,
    "intro": 2000,
    "statement": 2000,
    "alternative": 500,
}


def slugify(text, fallback="secao"):
    """Id de seção estável: minúsculas, sem acento, [a-z0-9-], até 80 chars."""
    value = unicodedata.normalize("NFKD", str(text or "")).encode("ascii", "ignore").decode()
    value = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")[:80].strip("-")
    return value or fallback


def unique_slug(text, taken):
    """slugify + sufixo -2, -3... para não colidir com `taken` (set, é atualizado)."""
    base = slugify(text)
    candidate, n = base, 2
    while candidate in taken:
        suffix = f"-{n}"
        candidate = base[: 80 - len(suffix)] + suffix
        n += 1
    taken.add(candidate)
    return candidate


def strip_letter_prefix(text):
    """Remove prefixos "a) ", "B. ", "c: " que a LLM às vezes põe nas alternativas."""
    return LETTER_PREFIX_RE.sub("", str(text or "")).strip()


def _str(value, limit, path, errors, required=True):
    if value is None or (isinstance(value, str) and not value.strip()):
        if required:
            errors.append(f"{path}: obrigatório")
        return
    if not isinstance(value, str):
        errors.append(f"{path}: precisa ser texto")
    elif len(value) > limit:
        errors.append(f"{path}: passa de {limit} caracteres")


def validate_block(block, path="bloco"):
    errors = []
    if not isinstance(block, dict):
        return [f"{path}: precisa ser objeto"]
    kind = block.get("kind")
    if kind == "paragraph":
        _str(block.get("text"), _TEXT_LIMITS["paragraph"], f"{path}.text", errors)
    elif kind == "list":
        items = block.get("items")
        if not isinstance(items, list) or not 1 <= len(items) <= 20:
            errors.append(f"{path}.items: lista com 1 a 20 itens")
        else:
            for i, item in enumerate(items):
                _str(item, _TEXT_LIMITS["list_item"], f"{path}.items[{i}]", errors)
    elif kind == "callout":
        if block.get("variant") not in CALLOUT_VARIANTS:
            errors.append(f"{path}.variant: use um de {', '.join(CALLOUT_VARIANTS)}")
        _str(block.get("title"), _TEXT_LIMITS["heading"], f"{path}.title", errors, required=False)
        _str(block.get("text"), _TEXT_LIMITS["callout"], f"{path}.text", errors)
    elif kind == "code":
        _str(block.get("text"), _TEXT_LIMITS["code"], f"{path}.text", errors)
        _str(block.get("language"), 30, f"{path}.language", errors, required=False)
    elif kind == "formula":
        _str(block.get("latex"), _TEXT_LIMITS["formula"], f"{path}.latex", errors)
    elif kind == "image":
        src = block.get("src")
        if not isinstance(src, str) or not (src.startswith("https://") or src.startswith("/imagens/")):
            errors.append(f"{path}.src: precisa começar com https:// ou /imagens/")
        _str(block.get("alt"), 300, f"{path}.alt", errors)  # WCAG 1.1.1
    elif kind == "carousel":
        items = block.get("items")
        if not isinstance(items, list) or not items:
            errors.append(f"{path}.items: lista não vazia")
        else:
            for i, item in enumerate(items):
                _str((item or {}).get("text"), _TEXT_LIMITS["paragraph"], f"{path}.items[{i}].text", errors)
    elif kind == "accordion":
        items = block.get("items")
        if not isinstance(items, list) or not items:
            errors.append(f"{path}.items: lista não vazia")
        else:
            for i, item in enumerate(items):
                _str((item or {}).get("title"), _TEXT_LIMITS["heading"], f"{path}.items[{i}].title", errors)
                _str((item or {}).get("body"), _TEXT_LIMITS["paragraph"], f"{path}.items[{i}].body", errors)
    else:
        errors.append(f"{path}.kind: desconhecido ({kind!r})")
    return errors


def validate_blocks(blocks, path="blocks"):
    if not isinstance(blocks, list) or not 1 <= len(blocks) <= MAX_BLOCKS_PER_SECTION:
        return [f"{path}: lista com 1 a {MAX_BLOCKS_PER_SECTION} blocos"]
    errors = []
    for i, block in enumerate(blocks):
        errors.extend(validate_block(block, f"{path}[{i}]"))
    return errors


def validate_content(content):
    """Valida um OvaContent pronto para gravar em ova_content.content_json."""
    if not isinstance(content, dict):
        return ["conteúdo: precisa ser objeto"]
    errors = []
    _str(content.get("title"), _TEXT_LIMITS["title"], "title", errors)
    _str(content.get("intro"), _TEXT_LIMITS["intro"], "intro", errors, required=False)
    sections = content.get("sections")
    if not isinstance(sections, list) or not 1 <= len(sections) <= MAX_SECTIONS:
        return errors + [f"sections: lista com 1 a {MAX_SECTIONS} seções"]
    seen = set()
    for i, section in enumerate(sections):
        path = f"sections[{i}]"
        if not isinstance(section, dict):
            errors.append(f"{path}: precisa ser objeto")
            continue
        sid = section.get("id")
        if not isinstance(sid, str) or not SECTION_ID_RE.match(sid):
            errors.append(f"{path}.id: use só [a-z0-9-], até 80 chars")
        elif sid in seen:
            errors.append(f"{path}.id: repetido ({sid})")
        else:
            seen.add(sid)
        _str(section.get("heading"), _TEXT_LIMITS["heading"], f"{path}.heading", errors)
        errors.extend(validate_blocks(section.get("blocks"), f"{path}.blocks"))
    return errors


def alternatives_list(alternatives):
    """Aceita {"alternatives": [...]} (formato do banco) ou lista; devolve a lista."""
    if isinstance(alternatives, dict):
        alternatives = alternatives.get("alternatives")
    return alternatives if isinstance(alternatives, list) else None


def validate_question(question, path="questão"):
    """Questão no formato do rascunho/banco: alternatives = {"alternatives": [4]}."""
    if not isinstance(question, dict):
        return [f"{path}: precisa ser objeto"]
    errors = []
    _str(question.get("statement"), _TEXT_LIMITS["statement"], f"{path}.statement", errors)
    alts = alternatives_list(question.get("alternatives"))
    if not isinstance(question.get("alternatives"), dict):
        errors.append(f'{path}.alternatives: use {{"alternatives": [...]}}')
    if alts is None or len(alts) != 4:
        errors.append(f"{path}.alternatives: exatamente 4 alternativas")
    else:
        for i, alt in enumerate(alts):
            _str(alt, _TEXT_LIMITS["alternative"], f"{path}.alternatives[{i}]", errors)
        normalized = [str(a).strip().lower() for a in alts]
        if len(set(normalized)) != 4:
            errors.append(f"{path}.alternatives: alternativas repetidas")
        banned = ("todas as anteriores", "nenhuma das anteriores",
                  "all of the above", "none of the above")
        if any(b in a for a in normalized for b in banned):
            errors.append(f'{path}.alternatives: sem "todas/nenhuma das anteriores"')
    if question.get("answer") not in LETTERS:
        errors.append(f"{path}.answer: uma letra de a a d")
    if question.get("difficulty") not in (1, 2, 3):
        errors.append(f"{path}.difficulty: 1, 2 ou 3")
    if not question.get("competency_ref"):
        errors.append(f"{path}.competency_ref: obrigatório")
    return errors


def coverage_errors(questions, competency_refs):
    """Regras de publicação por competência, só sobre as questões aceitas."""
    errors = []
    accepted = [q for q in questions or [] if q.get("accepted", True)]
    for ref in competency_refs:
        mine = [q for q in accepted if q.get("competency_ref") == ref]
        easy = sum(1 for q in mine if q.get("difficulty") in (1, 2))
        hard = sum(1 for q in mine if q.get("difficulty") == 3)
        if len(mine) < MIN_QUESTIONS_PER_COMPETENCY:
            errors.append(f"competência {ref}: precisa de {MIN_QUESTIONS_PER_COMPETENCY} questões aceitas (tem {len(mine)})")
        if easy < MIN_EASY_OR_MEDIUM:
            errors.append(f"competência {ref}: precisa de {MIN_EASY_OR_MEDIUM} questões fáceis/médias (tem {easy})")
        if hard < MIN_HARD:
            errors.append(f"competência {ref}: precisa de {MIN_HARD} questão difícil (tem {hard})")
    return errors


def validate_outline(outline):
    if not isinstance(outline, dict):
        return ["outline: precisa ser objeto"]
    errors = []
    _str(outline.get("title"), _TEXT_LIMITS["title"], "outline.title", errors)
    comps = outline.get("competencies")
    refs = set()
    if not isinstance(comps, list) or not comps:
        errors.append("outline.competencies: ao menos uma competência")
    else:
        for i, comp in enumerate(comps):
            ref = (comp or {}).get("ref")
            if not ref or ref in refs:
                errors.append(f"outline.competencies[{i}].ref: obrigatório e único")
            refs.add(ref)
            if not comp.get("existing_id") and not (comp.get("new") or "").strip():
                errors.append(f"outline.competencies[{i}]: informe existing_id ou new")
    sections = outline.get("sections")
    if not isinstance(sections, list) or not 1 <= len(sections) <= MAX_SECTIONS:
        errors.append(f"outline.sections: lista com 1 a {MAX_SECTIONS} seções")
    else:
        seen = set()
        for i, sec in enumerate(sections):
            sid = (sec or {}).get("id")
            if not isinstance(sid, str) or not SECTION_ID_RE.match(sid) or sid in seen:
                errors.append(f"outline.sections[{i}].id: inválido ou repetido")
            seen.add(sid)
            _str(sec.get("heading"), _TEXT_LIMITS["heading"], f"outline.sections[{i}].heading", errors)
            if sec.get("competency_ref") and sec.get("competency_ref") not in refs:
                errors.append(f"outline.sections[{i}].competency_ref: não existe no esboço")
    return errors


def validate_package(package, for_publish=False):
    """Valida o package_json do rascunho. Com for_publish=True, exige tudo pronto."""
    if not isinstance(package, dict):
        return ["package: precisa ser objeto"]
    errors = validate_outline(package.get("outline"))
    if errors:
        return errors
    outline = package["outline"]
    sections = package.get("sections") or {}
    for sec in outline["sections"]:
        body = sections.get(sec["id"])
        if body is None:
            if for_publish:
                errors.append(f"seção {sec['id']}: ainda não gerada")
            continue
        errors.extend(validate_blocks(body.get("blocks"), f"seção {sec['id']}"))
    questions = package.get("questions") or []
    for i, q in enumerate(questions):
        if q.get("accepted", True):
            errors.extend(validate_question(q, f"questions[{i}]"))
    if for_publish:
        refs = [c["ref"] for c in outline["competencies"]]
        errors.extend(coverage_errors(questions, refs))
        for i, m in enumerate(package.get("media") or []):
            if m.get("accepted") and not str(m.get("url") or "").startswith(("https://", "http://")):
                errors.append(f"media[{i}].url: link http(s) obrigatório para mídia aceita")
    gate = package.get("quiz_gate_perc")
    if gate is not None and (not isinstance(gate, int) or not 0 <= gate <= 100):
        errors.append("quiz_gate_perc: inteiro de 0 a 100 (ou nulo = 70)")
    return errors


def package_to_content(package, lang="pt"):
    """Monta o OvaContent (o que o leitor renderiza) a partir do rascunho.

    lang="en" usa package["en"] e cai no PT campo a campo quando faltar."""
    outline = package["outline"]
    en = package.get("en") or {} if lang == "en" else {}
    en_sections = en.get("sections") or {}
    sections = []
    for sec in outline["sections"]:
        body = (package.get("sections") or {}).get(sec["id"]) or {}
        tr = en_sections.get(sec["id"]) or {}
        sections.append({
            "id": sec["id"],
            "heading": tr.get("heading") or sec["heading"],
            "blocks": tr.get("blocks") or body.get("blocks") or [],
            "hasQuiz": False,
        })
    return {
        "title": en.get("title") or outline["title"],
        "heroLabel": None,
        "intro": en.get("intro") or outline.get("intro"),
        "sections": sections,
    }
