"""Teto TOTAL do gasto com IA: ao chegar nele, a IA para e só volta se alguém aumentar o teto.

Existe para a conta da AWS não consumir crédito além do combinado. É diferente dos tetos
diários (services/decisions.py), que zeram à meia-noite.

- EDUBOT_AI_TOTAL_BUDGET_USD: teto em dólares. Vazio ou 0 = desligado.
- EDUBOT_AI_SPENT_BEFORE_USD: gasto de antes deste registro existir (entra na soma).

Toda chamada real passa por `llm.messages_create`, que chama `ensure_available()` antes e
`record()` depois. Na dúvida (valor inválido, banco fora), a IA fica BLOQUEADA: é uma trava
de dinheiro.
"""
import contextlib
import datetime
import logging
import os

from peewee import fn

from edubot.data.models.ai_usage import AiUsage
from edubot.services.decisions import estimate_cost

logger = logging.getLogger("edubot.ai_budget")

# O Bedrock cobra 10% a mais nos endpoints regionais (medido na fatura: Sonnet 4.6 a
# US$ 3,30/16,50 por milhão de tokens). Só os ids "global." saem pelo preço de tabela.
BEDROCK_REGIONAL = 1.10

# Custo de chamadas que o banco não conseguiu gravar (conta até o processo reiniciar).
_unsaved = []


class AiPaused(RuntimeError):
    """Teto total atingido: nenhuma chamada paga sai até o teto aumentar."""


@contextlib.contextmanager
def conexao_propria():
    """Banco para quem roda fora do ciclo da requisição (gerador de um fluxo SSE, depois do
    teardown): abre a conexão se estiver fechada e fecha só a que abriu. No SQLite não faz
    nada (fechar apagaria o banco em memória dos testes). Banco fora do ar não levanta erro
    aqui: quem usa trata o seu (`record` guarda em `_unsaved`, `paused` bloqueia)."""
    from edubot.data.models import base
    opened = False
    if base.DB_BACKEND != "sqlite":
        try:
            opened = base.db.connect(reuse_if_open=True)
        except Exception:  # noqa: BLE001
            logger.exception("Sem conexão com o banco fora da requisição.")
    try:
        yield
    finally:
        if opened and not base.db.is_closed():
            base.db.close()


def _env_usd(name):
    raw = (os.environ.get(name) or "").strip()
    value = float(raw) if raw else 0.0
    if not 0 <= value < float("inf"):
        raise ValueError(f"{name} fora do intervalo: {raw}")
    return value


def spent_usd():
    """Tudo o que a IA já gastou (USD), incluindo o que é anterior ao registro."""
    saved = AiUsage.select(fn.SUM(AiUsage.cost_usd)).scalar() or 0.0
    return _env_usd("EDUBOT_AI_SPENT_BEFORE_USD") + float(saved) + sum(_unsaved)


def paused():
    """True se o teto total foi atingido (ou se não dá para saber)."""
    try:
        limit = _env_usd("EDUBOT_AI_TOTAL_BUDGET_USD")
        return limit > 0 and spent_usd() >= limit
    except Exception:  # noqa: BLE001 — trava de dinheiro: sem certeza, bloqueia
        logger.exception("Não foi possível conferir o teto total da IA; IA bloqueada.")
        return True


def ensure_available():
    if paused():
        raise AiPaused("Teto total de gasto com IA atingido.")


def _get(usage, key):
    value = usage.get(key) if isinstance(usage, dict) else getattr(usage, key, 0)
    return value if isinstance(value, (int, float)) else 0


def record(provider, model, usage):
    """Grava o custo de uma chamada paga. Nunca derruba a resposta já recebida."""
    tokens_in = _get(usage, "input_tokens")
    tokens_out = _get(usage, "output_tokens")
    # Cache de prompt não vem em input_tokens: escrita custa 1,25x e leitura 0,1x.
    billable_in = (tokens_in + 1.25 * _get(usage, "cache_creation_input_tokens")
                   + 0.1 * _get(usage, "cache_read_input_tokens"))
    cost = estimate_cost(model, billable_in, tokens_out)
    if provider == "bedrock" and not (model or "").startswith("global."):
        cost *= BEDROCK_REGIONAL
    try:
        AiUsage.create(created_at=datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None),
                       model_id=(model or "")[:120] or None, input_tokens=int(tokens_in),
                       output_tokens=int(tokens_out), cost_usd=cost)
    except Exception:  # noqa: BLE001
        _unsaved.append(cost)
        logger.exception("Gasto de IA não gravado (US$ %.4f); somado só na memória.", cost)
