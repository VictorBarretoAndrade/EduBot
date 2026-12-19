"""Registro de acessos (migration_029) e a demo que exige login com Google."""
import datetime
import json

import pytest

from edubot.data.models.access_log import AccessLog
from edubot.data.models.classes import Classes, ClassSubjects
from edubot.data.models.ova_progress import OVAProgress
from edubot.data.models.ovas import OVAs
from edubot.data.models.students import Students
from tests.test_demo_google import _bearer, _google_login, _j, google  # noqa: F401


@pytest.fixture()
def owner(client, google, monkeypatch):  # noqa: F811
    """Entra como o dono da aplicação e devolve os headers da sessão."""
    monkeypatch.setenv("EDUBOT_OWNER_EMAILS", "outro@example.com, Dono@Example.com")
    google(sub="999", email="dono@example.com", name="Dona da App")
    return _bearer(_j(_google_login(client))["token"])


def test_google_configurado_exige_login_na_demo(client, google, monkeypatch):  # noqa: F811
    monkeypatch.setenv("EDUBOT_DEMO_SEM_LOGIN", "1")
    assert _j(client.get("/auth/config"))["demo_sem_login"] is False
    assert client.post("/auth/demo", json={}).status_code == 404


def test_login_google_grava_email_e_horario(client, google):  # noqa: F811
    _google_login(client)
    _google_login(client)
    rows = list(AccessLog.select())
    assert [(r.method, r.email) for r in rows] == [("google", "maria@example.com")] * 2


def test_login_com_senha_e_registrado_e_o_errado_nao(client, seeded_db):
    assert client.post("/login", json={"ra": "111", "password": "x"}).status_code == 401
    assert AccessLog.select().count() == 0
    assert client.post("/login", json={"ra": "111", "password": "111"}).status_code == 200
    row = AccessLog.get()
    assert (row.method, row.email, row.student_id_id) == ("senha", None, 1)


def test_sessao_aberta_conta_uma_vez_por_dia(client, google):  # noqa: F811
    coord = _j(_google_login(client))
    aluno = _j(client.post("/demo/switch", headers=_bearer(coord["token"])))
    for token in (coord["token"], aluno["token"]):
        client.get("/student/me", headers=_bearer(token))
    assert AccessLog.select().count() == 1  # o login de hoje já basta

    AccessLog.update(accessed_at=datetime.datetime(2026, 1, 1)).execute()
    for _ in range(2):  # voltou em outro dia, pela visão de aluno: conta para a pessoa
        client.get("/student/me", headers=_bearer(aluno["token"]))
    novo = AccessLog.get(AccessLog.method == "sessao")
    assert AccessLog.select().count() == 2
    assert (novo.student_id_id, novo.email) == (coord["ids"]["student_id"], "maria@example.com")


def test_falha_no_registro_nao_impede_o_login(client, google):  # noqa: F811
    AccessLog.drop_table()
    body = _j(_google_login(client))
    assert client.get("/student/me", headers=_bearer(body["token"])).status_code == 200


def test_so_o_dono_ve_os_acessos(client, google, owner, auth):  # noqa: F811
    google()  # volta a ser a Maria: também é admin da própria demo, e mesmo assim não vê
    maria = _j(_google_login(client))
    for headers in (_bearer(maria["token"]), auth(9)):
        assert client.get("/auth/accesses", headers=headers).status_code == 403
        assert "acessos" not in _j(client.get("/student/me", headers=headers))["features"]
    assert client.get("/auth/accesses").status_code == 401

    assert _j(client.get("/student/me", headers=owner))["features"]["acessos"] is True
    OVAs.create(ova_id=50, ova_name="Novo", subject_id=1, num_interactions=0, link="",
                created_by=maria["ids"]["student_id"], course_id=maria["ids"]["course_id"])
    pessoas = {p["email"]: p for p in _j(client.get("/auth/accesses", headers=owner))["pessoas"]}
    assert set(pessoas) == {"dono@example.com", "maria@example.com", None}
    m = pessoas["maria@example.com"]
    assert (m["nome"], m["conta"], m["acessos"], m["ovas_criados"]) == ("Maria Teste", "google", 1, 1)
    assert m["ultimo_acesso"].endswith("Z")


def test_email_do_dono_fora_de_conta_google_nao_vale(client, google, monkeypatch, auth):  # noqa: F811
    monkeypatch.setenv("EDUBOT_OWNER_EMAILS", "dono@example.com")
    Students.update(email="dono@example.com").where(Students.student_id == 9).execute()
    assert client.get("/auth/accesses", headers=auth(9)).status_code == 403
    Students.update(google_sub="anon:abc").where(Students.student_id == 9).execute()
    assert client.get("/auth/accesses", headers=auth(9)).status_code == 403


def test_perfil_traz_turma_e_quiz_de_cada_modulo(client, auth, seeded_db):
    cls = Classes.create(course_id=1, class_name="Engenharia de Computação",
                         class_name_en="Computer Engineering", term="2024.2")
    ClassSubjects.create(class_id=cls, subject_id=1)
    Students.update(class_id=cls.class_id).where(Students.student_id == 1).execute()
    OVAs.update(quiz_gate_perc=70).execute()

    def perfil(lang="pt"):
        return _j(client.get(f"/student/me?lang={lang}", headers=auth(1)))
    p = perfil()
    assert p["estudante"]["turma"] == {"class_id": cls.class_id, "periodo": "2024.2",
                                       "nome": "Engenharia de Computação"}
    assert perfil("en")["estudante"]["turma"]["nome"] == "Computer Engineering"
    assert p["ovas"][0]["quiz"] == {"respondidas": 0, "acertos": 0,
                                    "leitura_minima": 70, "liberado": False}

    OVAProgress.create(student_id=1, ova_id=1, read_time=60, perc_scrolled=80, completed=False)
    assert "turma" not in _j(client.get("/student/me", headers=auth(2)))["estudante"]
    assert perfil()["ovas"][0]["quiz"]["liberado"] is True


def test_quiz_conta_respondidas_e_acertos_so_do_aluno(client, auth, seeded_db):
    from edubot.data.models.answers import Answers
    from edubot.data.models.attempts import Attempts
    now = datetime.datetime.now()
    for sid, qid, ok in ((1, 1, False), (1, 1, True), (1, 2, False), (2, 2, True)):
        Attempts.create(student_id=sid, question_id=qid, is_correct=ok, attempt_time=now)
    Answers.create(student_id=1, question_id=1)
    Answers.create(student_id=2, question_id=2)
    q = _j(client.get("/student/me", headers=auth(1)))["ovas"][0]["quiz"]
    assert (q["respondidas"], q["acertos"]) == (2, 1)


def test_entrada_por_ra_pode_ser_desligada(client, google, monkeypatch):  # noqa: F811
    monkeypatch.setenv("EDUBOT_LOGIN_RA", "0")
    assert client.post("/login", json={"ra": "111", "password": "111"}).status_code == 403
    assert _j(client.get("/auth/config"))["login_ra"] is False
    assert AccessLog.select().count() == 0
    assert _google_login(client).status_code == 200
