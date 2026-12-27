"""Autoria de OVAs por IA (Lote A): rascunho, rotas /authoring/*, publicação e
leitura do conteúdo. O gerador (edubot.agent.authoring) é trocado por funções
determinísticas via monkeypatch: nada aqui chama LLM."""
import json

import pytest

from edubot.agent import authoring
from edubot.api.routes import authoringRoute
from edubot.data.models.competencies import Competencies
from edubot.data.models.courses import Courses
from edubot.data.models.offerings import Offerings
from edubot.data.models.ova_content import OvaContent
from edubot.data.models.ova_draft import OvaDraft
from edubot.data.models.ovas import OVAs
from edubot.data.models.questions import Questions
from edubot.data.models.resources import Resources
from edubot.data.models.students import Students
from edubot.data.models.subjects import Subjects

PLAN = {"title": "Limites laterais", "topics": ["Limites", "Continuidade"]}


def _outline():
    return {
        "title": "Limites laterais",
        "intro": "Introdução da aula.",
        "competencies": [{"ref": "c1", "existing_id": 1},
                         {"ref": "c2", "new": "Calcular limites laterais"}],
        "sections": [
            {"id": "limites", "heading": "Limites", "goal": "x", "bloom": "aplicar", "competency_ref": "c1"},
            {"id": "resumo", "heading": "Resumo", "goal": "y", "bloom": "lembrar", "competency_ref": "c2"},
        ],
    }


def _questions():
    out = []
    for ref in ("c1", "c2"):
        for n, diff in enumerate((1, 2, 3)):
            out.append({
                "competency_ref": ref, "statement": f"Pergunta {ref} {n}?",
                "alternatives": {"alternatives": [f"{ref}{n}a", f"{ref}{n}b", f"{ref}{n}c", f"{ref}{n}d"]},
                "answer": "b", "difficulty": diff, "rationale": "porque",
                "judge": {"agrees": True, "answer": "b"}, "accepted": True})
    return out


def _en(questions=6):
    return {
        "status": "pronto", "title": "Lateral limits", "intro": "Intro.",
        "competencies": {"c2": "Compute lateral limits"},
        "sections": {"limites": {"heading": "Limits", "blocks": [{"kind": "paragraph", "text": "Text"}]}},
        "questions": {str(i): {"statement": f"Question {i}?",
                               "alternatives": {"a": "A", "b": "B", "c": "C", "d": "D"}}
                      for i in range(questions)},
    }


@pytest.fixture(autouse=True)
def fake_generator(monkeypatch):
    authoringRoute.reset_generation_limit()
    monkeypatch.setattr(authoring, "generate_outline", lambda plan, src, subject, lang="pt": _outline())
    monkeypatch.setattr(authoring, "generate_section",
                        lambda plan, outline, sid, src, lang="pt":
                        {"blocks": [{"kind": "paragraph", "text": f"Texto de {sid}"}],
                         "warnings": [], "sources": []})
    monkeypatch.setattr(authoring, "generate_questions",
                        lambda plan, outline, sections, src, lang="pt": _questions())
    monkeypatch.setattr(authoring, "suggest_media",
                        lambda plan, outline, lang="pt":
                        [{"id": "m1", "section_id": "limites", "competency_ref": "c1", "kind": "video",
                          "title": "Aula", "url": "https://www.youtube.com/watch?v=abc",
                          "source": "youtube", "snippet": "", "accepted": False}])
    monkeypatch.setattr(authoring, "translate_package", lambda package: _en())


def _post(client, headers, url, body=None):
    return client.post(url, data=json.dumps(body or {}), headers=headers)


def _put(client, headers, url, body):
    return client.put(url, data=json.dumps(body), headers=headers)


def _new_draft(client, auth, **extra):
    r = _post(client, auth(9), "/authoring/drafts", {"subject_id": 1, "plan": PLAN, **extra})
    assert r.status_code == 201, r.data
    return r.get_json()["draft_id"]


def _ready_draft(client, auth, gate=0, translate=False):
    """Rascunho com esboço aprovado, seções, questões geradas, pronto para publicar."""
    did = _new_draft(client, auth)
    base = f"/authoring/drafts/{did}"
    assert _post(client, auth(9), base + "/outline").status_code == 200
    r = _put(client, auth(9), base + "/outline", {"outline": _outline(), "approve": True})
    assert r.status_code == 200
    for sid in ("limites", "resumo"):
        assert _post(client, auth(9), f"{base}/sections/{sid}/generate").status_code == 200
    assert _post(client, auth(9), base + "/questions/generate").status_code == 200
    if translate:
        assert _post(client, auth(9), base + "/translate").status_code == 200
    return did, base


