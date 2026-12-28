"""Migration 033 — editar, retirar do ar e duplicar um módulo já publicado."""
from edubot.data.models.attempts import Attempts
from edubot.data.models.competencies import Competencies
from edubot.data.models.ova_content import OvaContent
from edubot.data.models.ova_draft import OvaDraft
from edubot.data.models.ovas import OVAs
from edubot.data.models.questions import Questions
from edubot.data.models.resource_progress import ResourceProgress
from edubot.data.models.resources import Resources
from tests.test_ova_authoring_api import (_post, _put, _ready_draft, fake_generator)  # noqa: F401


def _publicado(client, auth):
    did, base = _ready_draft(client, auth)
    ova_id = _post(client, auth(9), base + "/publish", {"quiz_gate_perc": 0}).get_json()["ova_id"]
    return base, did, ova_id


def _no_ar(ova_id):
    return list(Questions.select().where((Questions.ova_id == ova_id) & (Questions.retired == False))
                .order_by(Questions.question_id))


def test_republicar_sem_mudar_nada_nao_duplica_nem_perde_historico(client, auth):
    base, did, ova_id = _publicado(client, auth)
    antes = [q.question_id for q in _no_ar(ova_id)]
    recursos = sorted(r.resource_id for r in Resources.select().where(Resources.ova_id == ova_id))
    comps = Competencies.select().count()
    ResourceProgress.create(student_id=1, resource_id=recursos[0], perc_consumed=50)
    Attempts.create(student_id=1, question_id=antes[0], is_correct=True)

    aberto = _post(client, auth(9), base + "/reopen").get_json()
    assert aberto["status"] == "rascunho" and aberto["editing_published"] is True
    r = _post(client, auth(9), base + "/publish", {"quiz_gate_perc": 0})
    assert r.status_code == 200 and r.get_json()["ova_id"] == ova_id
    assert r.get_json()["draft"]["editing_published"] is False
    assert [q.question_id for q in _no_ar(ova_id)] == antes
    assert sorted(x.resource_id for x in Resources.select().where(Resources.ova_id == ova_id)) == recursos
    assert Competencies.select().count() == comps
    assert ResourceProgress.select().where(ResourceProgress.resource_id == recursos[0]).count() == 1
    assert Attempts.select().where(Attempts.question_id == antes[0]).count() == 1
    assert {c.version for c in OvaContent.select().where(
        (OvaContent.ova_id == ova_id) & (OvaContent.lang == "pt"))} == {1, 2}


def test_enquanto_edita_o_aluno_ve_a_versao_publicada(client, auth):
    base, did, ova_id = _publicado(client, auth)
    aberto = _post(client, auth(9), base + "/reopen").get_json()
    questoes = aberto["package"]["questions"]
    questoes[0]["statement"] = "Enunciado ainda em revisão, que o aluno não pode ver?"
    assert _put(client, auth(9), base + "/questions", {"questions": questoes}).status_code == 200
    assert all("em revisão" not in q.statement for q in _no_ar(ova_id))
    assert client.get(f"/ova/{ova_id}/content", headers=auth(1)).status_code == 200


def test_texto_corrigido_mantem_a_questao_e_gabarito_trocado_vira_outra(client, auth):
    base, did, ova_id = _publicado(client, auth)
    velhas = _no_ar(ova_id)
    Attempts.create(student_id=1, question_id=velhas[1].question_id, is_correct=False)
    questoes = _post(client, auth(9), base + "/reopen").get_json()["package"]["questions"]
    assert [q["question_id"] for q in questoes] == [q.question_id for q in velhas]
    questoes[0]["statement"] = "Enunciado corrigido?"
    questoes[1]["answer"] = "b" if questoes[1]["answer"].lower() != "b" else "c"
    assert _put(client, auth(9), base + "/questions", {"questions": questoes}).status_code == 200
    assert _post(client, auth(9), base + "/publish", {"quiz_gate_perc": 0}).status_code == 200

    agora = _no_ar(ova_id)
    assert len(agora) == len(velhas)
    assert Questions.get_by_id(velhas[0].question_id).statement == "Enunciado corrigido?"
    assert Questions.get_by_id(velhas[1].question_id).retired is True
    assert Attempts.select().where(Attempts.question_id == velhas[1].question_id).count() == 1
    # a questão retirada não aceita mais resposta
    r = client.post("/question/answer", json=[{"question_id": velhas[1].question_id, "answer": "a"}],
                    headers=auth(1))
    assert r.status_code == 400


