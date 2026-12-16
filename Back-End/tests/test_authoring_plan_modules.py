"""POST /authoring/plan-modules e authoring.plan_modules (mock e LLM falsa)."""
import json

import pytest

from edubot.agent import authoring, llm
from edubot.api.routes import authoringRoute
from edubot.data.models.courses import Courses
from edubot.data.models.offerings import Offerings
from edubot.data.models.subjects import Subjects

BODY = {"subject_id": 1, "rights_ack": True}
AULAS = ("Aula 1 - Limites\n\nTexto sobre limites laterais e continuidade.\n\n"
         "Aula 2 - Derivadas\n\nTexto sobre derivadas e taxas de variação.\n\n"
         "Aula 3 - Integrais\n\nTexto sobre integrais e áreas sob a curva.")


@pytest.fixture(autouse=True)
def _mock(monkeypatch):
    authoringRoute.reset_generation_limit()
    monkeypatch.setattr(llm, "is_real", lambda breaker="default": False)


def _post(client, headers, body, query=""):
    return client.post("/authoring/plan-modules" + query, data=json.dumps(body), headers=headers)


def test_mock_divide_por_cabecalhos(client, auth):
    r = _post(client, auth(9), {**BODY, "source_text": AULAS})
    assert r.status_code == 200
    data = r.get_json()
    assert data["mock"] is True
    mods = data["modules"]
    assert [m["title"] for m in mods] == ["Aula 1 - Limites", "Aula 2 - Derivadas", "Aula 3 - Integrais"]
    assert "derivadas e taxas" in mods[1]["source_excerpt"] and "integrais" not in mods[1]["source_excerpt"]
    for m in mods:
        assert set(m) == {"title", "objective", "topics", "capacities", "source_excerpt"}
        assert 1 <= len(m["topics"]) <= 10 and m["capacities"] == []


def test_mock_sem_cabecalhos_blocos_e_max_modules(client, auth):
    text = "\n\n".join(f"Parágrafo {i} " + "palavra " * 200 for i in range(20))
    mods = _post(client, auth(9), {**BODY, "source_text": text}).get_json()["modules"]
    assert 2 <= len(mods) <= 6
    assert mods[0]["title"].startswith("Módulo 1: ")
    mods2 = _post(client, auth(9), {**BODY, "source_text": text, "max_modules": 2}).get_json()["modules"]
    assert len(mods2) == 2


def test_mock_max_modules_junta_ultimos_cabecalhos(client, auth):
    mods = _post(client, auth(9), {**BODY, "source_text": AULAS, "max_modules": 2}).get_json()["modules"]
    assert len(mods) == 2 and mods[0]["title"] == "Aula 1 - Limites"
    assert "integrais" in mods[1]["source_excerpt"]


def test_mock_em_ingles(client, auth):
    text = "\n\n".join("palavra " * 100 for _ in range(3))
    mods = _post(client, auth(9), {**BODY, "source_text": text}, "?lang=en").get_json()["modules"]
    assert mods[0]["title"].startswith("Module 1: ")


@pytest.mark.parametrize("patch", [
    {"source_text": ""}, {"source_text": None}, {"source_text": "x", "rights_ack": False},
    {"source_text": "x", "max_modules": 0}, {"source_text": "x", "max_modules": 13},
    {"source_text": "x", "max_modules": True}, {"source_text": "x", "instructions": "a" * 2001},
    {"source_text": "x" * (authoringRoute.MAX_SOURCE_CHARS + 1)}])
def test_422(client, auth, patch):
    body = {**BODY, **patch}
    r = _post(client, auth(9), body)
    assert r.status_code == 422 and r.get_json()["details"]


def test_sem_rights_ack_422(client, auth):
    r = _post(client, auth(9), {"subject_id": 1, "source_text": "abc"})
    assert r.status_code == 422


def test_aluno_403(client, auth):
    assert _post(client, auth(1), {**BODY, "source_text": AULAS}).status_code == 403


def test_materia_de_outro_curso_404(client, auth):
    Courses.create(course_id=2, course_name="Outro")
    Subjects.create(subject_id=2, subject_name="Outra")
    Offerings.create(offering_id=2, course_id=2, subject_id=2)
    r = _post(client, auth(9), {**BODY, "subject_id": 2, "source_text": AULAS})
    assert r.status_code == 404