# ---------------------------------------------------------------- autorização
def test_aluno_recebe_403_em_authoring(client, auth):
    assert client.get("/authoring/subjects", headers=auth(1)).status_code == 403
    assert client.get("/authoring/drafts", headers=auth(1)).status_code == 403
    assert _post(client, auth(1), "/authoring/drafts", {"subject_id": 1, "plan": PLAN}).status_code == 403


def test_sem_token_401(client):
    assert client.get("/authoring/drafts").status_code == 401


def test_tutor_cria_rascunho_na_materia_do_curso(client, auth):
    r = _post(client, auth(9), "/authoring/drafts", {"subject_id": 1, "plan": PLAN})
    assert r.status_code == 201
    d = r.get_json()
    assert d["status"] == "rascunho" and d["course_id"] == 1 and d["subject_id"] == 1
    assert client.get("/authoring/drafts", headers=auth(9)).get_json()[0]["draft_id"] == d["draft_id"]


def test_materia_fora_do_curso_recusada(client, auth):
    Courses.create(course_id=2, course_name="Outro")
    Subjects.create(subject_id=2, subject_name="Outra matéria")
    Offerings.create(offering_id=2, course_id=2, subject_id=2)
    r = _post(client, auth(9), "/authoring/drafts", {"subject_id": 2, "plan": PLAN})
    assert r.status_code in (403, 404)
    subjects = client.get("/authoring/subjects", headers=auth(9)).get_json()
    assert [s["subject_id"] for s in subjects] == [1]
    assert subjects[0]["competencies"][0]["description"] == "Comp A"


def test_rascunho_de_outro_autor_404(client, auth):
    Students.create(student_id=10, ra="1010", student_password="x", student_name="Outro Prof",
                    course_id=1, is_admin=False, role="tutor")
    did = _new_draft(client, auth)
    assert client.get(f"/authoring/drafts/{did}", headers=auth(10)).status_code == 404
    assert _post(client, auth(10), f"/authoring/drafts/{did}/outline").status_code == 404
    assert client.delete(f"/authoring/drafts/{did}", headers=auth(10)).status_code == 404
    assert client.get("/authoring/drafts", headers=auth(10)).get_json() == []


def test_validacao_do_plano(client, auth):
    h = auth(9)
    assert _post(client, h, "/authoring/drafts", {"subject_id": 1, "plan": {"topics": ["a"]}}).status_code == 422
    assert _post(client, h, "/authoring/drafts", {"subject_id": 1, "plan": {"title": "t", "topics": []}}).status_code == 422
    many = {"title": "t", "topics": [f"t{i}" for i in range(11)]}
    assert _post(client, h, "/authoring/drafts", {"subject_id": 1, "plan": many}).status_code == 422
    # material de apoio exige rights_ack
    r = _post(client, h, "/authoring/drafts", {"subject_id": 1, "plan": PLAN, "source_text": "texto"})
    assert r.status_code == 422 and r.get_json()["details"]
    ok = _post(client, h, "/authoring/drafts",
               {"subject_id": 1, "plan": {**PLAN, "rights_ack": True}, "source_text": "texto"})
    assert ok.status_code == 201


# ------------------------------------------------------------------- isolamento
def test_rascunho_nao_aparece_para_o_aluno(client, auth):
    _ready_draft(client, auth)
    me = json.loads(client.get("/student/me", headers=auth(1)).data)
    assert [o["ova_id"] for o in me["ovas"]] == [1]
    listing = json.loads(client.get("/ova/course/1", headers=auth(1)).data)
    assert [o["ova_id"] for o in listing["Assunto"]["ovas"]] == [1]
    assert OVAs.select().count() == 1


# --------------------------------------------------------------------- geração
def test_geracao_encadeada_e_regras(client, auth):
    did = _new_draft(client, auth)
    base = f"/authoring/drafts/{did}"
    # seção sem esboço aprovado: 409
    assert _post(client, auth(9), base + "/sections/limites/generate").status_code == 409
    d = _post(client, auth(9), base + "/outline").get_json()
    assert d["package"]["outline"]["title"] == "Limites laterais"
    assert d["package"]["outline_approved"] is False
    assert _post(client, auth(9), base + "/sections/limites/generate").status_code == 409
    assert _put(client, auth(9), base + "/outline", {"outline": _outline(), "approve": True}).status_code == 200
    assert _post(client, auth(9), base + "/sections/inexistente/generate").status_code == 404
    d = _post(client, auth(9), base + "/sections/limites/generate").get_json()
    assert d["package"]["sections"]["limites"]["blocks"][0]["text"] == "Texto de limites"
    d = _post(client, auth(9), base + "/media/search").get_json()
    assert d["package"]["media"][0]["accepted"] is False
    d = _post(client, auth(9), base + "/questions/generate").get_json()
    assert len(d["package"]["questions"]) == 6


