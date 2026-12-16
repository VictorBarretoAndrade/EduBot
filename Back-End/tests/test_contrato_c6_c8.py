"""C6/C7 — idioma na trilha personalizada/coach e retomada de vídeo na trilha."""
import json

from edubot.data.models.personalized_ova import PersonalizedOVA, PersonalizedOVAItem
from edubot.data.models.resource_progress import ResourceProgress
from edubot.data.models.resources import Resources
from edubot.data.models.students import Students


def _j(r):
    return json.loads(r.data.decode())


def test_c6_trilha_personalizada_mock_em_ingles(client, auth):
    r = client.post("/edubot/personalized-ova?lang=en", headers=auth(1))
    assert r.status_code == 201
    body = _j(r)
    assert body["titulo"].startswith("Practice:")
    assert "I put together" in body["mensagem_aluno"]
    # leitura posterior no mesmo idioma
    pid = body["personalized_ova_id"]
    got = _j(client.get(f"/personalized-ova/{pid}?lang=en", headers=auth(1)))
    assert got["titulo"].startswith("Practice:")


def test_c6_trilha_personalizada_mock_em_portugues(client, auth):
    body = _j(client.post("/edubot/personalized-ova", headers=auth(1)))
    assert body["titulo"].startswith("Reforço:")


def test_c6_coach_aceita_lang_e_degrada_no_mock(client, auth):
    # Mock: sem texto de IA (o front usa o texto local, que já respeita o idioma).
    r = client.get("/edubot/coach-message?lang=en", headers=auth(1))
    assert r.status_code == 200 and _j(r) == {"message": None, "ai": False}


def test_c7_trilha_devolve_posicao_do_video(client, auth):
    Resources.create(resource_id=910, ova_id=1, resource_type="video", resource_title="v")
    student = Students.get_by_id(1)
    ResourceProgress.create(student_id=student, resource_id=910,
                            watched_seconds=42, last_position_seconds=37)
    pova = PersonalizedOVA.create(student_id=student, title="T")
    PersonalizedOVAItem.create(personalized_ova_id=pova, item_kind="resource",
                               resource_id=910, position=0)
    got = _j(client.get(f"/personalized-ova/{pova.personalized_ova_id}", headers=auth(1)))
    rec = got["recursos"][0]
    assert rec["watched_seconds"] == 42
    assert rec["last_position_seconds"] == 37


def test_c7_sem_progresso_campos_default(client, auth):
    Resources.create(resource_id=911, ova_id=1, resource_type="video", resource_title="v")
    student = Students.get_by_id(1)
    pova = PersonalizedOVA.create(student_id=student, title="T")
    PersonalizedOVAItem.create(personalized_ova_id=pova, item_kind="resource",
                               resource_id=911, position=0)
    rec = _j(client.get(f"/personalized-ova/{pova.personalized_ova_id}", headers=auth(1)))["recursos"][0]
    assert rec["watched_seconds"] == 0
    assert rec["last_position_seconds"] is None
