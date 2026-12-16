"""llm.py: tool_choice, stop_reason do Azure, breaker por nome; decisions: orçamento separado."""
import io
import json
import urllib.request

import pytest

from edubot.agent import llm
from edubot.services import decisions

TOOL = {"name": "registrar", "description": "d", "input_schema": {"type": "object", "properties": {}}}


class _Resp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def _azure(monkeypatch, message, finish_reason, captured):
    monkeypatch.setattr(llm, "PROVIDER", "azure")
    monkeypatch.setattr(llm, "AZURE_OPENAI_ENDPOINT", "https://x.test/openai/v1")

    def fake(req, timeout=None):
        captured["payload"] = json.loads(req.data.decode())
        captured["timeout"] = timeout
        return _Resp(json.dumps({"choices": [{"message": message, "finish_reason": finish_reason}],
                                 "usage": {"prompt_tokens": 3, "completion_tokens": 4}, "model": "m"}).encode())
    monkeypatch.setattr(urllib.request, "urlopen", fake)


def setup_function(_):
    llm.reset_breaker()
    llm.reset_breaker("authoring")


def teardown_function(_):
    llm.reset_breaker()
    llm.reset_breaker("authoring")


def test_tool_choice_traduzido_para_azure(monkeypatch):
    cap = {}
    _azure(monkeypatch, {"tool_calls": [{"id": "1", "function": {"name": "registrar", "arguments": '{"a": 1}'}}]},
           "stop", cap)
    resp = llm.messages_create("s", [{"role": "user", "content": "oi"}], tools=[TOOL],
                               tool_choice={"type": "tool", "name": "registrar"}, timeout=90)
    assert cap["payload"]["tool_choice"] == {"type": "function", "function": {"name": "registrar"}}
    assert cap["timeout"] == 90
    assert resp.stop_reason == "tool_use"  # Azure devolve "stop" com tool_choice forçado
    assert resp.content[0]["input"] == {"a": 1}


def test_azure_sem_tool_choice_nao_manda_o_campo_e_timeout_padrao(monkeypatch):
    cap = {}
    _azure(monkeypatch, {"content": "oi"}, "stop", cap)
    resp = llm.messages_create("s", [{"role": "user", "content": "oi"}], tools=[TOOL])
    assert "tool_choice" not in cap["payload"] and cap["timeout"] == 45
    assert resp.stop_reason == "end_turn"


def test_azure_length_vira_max_tokens(monkeypatch):
    _azure(monkeypatch, {"content": "cortado"}, "length", {})
    assert llm.messages_create("s", [{"role": "user", "content": "x"}]).stop_reason == "max_tokens"


def test_azure_json_invalido_com_tool_choice_vira_dict_marcado(monkeypatch):
    _azure(monkeypatch, {"tool_calls": [{"id": "1", "function": {"name": "registrar", "arguments": '{"a": '}}]},
           "length", {})
    resp = llm.messages_create("s", [{"role": "user", "content": "x"}], tools=[TOOL],
                               tool_choice={"type": "tool", "name": "registrar"})
    block = resp.content[0]
    assert block["input"] == {} and block["invalid_json"] is True
    assert resp.stop_reason == "max_tokens"


def test_tool_choice_e_timeout_no_sdk_anthropic(monkeypatch):
    seen = {}

    class _Msgs:
        def create(self, **kw):
            seen.update(kw)
            return llm.LLMResponse([], "m", "id", "end_turn")

    class _Client:
        messages = _Msgs()
    monkeypatch.setattr(llm, "PROVIDER", "anthropic")
    monkeypatch.setattr(llm, "get_client", lambda: _Client())
    llm.messages_create("s", [], tools=[TOOL], tool_choice={"type": "tool", "name": "registrar"}, timeout=90)
    assert seen["tool_choice"] == {"type": "tool", "name": "registrar"} and seen["timeout"] == 90
    seen.clear()
    llm.messages_create("s", [], tools=[TOOL])  # chamadores antigos: nada novo no kwargs
    assert "tool_choice" not in seen and "timeout" not in seen