def test_put_outline_valida_existing_id(client, auth):
    did = _new_draft(client, auth)
    bad = _outline()
    bad["competencies"][0]["existing_id"] = 999
    r = _put(client, auth(9), f"/authoring/drafts/{did}/outline", {"outline": bad})
    assert r.status_code == 422 and r.get_json()["details"]


def test_put_secao_invalida_422_e_traducao_desatualiza(client, auth):
    did, base = _ready_draft(client, auth, translate=True)
    r = _put(client, auth(9), base + "/sections/limites", {"blocks": [{"kind": "xyz"}]})
    assert r.status_code == 422 and r.get_json()["details"]
    d = client.get(base, headers=auth(9)).get_json()
    assert d["package"]["en"]["status"] == "pronto"
    r = _put(client, auth(9), base + "/sections/limites", {"blocks": [{"kind": "paragraph", "text": "Novo"}]})
    assert r.get_json()["package"]["en"]["status"] == "desatualizado"
    assert r.get_json()["package"]["sections"]["limites"]["blocks"][0]["text"] == "Novo"


def test_put_questoes_e_midias(client, auth):
    did, base = _ready_draft(client, auth)
    qs = _questions()[:5]
    r = _put(client, auth(9), base + "/questions", {"questions": qs})
    assert r.status_code == 200 and len(r.get_json()["package"]["questions"]) == 5
    qs[0]["answer"] = "z"
    assert _put(client, auth(9), base + "/questions", {"questions": qs}).status_code == 422
    media = [{"kind": "link", "title": "Meu link", "url": "https://exemplo.com", "accepted": True}]
    r = _put(client, auth(9), base + "/media", {"media": media})
    assert r.status_code == 200 and r.get_json()["package"]["media"][0]["id"] == "m1"
    media[0]["url"] = "ftp://x"
    assert _put(client, auth(9), base + "/media", {"media": media}).status_code == 422


def test_descartar_rascunho(client, auth):
    did = _new_draft(client, auth)
    assert client.delete(f"/authoring/drafts/{did}", headers=auth(9)).get_json() == {"ok": True}
    assert client.get(f"/authoring/drafts/{did}", headers=auth(9)).status_code == 404


# ------------------------------------------------------------ erros do gerador
def test_orcamento_estourado_429(client, auth, monkeypatch):
    def boom(*a, **k):
        raise authoring.AuthoringBudgetExceeded("teto")
    monkeypatch.setattr(authoring, "generate_outline", boom)
    did = _new_draft(client, auth)
    assert _post(client, auth(9), f"/authoring/drafts/{did}/outline").status_code == 429


def test_falha_da_ia_502(client, auth, monkeypatch):
    def boom(*a, **k):
        raise authoring.AuthoringError("json inválido")
    monkeypatch.setattr(authoring, "generate_outline", boom)
    did = _new_draft(client, auth)
    assert _post(client, auth(9), f"/authoring/drafts/{did}/outline").status_code == 502


def test_nao_implementado_501(client, auth, monkeypatch):
    def boom(*a, **k):
        raise NotImplementedError
    monkeypatch.setattr(authoring, "generate_outline", boom)
    did = _new_draft(client, auth)
    assert _post(client, auth(9), f"/authoring/drafts/{did}/outline").status_code == 501


def test_rate_limit_de_geracao(client, auth):
    did = _new_draft(client, auth)
    codes = [_post(client, auth(9), f"/authoring/drafts/{did}/outline").status_code for _ in range(31)]
    assert codes[:30] == [200] * 30 and codes[30] == 429


# ------------------------------------------------------------------- publicação
def test_publicar_cria_ova_conteudo_questoes_e_recursos(client, auth):
    did, base = _ready_draft(client, auth, translate=True)
    _post(client, auth(9), base + "/media/search")
    media = client.get(base, headers=auth(9)).get_json()["package"]["media"]
    media[0]["accepted"] = True
    assert _put(client, auth(9), base + "/media", {"media": media}).status_code == 200
    r = _post(client, auth(9), base + "/publish", {"quiz_gate_perc": 0})
    assert r.status_code == 200, r.data
    ova_id = r.get_json()["ova_id"]
    assert r.get_json()["draft"]["status"] == "publicado"

    ova = OVAs.get_by_id(ova_id)
    assert (ova.content_source, ova.link, ova.num_interactions, ova.quiz_gate_perc) == ("db", "", 2, 0)
    # OVA 1 do seed (position nulo) conta pelo id: o novo entra depois dele.
    assert ova.created_by == 9 and ova.position == 2 and ova.ova_name_en == "Lateral limits"
    new_comp = Competencies.get(Competencies.competency_description == "Calcular limites laterais")
    assert new_comp.competency_description_en == "Compute lateral limits"
    assert OvaContent.select().where(OvaContent.ova_id == ova_id).count() == 2
    qs = list(Questions.select().where(Questions.ova_id == ova_id).order_by(Questions.question_id))
    assert len(qs) == 6
    assert qs[0].alternatives_en == {"alternatives": ["A", "B", "C", "D"]}
    assert qs[0].statement_en == "Question 0?"
    res = list(Resources.select().where(Resources.ova_id == ova_id))
    textos = [x for x in res if x.resource_type == "texto"]
    assert len(textos) == 2 and {x.resource_title for x in textos} == {"Limites", "Resumo"}
    video = [x for x in res if x.resource_type == "video"][0]
    assert video.media_type == "youtube" and video.competency_id_id == 1


