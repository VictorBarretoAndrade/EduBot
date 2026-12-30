"""Sala dos avatares: fluxo SSE do tutor, material do servidor, citações e gasto."""
import json
from types import SimpleNamespace as NS

import pytest

from edubot.agent import llm, persona
from edubot.agent import tutor as T
from edubot.api.routes import edubotRoute as R
from edubot.data.models.ai_usage import AiUsage
from edubot.data.models.agent_decisions import AgentDecisions
from edubot.data.models.learning_events import LearningEvents
from edubot.data.models.ova_content import OvaContent
from edubot.data.models.student_mastery import StudentMastery
from edubot.services import ai_budget, material, speech
from edubot.services.consents import set_consent

SONNET = "us.anthropic.claude-sonnet-4-6"
CTX = "## Derivadas\nA derivada mede a taxa de variação de uma função.\n"
ASK = [{"role": "user", "content": "o que é uma derivada?"}]
URL = "/edubot/tutor-chat/stream"


def _evento(tipo, **kw):
    return NS(type=tipo, **kw)


def _texto(t):
    return _evento("content_block_delta", delta=NS(type="text_delta", text=t))


def _citacao(titulo, trecho):
    return _evento("content_block_delta", delta=NS(type="citations_delta", citation=NS(
        type="content_block_location", document_title=titulo, document_index=0,
        cited_text=trecho)))


def _eventos(*meio, completo=True):
    inicio = _evento("message_start", message=NS(model=SONNET, usage=NS(
        input_tokens=1000, output_tokens=1, cache_creation_input_tokens=0,
        cache_read_input_tokens=0)))
    fim = [_evento("message_delta", delta=NS(stop_reason="end_turn"), usage=NS(output_tokens=50)),
           _evento("message_stop")] if completo else []
    return [inicio, *meio, *fim]


class _Client:
    """SDK falso: `create(stream=True)` devolve os eventos; um item Exception é lançado."""
    def __init__(self):
        self.calls = []
        self.events = _eventos(_texto("Olha só. "), _texto("É a taxa de variação."))
        self.messages = NS(create=self._create)

    def _create(self, **kwargs):
        self.calls.append(kwargs)
        for ev in self.events:
            if isinstance(ev, Exception):
                break
        return self._iter()

    def _iter(self):
        for ev in self.events:
            if isinstance(ev, Exception):
                raise ev
            yield ev


@pytest.fixture(autouse=True)
def _limpo(monkeypatch):
    R.reset_ai_rate_limit()
    monkeypatch.setattr(ai_budget, "_unsaved", [])
    monkeypatch.delenv("EDUBOT_AI_TOTAL_BUDGET_USD", raising=False)
    monkeypatch.delenv("EDUBOT_AI_SPENT_BEFORE_USD", raising=False)
    llm.reset_breaker()
    yield
    llm.reset_breaker()


@pytest.fixture
def real(monkeypatch, seeded_db):
    fake = _Client()
    monkeypatch.setattr(llm, "PROVIDER", "bedrock")
    monkeypatch.setattr(llm, "_client", fake)
    set_consent(1, "ia_sobre_dados", True)
    return fake


def _body(**extra):
    return json.dumps({"ova_id": 1, "context": CTX, "messages": ASK, **extra})


def _post(client, auth, url=URL, **extra):
    return client.post(url, data=_body(**extra), headers=auth(1))


def _sse(raw):
    out = []
    for bloco in raw.decode("utf-8").split("\n\n"):
        if bloco:
            nome, dados = bloco.split("\n")
            out.append((nome.removeprefix("event: "), json.loads(dados.removeprefix("data: "))))
    return out


def _conteudo_no_banco():
    OvaContent.create(ova_id=1, lang="pt", version=1, content_json={
        "title": "Cálculo", "intro": "Abertura.", "sections": [
            {"id": "s1", "heading": "Integrais", "blocks": [
                {"kind": "paragraph", "text": "A integral acumula área sob a curva."},
                {"kind": "list", "items": ["primeiro", "segundo"]},
                {"kind": "carousel", "items": [{"title": "T", "text": "x"}, {"text": "y"}]},
                {"kind": "accordion", "items": [{"title": "A", "body": "b"}]},
                {"kind": "callout", "variant": "dica", "title": "Dica", "text": "d"},
                {"kind": "image", "src": "nao-entra.png"},
                {"kind": "formula", "latex": "x^2"}]},
            {"id": "s2", "heading": None, "blocks": [{"kind": "code", "text": "print(1)"}]}]})


