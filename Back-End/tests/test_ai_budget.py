"""Teto TOTAL do gasto com IA (services/ai_budget.py): registro do custo e bloqueio."""
from types import SimpleNamespace as NS

import pytest

from edubot.agent import authoring, llm
from edubot.data.models.ai_usage import AiUsage
from edubot.services import ai_budget

SONNET = "us.anthropic.claude-sonnet-4-6"


class _Client:
    """Cliente do SDK falso: conta as chamadas e devolve 1M de tokens de entrada e 1M de saída."""
    def __init__(self, error=None):
        self.calls, self.error = 0, error
        self.messages = NS(create=self._create)

    def with_options(self, **_):
        return self

    def _create(self, **kwargs):
        self.calls += 1
        if self.error:
            raise self.error
        return NS(model=SONNET, stop_reason="end_turn", content=[NS(type="text", text="ok")],
                  usage=NS(input_tokens=1_000_000, output_tokens=1_000_000))


@pytest.fixture
def client(monkeypatch, seeded_db):
    fake = _Client()
    monkeypatch.setattr(llm, "PROVIDER", "bedrock")
    monkeypatch.setattr(llm, "_client", fake)
    monkeypatch.setattr(ai_budget, "_unsaved", [])
    monkeypatch.delenv("EDUBOT_AI_TOTAL_BUDGET_USD", raising=False)
    monkeypatch.delenv("EDUBOT_AI_SPENT_BEFORE_USD", raising=False)
    llm.reset_breaker()
    llm.reset_breaker("authoring")
    yield fake
    llm.reset_breaker()
    llm.reset_breaker("authoring")


def _call():
    return llm.messages_create("s", [{"role": "user", "content": "oi"}])


def test_sem_teto_grava_o_gasto_e_nao_bloqueia(client):
    for _ in range(3):
        _call()
    # Preço regional do Bedrock, como na fatura: (3 + 15) * 1,10 = 19,80 por chamada.
    assert ai_budget.spent_usd() == pytest.approx(3 * 19.80)
    assert AiUsage.select().count() == 3
    assert llm.is_real() is True


def test_bloqueia_ao_chegar_no_teto_sem_tocar_na_rede(client, monkeypatch):
    monkeypatch.setenv("EDUBOT_AI_TOTAL_BUDGET_USD", "30")
    _call()
    assert llm.is_real() is True          # 19,80 < 30
    _call()                               # 39,60: passou do teto
    assert llm.is_real() is False and llm.is_real("authoring") is False
    with pytest.raises(ai_budget.AiPaused):
        _call()
    assert client.calls == 2
    assert llm.circuit_open() is False    # a trava não é falha da LLM
    monkeypatch.setenv("EDUBOT_AI_TOTAL_BUDGET_USD", "60")
    _call()                               # aumentar o teto religa
    assert client.calls == 3


def test_gasto_anterior_entra_na_soma(client, monkeypatch):
    monkeypatch.setenv("EDUBOT_AI_TOTAL_BUDGET_USD", "92")
    monkeypatch.setenv("EDUBOT_AI_SPENT_BEFORE_USD", "91.99")
    assert ai_budget.paused() is False
    monkeypatch.setenv("EDUBOT_AI_SPENT_BEFORE_USD", "92")
    assert ai_budget.paused() is True


@pytest.mark.parametrize("valor", ["abc", "-1", "nan", "inf"])
def test_valor_invalido_bloqueia(client, monkeypatch, valor):
    monkeypatch.setenv("EDUBOT_AI_TOTAL_BUDGET_USD", valor)
    assert ai_budget.paused() is True


@pytest.mark.parametrize("valor", ["", "0", " "])
def test_vazio_ou_zero_desliga(client, monkeypatch, valor):
    monkeypatch.setenv("EDUBOT_AI_TOTAL_BUDGET_USD", valor)
    assert ai_budget.paused() is False


def test_sem_a_tabela_bloqueia_com_teto_e_segue_sem_teto(client, monkeypatch):
    AiUsage.drop_table()
    _call()                               # sem teto: a resposta não se perde
    assert sum(ai_budget._unsaved) == pytest.approx(19.80)
    monkeypatch.setenv("EDUBOT_AI_TOTAL_BUDGET_USD", "1000")
    assert ai_budget.paused() is True
    AiUsage.create_table()
    assert ai_budget.spent_usd() == pytest.approx(19.80)  # o que não gravou conta na memória


def test_cache_e_modelo_global(client):
    usage = {"input_tokens": 0, "output_tokens": 0,
             "cache_creation_input_tokens": 1_000_000, "cache_read_input_tokens": 1_000_000}
    ai_budget.record("bedrock", "global.anthropic.claude-sonnet-4-6", usage)
    assert ai_budget.spent_usd() == pytest.approx(3 * 1.35)


def test_autoria_pausada_vira_503(client, monkeypatch, seeded_db):
    monkeypatch.setenv("EDUBOT_AI_TOTAL_BUDGET_USD", "1")
    monkeypatch.setenv("EDUBOT_AI_SPENT_BEFORE_USD", "1")
    with pytest.raises(authoring.AuthoringPaused):
        authoring._is_mock()
    with pytest.raises(authoring.AuthoringPaused):
        authoring._call_tool("e", "s", "sys", "u", {"name": "t"}, None)
    from edubot.api.routes import authoringRoute
    monkeypatch.setattr(authoringRoute, "_check_rate_limit", lambda: None)
    with pytest.raises(authoringRoute._ApiError) as exc:
        authoringRoute._generate(authoring._is_mock)
    assert exc.value.status == 503
    assert client.calls == 0


def test_teto_atingido_no_meio_da_chamada_tambem_pausa(client, monkeypatch):
    respostas = iter([False, True, True])  # livre na 1a checagem; atingido logo depois
    monkeypatch.setattr(ai_budget, "paused", lambda: next(respostas))
    with pytest.raises(authoring.AuthoringPaused):
        authoring._call_tool("e", "s", "sys", "u", {"name": "t"}, None)
    assert client.calls == 0


def test_timeout_conta_por_cima_e_outros_erros_nao(client):
    class APITimeoutError(Exception):
        pass
    client.error = ValueError("recusado")
    with pytest.raises(ValueError):
        _call()
    assert AiUsage.select().count() == 0
    client.error = APITimeoutError()
    with pytest.raises(APITimeoutError):
        llm.messages_create("s" * 3000, [{"role": "user", "content": "oi"}], max_tokens=4000)
    row = AiUsage.get()
    assert row.input_tokens >= 1000 and row.output_tokens == 4000 and row.cost_usd > 0.06


def test_mock_nao_consulta_o_teto(monkeypatch, seeded_db):
    monkeypatch.setattr(llm, "PROVIDER", "mock")
    monkeypatch.setattr(ai_budget, "paused", lambda: pytest.fail("não deveria consultar"))
    assert llm.is_real() is False