def test_get_content_pt_en_e_fallback(client, auth):
    did, base = _ready_draft(client, auth, translate=False)
    ova_id = _post(client, auth(9), base + "/publish", {"quiz_gate_perc": 0}).get_json()["ova_id"]
    pt = client.get(f"/ova/{ova_id}/content", headers=auth(1)).get_json()
    assert pt["title"] == "Limites laterais" and pt["sections"][0]["id"] == "limites"
    en = client.get(f"/ova/{ova_id}/content?lang=en", headers=auth(1)).get_json()
    assert en["title"] == "Limites laterais" and en["lang"] == "pt"  # sem EN: cai no PT
    # OVA de seed (HTML) e inexistente: 404; sem token: 401
    assert client.get("/ova/1/content", headers=auth(1)).status_code == 404
    assert client.get(f"/ova/{ova_id}/content").status_code == 401


def test_get_content_en_traduzido(client, auth):
    did, base = _ready_draft(client, auth, translate=True)
    ova_id = _post(client, auth(9), base + "/publish").get_json()["ova_id"]
    en = client.get(f"/ova/{ova_id}/content?lang=en", headers=auth(1)).get_json()
    assert en["lang"] == "en" and en["title"] == "Lateral limits" and en["sections"][0]["heading"] == "Limits"


def test_publicar_duas_vezes_nao_duplica(client, auth):
    did, base = _ready_draft(client, auth)
    first = _post(client, auth(9), base + "/publish", {"quiz_gate_perc": 0}).get_json()["ova_id"]
    second = _post(client, auth(9), base + "/publish").get_json()["ova_id"]
    assert first == second
    assert OVAs.select().count() == 2  # seed + 1
    assert Questions.select().where(Questions.ova_id == first).count() == 6
    assert OvaDraft.get_by_id(did).published_ova_id == first
    # depois de publicado não edita mais
    r = _put(client, auth(9), base + "/sections/limites", {"blocks": [{"kind": "paragraph", "text": "x"}]})
    assert r.status_code == 409


def test_publicar_com_cobertura_insuficiente_422(client, auth):
    did, base = _ready_draft(client, auth)
    _put(client, auth(9), base + "/questions", {"questions": _questions()[:4]})
    r = _post(client, auth(9), base + "/publish")
    assert r.status_code == 422 and r.get_json()["details"]
    # rollback: rascunho segue editável e nada foi criado
    assert OvaDraft.get_by_id(did).status == "rascunho"
    assert OVAs.select().count() == 1


def test_publicar_sem_secoes_geradas_422(client, auth):
    did = _new_draft(client, auth)
    base = f"/authoring/drafts/{did}"
    _put(client, auth(9), base + "/outline", {"outline": _outline(), "approve": True})
    r = _post(client, auth(9), base + "/publish")
    assert r.status_code == 422


def test_quiz_gate_invalido_422(client, auth):
    did, base = _ready_draft(client, auth)
    assert _post(client, auth(9), base + "/publish", {"quiz_gate_perc": 150}).status_code == 422


def test_aluno_ve_ova_publicado_e_busca_questoes(client, auth):
    did, base = _ready_draft(client, auth)
    ova_id = _post(client, auth(9), base + "/publish", {"quiz_gate_perc": 0}).get_json()["ova_id"]
    me = json.loads(client.get("/student/me", headers=auth(1)).data)
    by_id = {o["ova_id"]: o for o in me["ovas"]}
    assert by_id[ova_id]["content_source"] == "db"
    assert "content_source" not in by_id[1]
    r = _post(client, auth(1), "/question/ova", {"ova_id": ova_id})
    assert r.status_code == 200
    assert len(json.loads(r.data)) > 0
    listing = json.loads(client.get("/ova/subject/1", headers=auth(1)).data)
    assert [o["ova_id"] for o in listing] == [1, ova_id]  # o novo módulo entra depois dos antigos
    assert listing[1]["content_source"] == "db"


def test_gate_padrao_70_bloqueia_quiz(client, auth):
    did, base = _ready_draft(client, auth)
    ova_id = _post(client, auth(9), base + "/publish").get_json()["ova_id"]
    assert OVAs.get_by_id(ova_id).quiz_gate_perc == 70
    assert _post(client, auth(1), "/question/ova", {"ova_id": ova_id}).status_code == 403
