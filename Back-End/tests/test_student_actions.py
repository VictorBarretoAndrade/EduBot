"""Registro da ação com o aluno (migration 035)."""
import datetime

from edubot.data.models.alerts import Alerts
from edubot.data.models.courses import Courses
from edubot.data.models.interventions import Interventions
from edubot.data.models.student_actions import StudentActions
from tests.test_classes import turmas  # noqa: F401

URL = "/tutor/student/1/actions"


def _acoes(client, auth):
    return client.get(URL, headers=auth(9)).get_json(force=True)["acoes"]


def _alerta(**extra):
    return Alerts.create(student_id=1, type="erro_quiz", message="Errou bastante", severity="media",
                         created_at=datetime.datetime.now(), **extra)


def test_mensagem_chega_ao_aluno_e_mostra_quando_viu(client, auth, turmas):
    r = client.post(URL, headers=auth(9), json={"kind": "mensagem", "text": " Senti sua falta. "})
    assert r.status_code == 200
    [a] = _acoes(client, auth)
    assert (a["tipo"], a["texto"], a["visto"]) == ("mensagem", "Senti sua falta.", False)
    assert a["autor"]
    recados = client.get("/edubot/interventions", headers=auth(1)).get_json(force=True)["interventions"]
    [it] = [i for i in recados if i["tipo"] == "mensagem_tutor"]
    assert it["descricao"] == "Senti sua falta."
    client.post("/edubot/intervention/ack", headers=auth(1), json={"intervention_id": it["intervention_id"]})
    assert _acoes(client, auth)[0]["visto"] is True


def test_conversa_fica_so_para_a_equipe(client, auth, turmas):
    client.post(URL, headers=auth(9), json={"kind": "conversa", "text": "Vai retomar segunda", "outcome": "acompanhar"})
    assert Interventions.select().where(Interventions.type == "mensagem_tutor").count() == 0
    [a] = _acoes(client, auth)
    assert (a["resultado"], a["visto"]) == ("acompanhar", None)
    url = f"/tutor/actions/{a['action_id']}"
    assert client.put(url, headers=auth(9), json={"outcome": "resolvido"}).status_code == 200
    assert client.put(url, headers=auth(9), json={"outcome": "resolvido"}).status_code == 200
    assert _acoes(client, auth)[0]["resultado"] == "resolvido"
    assert client.put(url, headers=auth(9), json={"outcome": "x"}).status_code == 400


def test_alerta_tratado_registra_uma_vez(client, auth, turmas):
    a = _alerta()
    for _ in range(2):
        assert client.post("/tutor/alert/ack", headers=auth(9), json={"alert_id": a.alert_id}).status_code == 200
    assert [(x["tipo"], x["texto"]) for x in _acoes(client, auth)] == [("alerta_tratado", "Errou bastante")]


def test_aprovar_e_recusar_ficam_no_historico(client, auth, turmas):
    for rota in ("approve", "reject"):
        a = _alerta(status="aguardando_aprovacao",
                    proposed_action={"type": "intervencao_do_tutor", "mensagem_aluno": rota})
        assert client.post(f"/tutor/queue/{rota}", headers=auth(9), json={"alert_id": a.alert_id}).status_code == 200
    assert {(x["tipo"], x["texto"], x["visto"]) for x in _acoes(client, auth)} == {
        ("recado_aprovado", "approve", False), ("recado_recusado", "reject", None)}


def test_turma_mostra_o_ultimo_contato(client, auth, turmas):
    def linha():
        alunos = client.get("/tutor/turma?class_id=1&subject_id=1", headers=auth(9)).get_json(force=True)["alunos"]
        return next(a for a in alunos if a["student_id"] == 1)
    assert "ultimo_contato" not in linha()
    client.post(URL, headers=auth(9), json={"kind": "conversa", "text": "a"})
    client.post(URL, headers=auth(9), json={"kind": "mensagem", "text": "b"})
    a = _alerta()
    client.post("/tutor/alert/ack", headers=auth(9), json={"alert_id": a.alert_id})
    assert linha()["ultimo_contato"]["tipo"] == "mensagem"      # tratar alerta não é contato


def test_validacao_e_permissao(client, auth, turmas):
    assert client.post(URL, headers=auth(9), json={"kind": "mensagem", "text": "  "}).status_code == 400
    assert client.post(URL, headers=auth(9), json={"kind": "mensagem", "text": "x" * 1001}).status_code == 400
    assert client.post(URL, headers=auth(9), json={"kind": "alerta_tratado", "text": "x"}).status_code == 400
    assert client.get(URL, headers=auth(1)).status_code == 403
    assert client.post(URL, headers=auth(1), json={"kind": "conversa", "text": "x"}).status_code == 403
    # aluno de outro curso
    from edubot.data.models.students import Students
    Students.update(course_id=2).where(Students.student_id == 2).execute()
    outro = StudentActions.create(student_id=2, author_id=9, kind="conversa", note="x",
                                  created_at=datetime.datetime.now())
    assert client.get("/tutor/student/2/actions", headers=auth(9)).status_code == 404
    assert client.post("/tutor/student/2/actions", headers=auth(9), json={"kind": "mensagem", "text": "x"}).status_code == 404
    assert client.put(f"/tutor/actions/{outro.action_id}", headers=auth(9), json={"outcome": "resolvido"}).status_code == 404