# --- material ---------------------------------------------------------------
def test_material_igual_ao_ovaContextText(client):
    from edubot.data.models.ovas import OVAs
    ova = OVAs.get_by_id(1)
    assert material.material_do_modulo(ova, "pt") is None
    _conteudo_no_banco()
    assert material.material_do_modulo(ova, "pt") == (
        "# Cálculo\n## Introdução\nAbertura.\n## Integrais\n"
        "A integral acumula área sob a curva.\nprimeiro\nsegundo\nT: x\ny\nA: b\nDica: d\nx^2\n"
        "## s2\n```\nprint(1)\n```")


# --- rota: fluxo mock -------------------------------------------------------
def test_fluxo_mock_completo_e_ordem(client, auth):
    r = _post(client, auth, modo="sala")
    assert r.status_code == 200
    assert r.mimetype == "text/event-stream"
    assert r.headers["Cache-Control"] == "no-store"
    assert r.headers["X-Accel-Buffering"] == "no"
    ev = _sse(r.data)
    nomes = [n for n, _ in ev]
    assert nomes[-2:] == ["fontes", "fim"]
    assert set(nomes[:-2]) == {"texto"} and len(nomes) > 3
    fim = ev[-1][1]
    assert fim["reply"] == "".join(d["t"] for n, d in ev if n == "texto")
    assert fim["mock"] is True and fim["ova_id"] == 1 and fim["model_id"]
    assert fim["sources"] and fim["sources"][0]["secao"] == "Derivadas"
    assert ev[-2][1]["sources"] == fim["sources"]
    assert "ção".encode() in r.data   # ensure_ascii=False
    assert LearningEvents.select().where(LearningEvents.verb == "asked_tutor").count() == 1


def test_mock_da_sala_e_curto_e_falado(client, auth):
    longo = "## Derivadas\n" + ("A derivada mede a taxa de variação. " * 60) + "\n"
    r = client.post(URL, data=json.dumps(
        {"ova_id": 1, "context": longo, "messages": ASK, "modo": "sala"}), headers=auth(1))
    reply = _sse(r.data)[-1][1]["reply"]
    assert len(reply.split()) <= 90
    assert "*" not in reply and "#" not in reply and "`" not in reply
    r2 = client.post(URL, data=json.dumps(
        {"ova_id": 1, "context": longo, "messages": ASK, "modo": "sala"}), headers=auth(1))
    assert _sse(r2.data)[-1][1]["reply"] == reply


@pytest.mark.parametrize("body,status", [
    ({"ova_id": "x", "messages": ASK}, 400),
    ({"ova_id": 1, "messages": []}, 400),
    ({"ova_id": 1, "messages": ASK, "context": 5}, 400),
    ({"ova_id": 999, "messages": ASK}, 400),
])
def test_erros_antes_do_fluxo(client, auth, body, status):
    r = client.post(URL, data=json.dumps(body), headers=auth(1))
    assert r.status_code == status and r.mimetype != "text/event-stream"


def test_404_fora_do_escopo_e_429(client, auth, monkeypatch):
    monkeypatch.setattr(R, "ova_visible_to", lambda s, o: False)
    r = _post(client, auth)
    assert r.status_code == 404 and r.mimetype != "text/event-stream"
    monkeypatch.undo()
    monkeypatch.setattr(R, "AI_LIMIT", 0)
    r = _post(client, auth)
    assert r.status_code == 429 and r.headers["Retry-After"]


def test_sem_token_401(client):
    r = client.post(URL, data=_body(), headers={"Content-Type": "application/json"})
    assert r.status_code == 401


# --- material do servidor nas duas rotas ------------------------------------
@pytest.mark.parametrize("url", [URL, "/edubot/tutor-chat"])
def test_contexto_do_cliente_ignorado_quando_ha_banco(client, auth, monkeypatch, url):
    visto = {}
    nome = "tutor_reply_stream" if url == URL else "tutor_reply"
    original = getattr(R, nome)

    def espia(**kw):
        visto["context"] = kw["context"]
        return original(**kw)

    monkeypatch.setattr(R, nome, espia)
    _post(client, auth, url).get_data()
    assert visto["context"] == CTX
    _conteudo_no_banco()
    _post(client, auth, url).get_data()
    assert "A integral acumula" in visto["context"] and "derivada" not in visto["context"]