def test_esboco_mock_em_ingles_respeita_lang(monkeypatch):
    subject = {"subject_id": 1, "name": "Calc", "competencies": []}
    plan = {"title": "Limits", "topics": ["Lateral limits"]}
    out = authoring.generate_outline(plan, None, subject, "en")
    assert out["intro"].startswith("[Example] In this lesson you study: ")
    assert out["sections"][0]["goal"] == "Understand and apply «Lateral limits»."
    assert out["sections"][-1]["heading"] == "Lesson summary"
    pt = authoring.generate_outline(plan, None, subject)
    assert pt["intro"].startswith("[Exemplo] Nesta aula") and pt["sections"][-1]["heading"] == "Resumo da aula"


# ------------------------------------------------------------------ LLM falsa
def _real(monkeypatch, outputs):
    monkeypatch.setattr(llm, "is_real", lambda breaker="default": True)
    monkeypatch.setattr(authoring, "RETRY_WAIT_S", 0)
    calls = []

    def fake(etapa, secao, system, user, tool, model, max_tokens=0):
        calls.append(user)
        return outputs[min(len(calls), len(outputs)) - 1]
    monkeypatch.setattr(authoring, "_call_tool", fake)
    return calls


def test_real_monta_excerpt_com_retrieve(client, auth, monkeypatch):
    valid = {"modules": [
        {"title": "Limites", "objective": "Entender limites", "topics": ["Limites laterais"],
         "capacities": ["Calcular limites"], "anchor": "limites laterais continuidade"},
        {"title": "Derivadas", "objective": "Entender derivadas", "topics": ["Taxas"],
         "anchor": "derivadas taxas variação"}]}
    calls = _real(monkeypatch, [valid])
    text = AULAS + "\n\n" + "enchimento sem relação. " * 3000
    r = _post(client, auth(9), {**BODY, "source_text": text})
    assert r.status_code == 200, r.data
    data = r.get_json()
    assert data["mock"] is False and len(data["modules"]) == 2
    assert "<<<MATERIAL>>>" in calls[0]
    m = data["modules"][0]
    assert m["capacities"] == ["Calcular limites"] and set(m) == {
        "title", "objective", "topics", "capacities", "source_excerpt"}
    assert m["source_excerpt"] == "\n\n".join(authoring._retrieve(
        "Limites Limites laterais limites laterais continuidade", text, 30000))
    assert "limites laterais" in m["source_excerpt"]


def test_real_json_invalido_duas_vezes_502(client, auth, monkeypatch):
    calls = _real(monkeypatch, [{"modules": []}])
    r = _post(client, auth(9), {**BODY, "source_text": AULAS})
    assert r.status_code == 502 and len(calls) == 2


def test_mock_topicos_de_texto_de_pdf_uma_ideia_por_linha():
    """PDF vira linhas sem linha em branco: os tópicos são as linhas depois do cabeçalho."""
    from edubot.agent import authoring
    texto = ("Ementa - Calculo I\nAula 1 - Limites\nNocao intuitiva de limite.\nLimites no infinito.\n"
             "Aula 2 - Continuidade\nFuncao continua em um ponto.\nTeorema do valor intermediario.")
    mods = authoring._mock_plan_modules(texto, 6, "pt")
    assert [m["title"] for m in mods] == ["Aula 1 - Limites", "Aula 2 - Continuidade"]
    assert mods[0]["topics"] == ["Nocao intuitiva de limite", "Limites no infinito"]
    assert mods[1]["topics"] == ["Funcao continua em um ponto", "Teorema do valor intermediario"]


def test_trecho_do_modulo_filtra_mesmo_com_material_curto():
    """Revisão (caçador): com material curto, cada módulo recebia o material inteiro."""
    from edubot.agent import authoring
    t = ("Aula 1 - Limites\n\nTexto sobre limites laterais.\n\n"
         "Aula 2 - Derivadas\n\nTexto sobre derivadas e taxas.\n\nAula 3 - Integrais\n\nIntegrais e áreas.")
    trecho = authoring._module_excerpt("Limites limites laterais", t)
    assert "limites laterais" in trecho and "derivadas" not in trecho and "Integrais" not in trecho
    assert authoring._module_excerpt("xyz", t).startswith("Aula 1")  # sem casamento: material inteiro
