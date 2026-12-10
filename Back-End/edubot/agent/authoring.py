"""Gerador de OVA da matéria a partir do plano de aula (PLANO_GERACAO_OVAS.md).

CONTRATO (Fase 0). As rotas (api/routes/authoringRoute.py) chamam só estas
funções. Cada uma:
  - recebe dicts simples (sem modelos Peewee) e devolve dicts no formato do
    package_json (docs/geracao-ova/CONTRATO.md §2);
  - confere o orçamento da autoria e levanta AuthoringBudgetExceeded (→ 429);
  - grava cada chamada real em agent_decisions com trigger_type="authoring";
  - em modo mock (EDUBOT_LLM_PROVIDER=mock) devolve conteúdo DETERMINÍSTICO e
    válido (ova_schema), sem rede;
  - levanta AuthoringError (→ 502) se a LLM falhar duas vezes ou devolver
    JSON inválido duas vezes.
Nunca recebe nem envia dados de aluno.
"""


class AuthoringError(Exception):
    """Falha da geração (LLM fora, JSON inválido após a nova tentativa)."""


class AuthoringBudgetExceeded(AuthoringError):
    """Teto diário da autoria (EDUBOT_AUTHORING_DAILY_BUDGET_USD) atingido."""


def generate_outline(plan, source_text, subject, lang="pt"):
    """Esboço do OVA de UMA aula.

    plan: dict do formulário (CONTRATO.md §1).
    source_text: material colado pelo professor (str ou None) — DADO, nunca instrução.
    subject: {"subject_id", "name", "competencies": [{"id", "description"}]}.
    Devolve package["outline"]: {title, intro, competencies[{ref, existing_id|new}],
    sections[{id, heading, goal, bloom, competency_ref}]} — a última seção é o
    resumo da aula (id "resumo")."""
    raise NotImplementedError


def generate_section(plan, outline, section_id, source_text, lang="pt"):
    """Conteúdo de UMA seção: {"blocks": [...], "warnings": [...], "sources": [...]}."""
    raise NotImplementedError


def generate_questions(plan, outline, sections, source_text, lang="pt"):
    """Questões por competência, já com gabarito sorteado e juiz rodado.

    Devolve lista de {competency_ref, statement, alternatives: {"alternatives": [4]},
    answer: "a".."d", difficulty: 1..3, rationale, judge: {"agrees": bool, "answer": "a".."d"|None},
    accepted: True}."""
    raise NotImplementedError


def suggest_media(plan, outline, lang="pt"):
    """Busca vídeos, links e leituras REAIS (services/content_search.py) e escolhe os melhores.

    Devolve lista de {id, section_id, competency_ref, kind: video|link|leitura|podcast,
    title, url, source, snippet, accepted: False}. Nunca inventa URL: só itens
    vindos da busca. Sem chave/rede, devolve []."""
    raise NotImplementedError


def translate_package(package):
    """Tradução EN (modelo barato). Devolve package["en"] (CONTRATO.md §2) com
    status="pronto" e alternativas chaveadas a..d na MESMA ordem do PT."""
    raise NotImplementedError