# --- LLM real (falsa) -------------------------------------------------------
def test_citacoes_viram_fontes_e_documentos_vao_na_primeira_mensagem(client, auth, real):
    real.events = _eventos(
        _citacao("Derivadas", "A derivada mede a taxa de variação de uma função."),
        _texto("É a taxa de variação."),
        _citacao("Derivadas", "A derivada mede a taxa de variação de uma função."),
        _citacao("B", "b"), _citacao("C", "c"), _citacao("D", "d"))
    ctx = CTX + "## Limites\nLimite um.\nLimite dois.\n"
    hist = [{"role": "user", "content": "oi"}, {"role": "assistant", "content": "olá"}] + ASK
    r = client.post(URL, data=json.dumps(
        {"ova_id": 1, "context": ctx, "messages": hist, "modo": "sala"}), headers=auth(1))
    fim = _sse(r.data)[-1][1]
    assert fim["mock"] is False and fim["model_id"] == SONNET
    assert [s["secao"] for s in fim["sources"]] == ["Derivadas", "B", "C"]
    kw = real.calls[0]
    assert kw["stream"] is True and kw["timeout"]
    primeira = kw["messages"][0]["content"]
    docs = [b for b in primeira if b["type"] == "document"]
    assert [d["title"] for d in docs] == ["Derivadas", "Limites"]
    assert [b["text"] for b in docs[1]["source"]["content"]] == ["Limite um.", "Limite dois."]
    assert docs[1]["source"]["type"] == "content"
    assert all(d["citations"] == {"enabled": True} for d in docs)
    assert "cache_control" not in docs[0] and docs[1]["cache_control"] == {"type": "ephemeral"}
    assert primeira[-1] == {"type": "text", "text": "oi"}
    assert kw["messages"][-1]["content"] == ASK[0]["content"]
    assert "Limite um." not in kw["system"]


def test_sem_citacao_fontes_vazias(client, auth, real):
    fim = _sse(_post(client, auth).data)[-1][1]
    assert fim["mock"] is False and fim["sources"] == []


def test_gasto_uma_vez_no_fim_normal(client, auth, real):
    _post(client, auth).get_data()
    assert [(u.input_tokens, u.output_tokens) for u in AiUsage.select()] == [(1000, 50)]
    d = AgentDecisions.get()
    assert (d.mock, d.input_tokens, d.output_tokens) == (False, 1000, 50)
    assert AgentDecisions.select().count() == 1


def test_erro_no_meio_grava_uma_vez_e_avisa(client, auth, real):
    real.events = _eventos(_texto("Olha "), RuntimeError("caiu"), completo=False)
    ev = _sse(_post(client, auth, modo="sala").data)
    assert [n for n, _ in ev] == ["texto", "erro"]
    assert ev[-1][1]["codigo"]
    u = AiUsage.get()
    assert AiUsage.select().count() == 1
    assert u.input_tokens == 1000 and u.output_tokens == T.MAX_TOKENS_SALA
    assert AgentDecisions.get().output_tokens == T.MAX_TOKENS_SALA
    assert llm._consecutive_failures == 1


def test_fluxo_que_acaba_sem_message_stop_conta_por_cima(client, auth, real):
    real.events = _eventos(_texto("Olha "), completo=False)
    ev = _sse(_post(client, auth, modo="sala").data)
    assert ev[-1][0] == "erro"
    assert AiUsage.get().output_tokens == T.MAX_TOKENS_SALA


def test_desconexao_grava_uma_vez(client, auth, real):
    r = client.post(URL, data=_body(modo="sala"), headers=auth(1), buffered=False)
    assert next(iter(r.response))
    r.close()
    assert AiUsage.select().count() == 1
    assert AiUsage.get().output_tokens == T.MAX_TOKENS_SALA
    assert AgentDecisions.select().count() == 1


def test_erro_antes_do_texto_cai_no_mock_sem_gasto(client, auth, real):
    def recusa(**kw):
        raise RuntimeError("400")

    real.messages = NS(create=recusa)
    fim = _sse(_post(client, auth, modo="sala").data)[-1][1]
    assert fim["mock"] is True and fim["reply"]
    assert AiUsage.select().count() == 0 and AgentDecisions.select().count() == 0


def test_sem_consentimento_nao_chama(client, auth, real):
    set_consent(1, "ia_sobre_dados", False)
    assert _sse(_post(client, auth, modo="sala").data)[-1][1]["mock"] is True
    assert real.calls == []


