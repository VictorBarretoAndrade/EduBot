"""Autoria de OVAs na DEMO: o coordenador do curso-sandbox cria e publica um OVA,
o aluno de teste dele vê, e o OVA NÃO vaza para o curso real (a matéria é
compartilhada entre cursos via Offerings)."""
import json

from edubot.api.routes import authoringRoute
from edubot.data.models.ovas import OVAs


def _j(resp):
    return json.loads(resp.data)


def _h(token):
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


def _post(client, headers, url, body=None):
    return client.post(url, data=json.dumps(body or {}), headers=headers)


def test_coordenador_da_demo_publica_ova_isolado_no_curso_dele(client, auth, monkeypatch):
    monkeypatch.setenv("EDUBOT_DEMO_SEM_LOGIN", "1")
    monkeypatch.setenv("EDUBOT_CONTENT_SEARCH", "off")
    authoringRoute.reset_generation_limit()
    coord = _j(client.post("/auth/demo", json={}))
    h = _h(coord["token"])
    demo_course = coord["ids"]["course_id"]

    subjects = _j(client.get("/authoring/subjects", headers=h))
    subjects = subjects.get("subjects", subjects) if isinstance(subjects, dict) else subjects
    assert subjects, "a matéria do curso base precisa aparecer para o coordenador da demo"
    subject_id = subjects[0]["subject_id"]

    plan = {"title": "Aula de teste da demo", "topics": ["Tópico A", "Tópico B"], "rights_ack": True}
    r = _post(client, h, "/authoring/drafts", {"subject_id": subject_id, "plan": plan})
    assert r.status_code == 201, r.data
    base = f"/authoring/drafts/{_j(r)['draft_id']}"
    outline = _j(_post(client, h, base + "/outline"))["package"]["outline"]
    assert client.put(base + "/outline", data=json.dumps({"outline": outline, "approve": True}),
                      headers=h).status_code == 200
    for s in outline["sections"]:
        assert _post(client, h, f"{base}/sections/{s['id']}/generate").status_code == 200
    assert _post(client, h, base + "/questions/generate").status_code == 200
    r = _post(client, h, base + "/publish", {"quiz_gate_perc": 0})
    assert r.status_code == 200, r.data
    ova_id = _j(r)["ova_id"]
    assert OVAs.get_by_id(ova_id).course_id == demo_course

    # Aluno de teste da demo (troca de visão) vê o módulo e o conteúdo.
    aluno_demo = _j(client.post("/demo/switch", headers=h))
    ha = _h(aluno_demo["token"])
    me = _j(client.get("/student/me", headers=ha))
    assert any(o["ova_id"] == ova_id for o in me["ovas"])
    assert client.get(f"/ova/{ova_id}/content", headers=ha).status_code == 200

    # Aluno do curso real: não vê na lista, não lê o conteúdo, não abre o quiz.
    real = auth(1)
    me_real = _j(client.get("/student/me", headers=real))
    assert all(o["ova_id"] != ova_id for o in me_real["ovas"])
    assert client.get(f"/ova/{ova_id}/content", headers=real).status_code == 404
    assert _post(client, real, "/question/ova", {"ova_id": ova_id}).status_code == 400
    # Listagem sem token e API pública: só OVAs globais.
    assert all(o["ova_id"] != ova_id for o in _j(client.get(f"/ova/subject/{subject_id}")))
    # Professor do curso real também não vê (é de outro curso).
    assert client.get(f"/ova/{ova_id}/content", headers=auth(2)).status_code == 404


def test_demo_com_ia_real_tem_cota_diaria_de_geracoes(client, auth, monkeypatch):
    """Com provider real, a demo anônima tem cota diária por autor e global; em mock
    (e para professores de cursos reais) não há cota."""
    from types import SimpleNamespace

    monkeypatch.setenv("EDUBOT_DEMO_SEM_LOGIN", "1")
    monkeypatch.setenv("EDUBOT_CONTENT_SEARCH", "off")
    monkeypatch.setenv("EDUBOT_AUTHORING_DEMO_CALLS_PER_AUTHOR_DAY", "2")
    authoringRoute.reset_generation_limit()
    # Só a rota "acha" que a IA é real; o gerador segue em mock (sem rede).
    monkeypatch.setattr(authoringRoute, "llm", SimpleNamespace(is_real=lambda breaker="default": True))

    coord = _j(client.post("/auth/demo", json={}))
    h = _h(coord["token"])
    subjects = _j(client.get("/authoring/subjects", headers=h))
    subjects = subjects.get("subjects", subjects) if isinstance(subjects, dict) else subjects
    plan = {"title": "Cota da demo", "topics": ["A"], "rights_ack": True}
    draft = _j(_post(client, h, "/authoring/drafts", {"subject_id": subjects[0]["subject_id"], "plan": plan}))
    url = f"/authoring/drafts/{draft['draft_id']}/outline"
    assert [_post(client, h, url).status_code for _ in range(3)] == [200, 200, 429]
    assert "limite diário" in _j(_post(client, h, url))["error"]

    # Em mock (sem custo) a cota não se aplica.
    monkeypatch.setattr(authoringRoute, "llm", SimpleNamespace(is_real=lambda breaker="default": False))
    assert _post(client, h, url).status_code == 200


def test_coordenador_da_demo_nao_e_admin_global_na_autoria(client, auth, monkeypatch):
    """Auditoria 2026-12-16: o coordenador da demo é role=admin só do sandbox dele."""
    monkeypatch.setenv("EDUBOT_DEMO_SEM_LOGIN", "1")
    monkeypatch.setenv("EDUBOT_CONTENT_SEARCH", "off")
    authoringRoute.reset_generation_limit()
    coord = _j(client.post("/auth/demo", json={}))
    h = _h(coord["token"])
    demo_course = coord["ids"]["course_id"]
    subjects = _j(client.get("/authoring/subjects", headers=h))
    subjects = subjects.get("subjects", subjects) if isinstance(subjects, dict) else subjects
    sid = subjects[0]["subject_id"]
    plan = {"title": "Tentativa", "topics": ["A"], "rights_ack": True}

    # Pedir outro curso no corpo é ignorado: o rascunho fica no sandbox.
    r = _post(client, h, "/authoring/drafts", {"subject_id": sid, "plan": plan, "course_id": 1})
    assert r.status_code == 201 and _j(r)["course_id"] == demo_course

    # Rascunho de outro autor (criado por um segundo visitante) não aparece nem abre.
    other = _j(client.post("/auth/demo", json={}))
    ho = _h(other["token"])
    od = _j(_post(client, ho, "/authoring/drafts", {"subject_id": sid, "plan": plan}))
    assert all(d["draft_id"] != od["draft_id"] for d in _j(client.get("/authoring/drafts", headers=h)))
    assert client.get(f"/authoring/drafts/{od['draft_id']}", headers=h).status_code == 404