def test_breaker_authoring_nao_abre_o_dos_alunos(monkeypatch):
    monkeypatch.setattr(llm, "PROVIDER", "anthropic")

    class _Boom:
        class messages:
            @staticmethod
            def create(**kw):
                raise TimeoutError("lento")
    monkeypatch.setattr(llm, "get_client", lambda: _Boom())
    for _ in range(llm.BREAKER_THRESHOLD):
        with pytest.raises(TimeoutError):
            llm.messages_create("s", [], breaker="authoring")
    assert llm.is_real(breaker="authoring") is False
    assert llm.circuit_open("authoring") is True
    assert llm.is_real() is True and llm.circuit_open() is False
    llm.reset_breaker("authoring")
    assert llm.is_real(breaker="authoring") is True


def test_budget_dos_alunos_ignora_authoring(seeded_db):
    # 1M tokens de saída em sonnet = US$ 15
    decisions.record_decision(None, "authoring", model_id="claude-sonnet-4-6", mock=False, output_tokens=1_000_000)
    assert decisions.spent_today_usd() == 15.0
    assert decisions.spent_today_usd(trigger_type="authoring") == 15.0
    assert decisions.spent_today_usd(exclude_trigger_type="authoring") == 0.0
    assert decisions.budget_exceeded() is False
    assert decisions.authoring_budget_exceeded() is False  # teto padrão 20
    assert decisions.authoring_budget_exceeded(10.0) is True
    decisions.record_decision(None, "tutor", model_id="claude-sonnet-4-6", mock=False, output_tokens=100_000)
    assert decisions.budget_exceeded(1.0) is True


def test_teto_da_autoria_por_variavel(seeded_db, monkeypatch):
    monkeypatch.setenv("EDUBOT_AUTHORING_DAILY_BUDGET_USD", "1.0")
    decisions.record_decision(None, "authoring", model_id="claude-sonnet-4-6", mock=False, output_tokens=100_000)
    assert decisions.authoring_budget_exceeded() is True


class _Rejected(Exception):
    status_code = 400


class _FakeClient:
    """Cliente Anthropic falso que recusa tool_choice forçado, como Opus/Sonnet 5.5."""

    def __init__(self):
        self.calls = []
        self.messages = self

    def create(self, **kwargs):
        self.calls.append(kwargs)
        if (kwargs.get("tool_choice") or {}).get("type") == "tool":
            raise _Rejected("tool_choice: type \"tool\" and \"any\" are not supported for this model.")
        return type("R", (), {"content": [], "stop_reason": "tool_use", "model": kwargs["model"]})()


def test_bedrock_recusa_tool_choice_forcado_repete_com_auto(monkeypatch):
    fake = _FakeClient()
    monkeypatch.setattr(llm, "PROVIDER", "bedrock")
    monkeypatch.setattr(llm, "_client", fake)
    monkeypatch.setattr(llm, "_NO_FORCED_TOOL_CHOICE", set())
    kw = dict(tools=[TOOL], tool_choice={"type": "tool", "name": "registrar"},
              model="us.anthropic.modelo-novo", breaker="authoring")

    llm.messages_create("Sistema.", [{"role": "user", "content": "oi"}], **kw)
    assert [c["tool_choice"]["type"] for c in fake.calls] == ["tool", "auto"]
    assert "`registrar`" in fake.calls[1]["system"] and fake.calls[1]["system"].startswith("Sistema.")
    assert not llm.circuit_open("authoring")

    # Segunda chamada ao mesmo modelo já vai direto com "auto".
    llm.messages_create("Sistema.", [{"role": "user", "content": "oi"}], **kw)
    assert [c["tool_choice"]["type"] for c in fake.calls] == ["tool", "auto", "auto"]


def test_bedrock_outro_erro_400_nao_e_mascarado(monkeypatch):
    class _Client(_FakeClient):
        def create(self, **kwargs):
            self.calls.append(kwargs)
            raise _Rejected("max_tokens: too large")

    fake = _Client()
    monkeypatch.setattr(llm, "PROVIDER", "bedrock")
    monkeypatch.setattr(llm, "_client", fake)
    monkeypatch.setattr(llm, "_NO_FORCED_TOOL_CHOICE", set())
    with pytest.raises(_Rejected):
        llm.messages_create("s", [{"role": "user", "content": "oi"}], tools=[TOOL],
                            tool_choice={"type": "tool", "name": "registrar"}, breaker="authoring")
    assert len(fake.calls) == 1
