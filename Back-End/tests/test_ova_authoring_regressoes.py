"""Regressões da revisão Opus da geração de OVAs (10/12/2026).

A) publicar de novo com o objeto lido antes não duplica o OVA;
B) provider real + breaker da autoria aberto => AuthoringError (502), nunca o template mock;
C) com provider real o sorteio do gabarito não é derivável do enunciado;
D) tradução com índice extra/sem as 4 letras não derruba a rota com 500.
"""
import hashlib, json, random

from edubot.agent import authoring, llm
from edubot.api.routes import authoringRoute
from edubot.data.models.ova_draft import OvaDraft
from edubot.data.models.ovas import OVAs
from edubot.data.models.questions import Questions


def _post(c, h, url, body=None):
    return c.post(url, data=json.dumps(body or {}), headers=h, content_type="application/json")


def _put(c, h, url, body):
    return c.put(url, data=json.dumps(body), headers=h, content_type="application/json")


def _ready_draft(client, prof, translate=True):
    plan = {"title": "Limites", "topics": ["Limites laterais", "Continuidade"],
            "capacities": ["Calcular limites laterais"]}
    did = _post(client, prof, "/authoring/drafts", {"subject_id": 1, "plan": plan}).get_json()["draft_id"]
    base = f"/authoring/drafts/{did}"
    outline = _post(client, prof, base + "/outline").get_json()["package"]["outline"]
    _put(client, prof, base + "/outline", {"outline": outline, "approve": True})
    for s in outline["sections"]:
        assert _post(client, prof, f"{base}/sections/{s['id']}/generate").status_code == 200
    assert _post(client, prof, base + "/questions/generate").status_code == 200
    if translate:
        assert _post(client, prof, base + "/translate").status_code == 200
    return did, base


def test_publicacao_dupla_nao_duplica_ova(client, auth, monkeypatch):
    monkeypatch.setenv("EDUBOT_CONTENT_SEARCH", "off")
    authoringRoute.reset_generation_limit()
    prof = auth(9)
    did, base = _ready_draft(client, prof)
    # Requisição B leu o rascunho (status 'rascunho') ANTES de A confirmar.
    stale = OvaDraft.get_by_id(did)
    r1 = _post(client, prof, base + "/publish", {"quiz_gate_perc": 70})
    assert r1.status_code == 200
    ova1 = r1.get_json()["ova_id"]
    # B continua a partir do objeto lido antes do commit de A.
    monkeypatch.setattr(authoringRoute, "_load_draft", lambda draft_id, editable=False: stale)
    r2 = _post(client, prof, base + "/publish", {"quiz_gate_perc": 70})
    print("r1", ova1, "r2", r2.status_code, r2.get_json() and r2.get_json().get("ova_id"))
    print("OVAs criados:", [o.ova_id for o in OVAs.select().where(OVAs.content_source == "db")])
    assert r2.get_json()["ova_id"] == ova1, "publicou DE NOVO: OVA duplicado"


def test_traducao_com_indice_extra_nao_da_500(client, auth, monkeypatch):
    monkeypatch.setenv("EDUBOT_CONTENT_SEARCH", "off")
    authoringRoute.reset_generation_limit()
    prof = auth(9)
    did, base = _ready_draft(client, prof, translate=False)
    pkg = OvaDraft.get_by_id(did).package_json
    n = len(pkg["questions"])
    meta = {"title": "T", "intro": "",
            "competencies": [{"ref": c["ref"], "text": "x"} for c in pkg["outline"]["competencies"] if c.get("new")],
            "headings": [{"id": s["id"], "heading": "H"} for s in pkg["outline"]["sections"]],
            "questions": [{"index": i, "statement": "S", "alternatives": {k: k for k in "abcd"}}
                          for i in range(n)] + [{"index": n, "statement": "extra"}]}

    def fake(etapa, secao, system, user, tool, model, max_tokens=0):
        if tool["name"] == "registrar_traducao_meta":
            return meta
        import re as _re
        blocks = json.loads(user.split("<<<MATERIAL>>>\n")[1].split("\n<<<FIM_MATERIAL>>>")[0])
        return {"blocks": blocks}
    monkeypatch.setattr(authoring, "_is_mock", lambda: False)
    monkeypatch.setattr(authoring, "_call_tool", fake)
    # Sem propagar: queremos o status HTTP que o aluno/professor veria (monkeypatch
    # desfaz no fim, para não vazar a config para outros testes).
    monkeypatch.setitem(client.application.config, "PROPAGATE_EXCEPTIONS", False)
    r = _post(client, prof, base + "/translate")
    assert r.status_code in (200, 502)


def test_breaker_aberto_com_provider_real_da_erro_e_nao_mock(seeded_db, monkeypatch):
    monkeypatch.setattr(llm, "PROVIDER", "anthropic")
    try:
        for _ in range(llm.BREAKER_THRESHOLD):
            llm._record_failure("authoring")
        import pytest
        with pytest.raises(authoring.AuthoringError):
            authoring.generate_outline({"title": "Aula", "topics": ["Torque"]}, None,
                                       {"competencies": []}, "pt")
    finally:
        llm.reset_breaker("authoring")


def test_gabarito_com_provider_real_usa_sorteio_criptografico(monkeypatch):
    monkeypatch.setattr(llm, "PROVIDER", "anthropic")
    assert isinstance(authoring._seeded_rng("Qual é a derivada de x²?"), random.SystemRandom)
    monkeypatch.setattr(llm, "PROVIDER", "mock")
    a = authoring._seeded_rng("Qual é a derivada de x²?").randrange(4)
    b = authoring._seeded_rng("Qual é a derivada de x²?").randrange(4)
    assert a == b  # mock continua determinístico


def test_put_depois_de_publicar_da_409(client, auth, monkeypatch):
    monkeypatch.setenv("EDUBOT_CONTENT_SEARCH", "off")
    authoringRoute.reset_generation_limit()
    prof = auth(9)
    did, base = _ready_draft(client, prof)
    assert _post(client, prof, base + "/publish", {"quiz_gate_perc": 0}).status_code == 200
    r = _put(client, prof, base + "/questions", {"questions": []})
    assert r.status_code in (404, 409)
    assert OvaDraft.get_by_id(did).status == "publicado"
