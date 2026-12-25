"""Regressões da auditoria de segurança de 22/12/2026 (itens crítico e altos)."""
import io
import json
import threading
import time

import pytest

from edubot.agent import llm
from edubot.api import auth as auth_mod
from edubot.api.auth import hash_password
from edubot.api.routes.edubotRoute import AI_LIMIT, reset_ai_rate_limit
from edubot.data.models.agent_decisions import AgentDecisions
from edubot.data.models.alerts import Alerts
from edubot.data.models.competencies import Competencies
from edubot.data.models.consents import Consents
from edubot.data.models.students import Students
from edubot.services import decisions


# ------------------------------------------------- 2. competência da demo na matéria real
MARCA = "Texto de um visitante da demo"


def _publica(client, headers, comp):
    did = client.post("/authoring/drafts", headers=headers,
                      json={"subject_id": 1, "plan": {"title": "t", "topics": ["a"]}}).get_json()["draft_id"]
    base = f"/authoring/drafts/{did}"
    outline = {"title": "t", "competencies": [{"ref": "c1", **comp}],
               "sections": [{"id": "s1", "heading": "h", "competency_ref": "c1"}]}
    r = client.put(base + "/outline", headers=headers, json={"outline": outline, "approve": True})
    if r.status_code != 200:
        return r
    client.put(base + "/sections/s1", headers=headers, json={"blocks": [{"kind": "paragraph", "text": "x"}]})
    client.put(base + "/questions", headers=headers, json={"questions": [
        {"competency_ref": "c1", "statement": f"q{i}", "alternatives": {"alternatives": ["1", "2", "3", "4"]},
         "answer": "a", "difficulty": d} for i, d in enumerate((1, 2, 3))]})
    return client.post(base + "/publish", headers=headers, json={})


def _entra_na_demo(client, monkeypatch):
    monkeypatch.setenv("EDUBOT_DEMO_SEM_LOGIN", "1")
    monkeypatch.delenv("EDUBOT_GOOGLE_CLIENT_ID", raising=False)
    token = json.loads(client.post("/auth/demo", json={}).data)["token"]
    return {"Authorization": "Bearer " + token}


def test_competencia_da_demo_nao_chega_ao_curso_real(client, auth, api_key, monkeypatch):
    demo = _entra_na_demo(client, monkeypatch)
    assert _publica(client, demo, {"new": MARCA}).status_code == 200
    comp = Competencies.get(Competencies.competency_description == MARCA)
    assert comp.course_id not in (None, 1)

    # quem publicou continua vendo
    assert MARCA in client.get("/authoring/subjects", headers=demo).get_data(as_text=True)
    assert MARCA in client.get("/tutor/mastery", headers=demo).get_data(as_text=True)
    # aluno, professor e parceiro reais, não
    for url, headers in (("/student/me", auth(1)), ("/authoring/subjects", auth(9)),
                         ("/tutor/mastery", auth(9)), ("/tutor/overview", auth(9)),
                         ("/api/v1/catalog/competencies", api_key("catalog:read")),
                         ("/api/v1/metrics/coverage", api_key("metrics:read")),
                         (f"/api/v1/metrics/coverage?course_id={comp.course_id}", api_key("metrics:read"))):
        r = client.get(url, headers=headers)
        assert r.status_code == 200, url
        assert MARCA not in r.get_data(as_text=True), url
    assert client.get(f"/edubot/external-resources?competency_id={comp.competency_id}",
                      headers=auth(1)).status_code == 400
    # nem dá para adotá-la pelo id num rascunho de outro curso
    assert _publica(client, auth(9), {"existing_id": comp.competency_id}).status_code == 422


def test_competencia_nova_do_professor_real_aparece_para_o_aluno_dele(client, auth):
    assert _publica(client, auth(9), {"new": "Competência do professor"}).status_code == 200
    assert "Competência do professor" in json.dumps(
        json.loads(client.get("/student/me", headers=auth(1)).data), ensure_ascii=False)


# ------------------------------------------------------------------- 3. teto diário da IA
@pytest.fixture()
def ia_paga(monkeypatch):
    chamadas = []
    resposta = {"texto": json.dumps({"tipo": "x", "titulo": "t", "mensagem_aluno": "oi", "prioridade": "baixa"})}

    def send(*args, **kwargs):
        chamadas.append(1)
        return llm.LLMResponse([llm.Block(type="text", text=resposta["texto"])],
                               "claude-sonnet-4-6", "m", "end_turn", 1000, 100)
    monkeypatch.setattr(llm, "PROVIDER", "bedrock")
    monkeypatch.setattr(llm, "_send", send)
    reset_ai_rate_limit()
    yield chamadas, resposta
    reset_ai_rate_limit()


def _consente(sid):
    import datetime
    Consents.create(student_id=sid, purpose="ia_sobre_dados", granted=True, updated_at=datetime.datetime.now())


def test_recomendacao_e_varredura_respeitam_o_teto_diario(client, auth, ia_paga):
    chamadas, _ = ia_paga
    _consente(1)
    decisions.record_decision(1, "chat", model_id="opus", mock=False, input_tokens=10**8)
    assert client.get("/edubot/recommendation", headers=auth(1)).status_code == 200
    assert client.post("/tutor/evaluate", headers=auth(9), json={}).status_code == 200
    assert chamadas == []


