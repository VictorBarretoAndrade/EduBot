"""Edição do plano de aula de um rascunho (PUT /authoring/drafts/<id>/plan)."""
import json

from edubot.data.models.ova_draft import OvaDraft
from edubot.data.models.students import Students

# Reaproveita fixtures autouse (gerador falso) e helpers da suíte de autoria.
from tests.test_ova_authoring_api import (  # noqa: F401
    PLAN, _new_draft, _post, _put, _ready_draft, fake_generator)

NOVO = {"title": "Limites e continuidade", "topics": ["Limites", "Continuidade", "Derivadas"],
        "lesson_date": "2026-05-04"}


def test_edita_plano_e_source_text(client, auth):
    did = _new_draft(client, auth)
    r = _put(client, auth(9), f"/authoring/drafts/{did}/plan",
             {"plan": {**NOVO, "rights_ack": True}, "source_text": "Texto-base"})
    assert r.status_code == 200
    d = r.get_json()
    assert d["plan"]["title"] == "Limites e continuidade"
    assert d["lesson_date"] == "2026-05-04"
    assert d["source_text"] == "Texto-base"
    assert "plan_changed_after_outline" not in d  # sem esboço, nada a avisar
    # source_text ausente mantém o anterior
    r = _put(client, auth(9), f"/authoring/drafts/{did}/plan", {"plan": {**NOVO, "rights_ack": True}})
    assert r.status_code == 200 and r.get_json()["source_text"] == "Texto-base"
    assert client.get(f"/authoring/drafts/{did}", headers=auth(9)).get_json()["plan"]["topics"][2] == "Derivadas"


def test_plano_invalido_422(client, auth):
    did = _new_draft(client, auth)
    url = f"/authoring/drafts/{did}/plan"
    assert _put(client, auth(9), url, {"plan": {"title": "", "topics": []}}).status_code == 422
    assert _put(client, auth(9), url, {"plan": {**NOVO, "lesson_date": "04/05"}}).status_code == 422
    # material sem confirmar direitos
    assert _put(client, auth(9), url, {"plan": NOVO, "source_text": "algo"}).status_code == 422
    # nada foi gravado
    assert client.get(f"/authoring/drafts/{did}", headers=auth(9)).get_json()["plan"] == PLAN


def test_plano_outro_professor_404_e_aluno_403(client, auth):
    Students.create(student_id=10, ra="1010", student_password="x", student_name="Outro Prof",
                    course_id=1, is_admin=False, role="tutor")
    did = _new_draft(client, auth)
    url = f"/authoring/drafts/{did}/plan"
    assert _put(client, auth(10), url, {"plan": NOVO}).status_code == 404
    assert _put(client, auth(1), url, {"plan": NOVO}).status_code == 403
    assert _put(client, auth(9), "/authoring/drafts/9999/plan", {"plan": NOVO}).status_code == 404


def test_plano_bloqueado_em_publicado(client, auth):
    did, base = _ready_draft(client, auth)
    assert _post(client, auth(9), base + "/publish").status_code == 200
    r = _put(client, auth(9), base + "/plan", {"plan": NOVO})
    assert r.status_code == 409


def test_marca_plan_changed_after_outline_liga_e_desliga(client, auth):
    did = _new_draft(client, auth)
    base = f"/authoring/drafts/{did}"
    assert _post(client, auth(9), base + "/outline").status_code == 200
    # mesmo plano: não marca
    r = _put(client, auth(9), base + "/plan", {"plan": PLAN})
    assert r.status_code == 200 and "plan_changed_after_outline" not in r.get_json()
    # plano mudou: marca, e o esboço continua lá
    r = _put(client, auth(9), base + "/plan", {"plan": NOVO})
    d = r.get_json()
    assert d["plan_changed_after_outline"] is True
    assert d["package"]["outline"]["title"] == "Limites laterais"
    assert client.get(base, headers=auth(9)).get_json()["plan_changed_after_outline"] is True
    # gerar o esboço de novo limpa a marca
    d = _post(client, auth(9), base + "/outline").get_json()
    assert "plan_changed_after_outline" not in d
    assert "plan_changed_after_outline" not in client.get(base, headers=auth(9)).get_json()


def test_edicao_concorrente_409(client, auth, monkeypatch):
    did = _new_draft(client, auth)
    base = f"/authoring/drafts/{did}"
    from edubot.api.routes import authoringRoute
    original = authoringRoute._pkg

    def _pkg_com_corrida(draft):
        # outra aba grava entre a leitura e o UPDATE
        OvaDraft.update(updated_at=draft.updated_at.replace(year=2001)).where(
            OvaDraft.draft_id == did).execute()
        return original(draft)

    monkeypatch.setattr(authoringRoute, "_pkg", _pkg_com_corrida)
    r = _put(client, auth(9), base + "/plan", {"plan": NOVO})
    assert r.status_code == 409
    monkeypatch.setattr(authoringRoute, "_pkg", original)
    assert client.get(base, headers=auth(9)).get_json()["plan"] == PLAN