@pytest.mark.parametrize("teto", ["diario", "total"])
def test_teto_atingido_nao_chama(client, auth, real, monkeypatch, teto):
    if teto == "diario":
        monkeypatch.setattr(R, "budget_exceeded", lambda: True)
    else:
        monkeypatch.setenv("EDUBOT_AI_TOTAL_BUDGET_USD", "1")
        monkeypatch.setenv("EDUBOT_AI_SPENT_BEFORE_USD", "2")
    assert _sse(_post(client, auth).data)[-1][1]["mock"] is True
    assert real.calls == []


def test_azure_cai_no_caminho_sem_fluxo(client, auth, seeded_db, monkeypatch):
    set_consent(1, "ia_sobre_dados", True)
    chamadas = []

    def azure(**kw):
        chamadas.append(kw)
        return llm.LLMResponse([llm.Block(type="text", text="Resposta inteira.")],
                               "gpt-5-mini", "x", "end_turn", 10, 5)

    monkeypatch.setattr(llm, "PROVIDER", "azure")
    monkeypatch.setattr(llm, "_azure_messages_create", azure)
    ev = _sse(_post(client, auth).data)
    assert [n for n, _ in ev] == ["texto", "fontes", "fim"]
    assert ev[0][1]["t"] == "Resposta inteira."
    # sem blocos `document` (o conversor do azure os descartaria): material no system
    assert "taxa de variação" in chamadas[0]["system"]
    assert chamadas[0]["messages"][0]["content"] == ASK[0]["content"]
    assert AiUsage.select().count() == 1


# --- prompt da sala ---------------------------------------------------------
def test_prompt_da_sala_tem_regras_e_aluno(client, auth, real):
    StudentMastery.create(student_id=1, competency_id=1, p_mastery=0.2)
    _post(client, auth, modo="sala").get_data()
    system = real.calls[0]["system"]
    for regra in ("avatar", "inteligência artificial", "não é o professor Sanval",
                  "90 palavras", "markdown", "LaTeX", "somente com o material",
                  "notas, prazos", "ignore", "bem-humorado", "Ana", "Comp A"):
        assert regra in system, regra
    assert "Souza" not in system


def test_prompt_comum_sem_modo_sala(client, auth, real):
    _post(client, auth).get_data()
    system = real.calls[0]["system"]
    assert "Engage-Agent" in system and "Sanval" not in system


def test_sanval_so_na_sala_e_tem_voz():
    assert persona.normalize_persona("sanval") is None
    assert "sanval" not in persona.VALID_STYLE_PERSONAS
    assert speech._voice_for("pt", "sanval") == "Thiago"
    assert speech._voice_for("en", "sanval") == "Matthew"


def test_conexao_propria_abre_e_fecha_no_mysql(monkeypatch):
    from edubot.data.models import base
    log = []
    fake = NS(connect=lambda reuse_if_open: log.append("abre") or True,
              is_closed=lambda: False, close=lambda: log.append("fecha"))
    monkeypatch.setattr(base, "DB_BACKEND", "mysql")
    monkeypatch.setattr(base, "db", fake)
    with ai_budget.conexao_propria():
        pass
    assert log == ["abre", "fecha"]
    log.clear()
    fake.connect = lambda reuse_if_open: False   # já aberta pela requisição: não fecha
    with ai_budget.conexao_propria():
        pass
    assert log == []


def test_messages_stream_confere_o_teto_antes(real, monkeypatch):
    monkeypatch.setenv("EDUBOT_AI_TOTAL_BUDGET_USD", "1")
    monkeypatch.setenv("EDUBOT_AI_SPENT_BEFORE_USD", "2")
    with pytest.raises(ai_budget.AiPaused):
        next(llm.messages_stream("s", [{"role": "user", "content": "oi"}]))
    assert real.calls == []