def test_recomendacao_tem_limite_por_minuto_e_degrada(client, auth, ia_paga):
    chamadas, _ = ia_paga
    _consente(1)
    codigos = {client.get("/edubot/recommendation", headers=auth(1)).status_code for _ in range(AI_LIMIT + 5)}
    assert codigos == {200} and len(chamadas) == AI_LIMIT


@pytest.mark.parametrize("texto", ["{}", "não é json", "[]"])
def test_resposta_invalida_vira_regra_e_entra_no_gasto(client, auth, ia_paga, texto):
    chamadas, resposta = ia_paga
    resposta["texto"] = texto
    _consente(1)
    assert client.get("/edubot/recommendation", headers=auth(1)).status_code == 200
    assert len(chamadas) == 1
    pago = AgentDecisions.get(AgentDecisions.trigger_type == "resposta_invalida")
    assert pago.mock is False and pago.input_tokens == 1000


# ------------------------------------------------------- 4. professor não toma conta de admin
def _pedido_de_senha(client, ra):
    assert client.post("/login/forgot-password", json={"ra": ra}).status_code == 202
    return Alerts.select().where(Alerts.type == "redefinir_senha").order_by(Alerts.alert_id.desc()).get().alert_id


def _cria(sid, ra, role, is_admin=False):
    return Students.create(student_id=sid, ra=ra, student_password=hash_password("forte"),
                           student_name=f"Conta {ra}", course_id=1, role=role, is_admin=is_admin)


@pytest.mark.parametrize("role,is_admin", [("admin", True), ("tutor", False), ("aluno", True)])
def test_professor_nao_redefine_senha_da_gestao(client, auth, role, is_admin):
    alvo = _cria(50, "alvo", role, is_admin)
    alerta = _pedido_de_senha(client, "alvo")
    r = client.post("/tutor/reset-password", headers=auth(9), json={"alert_id": alerta})
    assert r.status_code == 403 and "senha_temporaria" not in r.get_data(as_text=True)
    assert Students.get_by_id(50).student_password == alvo.student_password


def test_coordenacao_redefine_senha_de_professor(client, auth):
    _cria(60, "coord", "admin", True)
    _cria(50, "prof", "tutor")
    alerta = _pedido_de_senha(client, "prof")
    assert client.post("/tutor/reset-password", headers=auth(60), json={"alert_id": alerta}).status_code == 200


def test_cada_pedido_gera_uma_senha_so(client, auth):
    alerta = _pedido_de_senha(client, "111")
    assert client.post("/tutor/reset-password", headers=auth(9), json={"alert_id": alerta}).status_code == 200
    senha = Students.get_by_id(1).student_password
    assert client.post("/tutor/reset-password", headers=auth(9), json={"alert_id": alerta}).status_code == 409
    assert Students.get_by_id(1).student_password == senha


# --------------------------------------------------------------- 5. memória sem login
def test_ra_gigante_nao_fica_na_memoria(client):
    for i in range(5):
        ra = f"{i}" + "A" * 200_000
        assert client.post("/login", json={"ra": ra, "password": "x"}).status_code == 401
        assert client.post("/login/forgot-password", json={"ra": ra}).status_code == 202
    auth_mod.login_throttled("B" * 200_000, "8.8.8.8")
    assert sum(len(k) for k in auth_mod._login_hits) < 1000


def test_esqueci_a_senha_acompanha_o_login_desligado(client, monkeypatch):
    monkeypatch.setenv("EDUBOT_LOGIN_RA", "0")
    assert client.post("/login/forgot-password", json={"ra": "111"}).status_code == 403
    assert Alerts.select().count() == 0


def test_contadores_expirados_saem_da_memoria(monkeypatch):
    for i in range(50):
        auth_mod.login_throttled(f"ra{i}", "8.8.8.8")
    depois = time.time() + 10 * auth_mod.LOGIN_WINDOW_SECONDS
    monkeypatch.setattr(auth_mod._time, "time", lambda: depois)
    auth_mod.login_throttled("novo", "8.8.8.8")
    assert len(auth_mod._login_hits) == 1


def test_throttle_aguenta_threads():
    import sys
    erros, antes = [], sys.getswitchinterval()

    def trabalha(k):
        for i in range(200):
            try:
                auth_mod.login_throttled(f"{k}-{i}", "8.8.8.8")
            except Exception as err:  # noqa: BLE001
                erros.append(err)
    sys.setswitchinterval(1e-6)
    try:
        threads = [threading.Thread(target=trabalha, args=(k,)) for k in range(8)]
        [t.start() for t in threads]
        [t.join() for t in threads]
    finally:
        sys.setswitchinterval(antes)
    assert erros == []


def test_coleta_recusa_corpo_grande_sem_content_length(client):
    corpo = b'{"pad":"' + b"x" * 200_000 + b'"}'
    r = client.open("/api/v1/collect", method="POST", input_stream=io.BytesIO(corpo),
                    environ_overrides={"wsgi.input_terminated": True, "HTTP_TRANSFER_ENCODING": "chunked"},
                    content_type="text/plain")
    assert r.status_code == 413