def test_question_id_de_outro_modulo_e_ignorado(client, auth):
    base, did, ova_id = _publicado(client, auth)
    alheia = Questions.select().where(Questions.ova_id != ova_id).first()
    texto = alheia.statement
    questoes = _post(client, auth(9), base + "/reopen").get_json()["package"]["questions"]
    questoes[0]["question_id"] = alheia.question_id
    _put(client, auth(9), base + "/questions", {"questions": questoes})
    assert _post(client, auth(9), base + "/publish", {"quiz_gate_perc": 0}).status_code == 200
    assert Questions.get_by_id(alheia.question_id).statement == texto


def test_descartar_mudancas_volta_ao_que_esta_no_ar(client, auth):
    base, did, ova_id = _publicado(client, auth)
    original = OvaDraft.get_by_id(did).package_json
    questoes = _post(client, auth(9), base + "/reopen").get_json()["package"]["questions"]
    questoes[0]["statement"] = "Mudança que vou descartar?"
    _put(client, auth(9), base + "/questions", {"questions": questoes})
    dia = OvaDraft.get_by_id(did).lesson_date
    OvaDraft.update(lesson_date="2030-01-01").where(OvaDraft.draft_id == did).execute()
    r = client.delete(base, headers=auth(9))
    assert OvaDraft.get_by_id(did).lesson_date == dia
    assert r.get_json() == {"ok": True, "restored": True}
    draft = OvaDraft.get_by_id(did)
    assert draft.status == "publicado" and draft.package_json == original
    assert draft.published_snapshot is None


def test_fora_do_ar_some_para_o_aluno_e_volta_com_o_historico(client, auth):
    base, did, ova_id = _publicado(client, auth)
    q = _no_ar(ova_id)[0]
    Attempts.create(student_id=1, question_id=q.question_id, is_correct=True)
    assert _put(client, auth(9), base + "/on-air", {"on_air": False}).get_json()["unpublished"] is True
    assert client.get(f"/ova/{ova_id}/content", headers=auth(1)).status_code == 404
    perfil = client.get("/student/me", headers=auth(1)).get_json(force=True)
    assert ova_id not in [o["ova_id"] for o in perfil["ovas"]]
    lista = client.get("/authoring/drafts", headers=auth(9)).get_json()
    assert next(d for d in lista if d["draft_id"] == did)["unpublished"] is True

    assert _put(client, auth(9), base + "/on-air", {"on_air": True}).get_json()["unpublished"] is False
    assert client.get(f"/ova/{ova_id}/content", headers=auth(1)).status_code == 200
    assert Attempts.select().where(Attempts.question_id == q.question_id).count() == 1
    assert OVAs.get_by_id(ova_id).unpublished_at is None


def test_duplicar_cria_rascunho_independente(client, auth):
    base, did, ova_id = _publicado(client, auth)
    r = _post(client, auth(9), base + "/duplicate")
    copia = r.get_json()
    assert r.status_code == 201 and copia["draft_id"] != did
    assert copia["status"] == "rascunho" and copia["published_ova_id"] is None
    assert copia["plan"]["title"].endswith("(cópia)")
    outro = _post(client, auth(9), f"/authoring/drafts/{copia['draft_id']}/publish",
                  {"quiz_gate_perc": 0}).get_json()["ova_id"]
    assert outro != ova_id and len(_no_ar(ova_id)) == len(_no_ar(outro))


def test_so_o_autor_mexe(client, auth):
    base, did, ova_id = _publicado(client, auth)
    for headers, codigo in ((auth(1), 403),):
        assert _post(client, headers, base + "/reopen").status_code == codigo
        assert _put(client, headers, base + "/on-air", {"on_air": False}).status_code == codigo
        assert _post(client, headers, base + "/duplicate").status_code == codigo
    OvaDraft.update(author_id=999).where(OvaDraft.draft_id == did).execute()
    assert _put(client, auth(9), base + "/on-air", {"on_air": False}).status_code == 404
    assert OVAs.get_by_id(ova_id).unpublished_at is None


def test_rascunho_nunca_publicado_nao_reabre(client, auth):
    did, _base = _ready_draft(client, auth)
    assert _post(client, auth(9), f"/authoring/drafts/{did}/reopen").status_code == 409
    assert _put(client, auth(9), f"/authoring/drafts/{did}/on-air", {"on_air": False}).status_code == 409