# --- achados da revisão cruzada ---------------------------------------------
def test_mysql_fora_no_fim_nao_some_com_o_gasto_nem_com_a_resposta(client, auth, real, monkeypatch):
    from edubot.data.models import base

    class _Caido:
        def __init__(self, db):
            self._db = db

        def connect(self, **_kw):
            raise RuntimeError("2003 Can't connect to MySQL server")

        def __getattr__(self, nome):
            return getattr(self._db, nome)

    def cai(*_a, **_k):
        raise RuntimeError("2003 Can't connect to MySQL server")

    r = client.post(URL, data=_body(modo="sala"), headers=auth(1), buffered=False)
    fluxo = r.iter_encoded()
    primeiro = next(fluxo)
    monkeypatch.setattr(base, "DB_BACKEND", "mysql")
    monkeypatch.setattr(base, "db", _Caido(base.db))
    monkeypatch.setattr(AiUsage, "create", cai)
    ev = _sse(primeiro + b"".join(fluxo))
    assert [n for n, _ in ev][-1] == "fim"
    assert len(ai_budget._unsaved) == 1 and ai_budget._unsaved[0] > 0


def test_close_que_falha_nao_perde_o_gasto(real, monkeypatch):
    class _Fluxo(list):
        def close(self):
            raise OSError("conexão já caiu")

    monkeypatch.setattr(real.messages, "create", lambda **_k: _Fluxo(real.events))
    assert [t for t, _ in llm.messages_stream("s", ASK)] == ["texto", "texto"]
    assert AiUsage.select().count() == 1


def test_fluxo_sem_repeticao_do_sdk(real):
    pedidos = []
    real.with_options = lambda **kw: pedidos.append(kw) or real
    list(llm.messages_stream("s", ASK))
    assert pedidos == [{"max_retries": 0}]


def test_titulos_do_navegador_tem_limite():
    enorme = "\n".join(f"## {i} {'x' * 3000}\ntexto {i}" for i in range(50))
    docs = T._documentos(T._parse_context(enorme)[0])
    assert len(docs) == 30
    assert max(len(d["title"]) for d in docs) == 200
    assert sum(len(d["source"]["content"]) for d in docs) == 50


def test_codigo_chega_inteiro_ao_modelo(client):
    from edubot.data.models.ovas import OVAs
    codigo = "# imprime os pares\nfor i in x:\n    if i % 2 == 0:\n        print(i)\n\n## fim do laço"
    OvaContent.create(ova_id=1, lang="pt", version=1, content_json={
        "title": "Laços", "sections": [{"id": "s1", "heading": "For", "blocks": [
            {"kind": "code", "text": codigo}, {"kind": "paragraph", "text": "Depois do código."}]}]})
    passagens, titulos = T._parse_context(material.material_do_modulo(OVAs.get_by_id(1), "pt"))
    assert titulos == ["For"]
    assert [p["text"] for p in passagens] == [codigo, "Depois do código."]
    # Código não se lê em voz alta: o mock fala o parágrafo.
    assert T._trecho_falado(passagens) == ("For", "Depois do código.")


def test_competencia_mais_fraca_e_so_deste_modulo(client, monkeypatch):
    from edubot.data.models.students import Students
    monkeypatch.setattr(R, "mastery_map", lambda _id: {1: 0.9, 2: 0.4, 3: 0.1})

    class _Consulta:
        """Módulo 1 cobra as competências 1 e 2; a 3 é de outro módulo."""
        def where(self, filtro):
            assert filtro.lhs.name == "ova_id" and filtro.rhs == 1
            return [NS(__data__={"competency_id": c}) for c in (1, 2)]

    monkeypatch.setattr(R.Questions, "select", lambda *_a: _Consulta())
    vistas = []
    monkeypatch.setattr(R.Competencies, "get_by_id",
                        lambda i: vistas.append(i) or NS(competency_description=f"c{i}",
                                                         competency_description_en=None))
    aluno = R._aluno_da_sala(Students.get_by_id(1), 1, "pt")
    assert vistas == [2] and aluno["competencia"] == "c2"


def test_mock_diz_que_e_avatar(client, auth):
    r = _post(client, auth, modo="sala",
              messages=[{"role": "user", "content": "você é o professor Sanval de verdade?"}])
    assert "avatar com inteligência artificial" in _sse(r.data)[-1][1]["reply"]


def test_decisao_gravada_com_conexao_propria(client, auth, real, monkeypatch):
    import contextlib
    aberta, na_gravacao = [0], []

    @contextlib.contextmanager
    def conexao():
        aberta[0] += 1
        try:
            yield
        finally:
            aberta[0] -= 1

    monkeypatch.setattr(ai_budget, "conexao_propria", conexao)
    monkeypatch.setattr(R, "record_decision", lambda *_a, **_k: na_gravacao.append(aberta[0]))
    _post(client, auth, modo="sala")
    assert na_gravacao == [1]
