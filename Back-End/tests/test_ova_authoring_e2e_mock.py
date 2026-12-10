"""Ponta a ponta da geração de OVAs em MODO MOCK (sem monkeypatch do gerador).

Junta os dois lotes: o gerador determinístico de agent/authoring.py (lote B)
passando pelas rotas /authoring/* e pela publicação transacional (lote A), até
o aluno abrir o conteúdo e buscar as questões do OVA publicado.
"""
import json

from edubot.api.routes import authoringRoute
from edubot.data.models.ova_progress import OVAProgress
from edubot.data.models.questions import Questions
from edubot.data.models.resources import Resources
from edubot.services import ova_schema


def _post(client, headers, url, body=None):
    return client.post(url, data=json.dumps(body or {}), headers=headers, content_type="application/json")


def _put(client, headers, url, body):
    return client.put(url, data=json.dumps(body), headers=headers, content_type="application/json")


def test_fluxo_completo_em_mock(client, auth, monkeypatch):
    monkeypatch.setenv("EDUBOT_CONTENT_SEARCH", "off")
    authoringRoute.reset_generation_limit()
    prof = auth(9)

    plan = {"title": "Limites laterais e continuidade",
            "topics": ["Limites laterais", "Continuidade de funções"],
            "capacities": ["Calcular limites laterais"],
            "strategy": "situacao_problema"}
    r = _post(client, prof, "/authoring/drafts", {"subject_id": 1, "plan": plan})
    assert r.status_code == 201, r.data
    draft_id = r.get_json()["draft_id"]
    base = f"/authoring/drafts/{draft_id}"

    r = _post(client, prof, base + "/outline")
    assert r.status_code == 200, r.data
    outline = r.get_json()["package"]["outline"]
    assert ova_schema.validate_outline(outline) == []
    assert outline["sections"][-1]["id"] == "resumo"

    assert _put(client, prof, base + "/outline", {"outline": outline, "approve": True}).status_code == 200
    for sec in outline["sections"]:
        r = _post(client, prof, f"{base}/sections/{sec['id']}/generate")
        assert r.status_code == 200, r.data

    r = _post(client, prof, base + "/questions/generate")
    assert r.status_code == 200, r.data
    assert _post(client, prof, base + "/media/search").status_code == 200
    r = _post(client, prof, base + "/translate")
    assert r.status_code == 200, r.data
    assert r.get_json()["package"]["en"]["status"] == "pronto"

    r = _post(client, prof, base + "/publish", {"quiz_gate_perc": 70})
    assert r.status_code == 200, r.data
    ova_id = r.get_json()["ova_id"]

    # O aluno vê o módulo, lê o conteúdo do banco (PT e EN) e, depois de ler, faz o quiz.
    aluno = auth(1)
    me = json.loads(client.get("/student/me", headers=aluno).data)
    assert any(o["ova_id"] == ova_id and o.get("content_source") == "db" for o in me["ovas"])
    pt = json.loads(client.get(f"/ova/{ova_id}/content?lang=pt", headers=aluno).data)
    assert ova_schema.validate_content(pt) == []
    en = json.loads(client.get(f"/ova/{ova_id}/content?lang=en", headers=aluno).data)
    assert en["title"] != pt["title"]

    bloqueado = _post(client, aluno, "/question/ova", {"ova_id": ova_id})
    assert bloqueado.status_code == 403  # gate de 70% ainda fechado
    OVAProgress.create(student_id=1, ova_id=ova_id, read_time=300, perc_scrolled=100, completed=True)
    r = _post(client, aluno, "/question/ova", {"ova_id": ova_id})
    assert r.status_code == 200, r.data

    # Cobertura: cada competência do OVA tem >= 3 questões e um recurso de texto.
    qs = list(Questions.select().where(Questions.ova_id == ova_id))
    comps = {q.competency_id_id for q in qs}
    assert all(sum(1 for q in qs if q.competency_id_id == c) >= 3 for c in comps)
    assert all(q.alternatives_en and len(q.alternatives_en["alternatives"]) == 4 for q in qs)
    textos = Resources.select().where((Resources.ova_id == ova_id) & (Resources.resource_type == "texto"))
    assert {r.competency_id_id for r in textos} == comps
