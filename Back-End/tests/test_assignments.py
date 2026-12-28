"""Atividade com prazo (migration 034)."""
import datetime

import pytest

from edubot.data.models.assignments import Assignments
from edubot.data.models.attempts import Attempts
from edubot.data.models.courses import Courses
from edubot.data.models.ova_progress import OVAProgress
from edubot.data.models.ovas import OVAs
from edubot.data.models.questions import Questions
from edubot.data.models.students import Students
from edubot.services import assignments
from tests.test_classes import turmas  # noqa: F401  (turma 1: matérias 1 e 2; turma 2: só a 2)

HOJE = assignments.today()


def _dia(n):
    return (HOJE + datetime.timedelta(days=n)).isoformat()


def _cria(client, auth, class_id=1, ova_id=1, due=None, **extra):
    return client.post("/tutor/assignments", headers=auth(9),
                       json={"class_id": class_id, "ova_id": ova_id, "due_date": due or _dia(3), **extra})


def _lista(client, auth, class_id=1, subject_id=1):
    r = client.get(f"/tutor/assignments?class_id={class_id}&subject_id={subject_id}", headers=auth(9))
    assert r.status_code == 200, r.data
    return r.get_json()


def _do_aluno(client, auth, sid=1):
    return client.get("/student/assignments", headers=auth(sid)).get_json()["atividades"]


def test_professor_passa_e_so_a_turma_recebe(client, auth, turmas):
    assert _cria(client, auth, note="  Leiam antes da aula.  ").status_code == 201
    [a] = _do_aluno(client, auth, 1)
    assert (a["ova_id"], a["prazo"], a["dias"], a["recado"], a["situacao"]) == (
        1, _dia(3), 3, "Leiam antes da aula.", "nao_comecou")
    assert _do_aluno(client, auth, 2) == []
    dados = _lista(client, auth)
    assert [x["student_id"] for x in dados["atividades"][0]["alunos"]] == [1]
    assert 1 in [m["ova_id"] for m in dados["modulos"]]


def test_feita_exige_leitura_e_uma_questao_certa(client, auth, turmas):
    _cria(client, auth)
    q = Questions.select().where(Questions.ova_id == 1).first()
    agora = datetime.datetime.now()
    OVAProgress.create(student_id=1, ova_id=1, perc_scrolled=95, completed=True, completed_at=agora)
    assert _do_aluno(client, auth)[0]["situacao"] == "fazendo"
    Attempts.create(student_id=1, question_id=q.question_id, is_correct=False)
    assert _do_aluno(client, auth)[0]["situacao"] == "fazendo"
    Attempts.create(student_id=1, question_id=q.question_id, is_correct=True)
    assert _do_aluno(client, auth)[0]["situacao"] == "feita"
    aluno = _lista(client, auth)["atividades"][0]["alunos"][0]
    assert (aluno["leitura"], aluno["respondidas"], aluno["acertos"]) == (95, 1, 1)
    # questão trocada numa edição do módulo: quem já fez não volta a dever
    Questions.update(retired=True).where(Questions.question_id == q.question_id).execute()
    assert _do_aluno(client, auth)[0]["situacao"] == "feita"


@pytest.mark.parametrize("quando,esperado", [(-1, "feita"), (1, "feita_atrasada")])
def test_no_prazo_ou_depois(client, auth, turmas, quando, esperado):
    _cria(client, auth)
    ontem = HOJE - datetime.timedelta(days=1)
    Assignments.update(due_date=ontem).execute()
    limite = assignments.deadline(ontem)
    OVAProgress.create(student_id=1, ova_id=1, perc_scrolled=100, completed=True,
                       completed_at=limite - datetime.timedelta(days=2))
    q = Questions.select().where(Questions.ova_id == 1).first()
    Attempts.create(student_id=1, question_id=q.question_id, is_correct=True,
                    attempt_time=limite + datetime.timedelta(minutes=quando))
    assert _do_aluno(client, auth)[0]["situacao"] == esperado


def test_prazo_vai_ate_o_fim_do_dia_no_brasil():
    # 31/12 termina às 03:00 UTC de 01/01.
    fim = assignments.deadline(datetime.date(2026, 12, 31)).astimezone(datetime.timezone.utc)
    assert (fim.day, fim.hour) == (1, 3)


def test_vencida_sem_fazer(client, auth, turmas):
    _cria(client, auth)
    Assignments.update(due_date=HOJE - datetime.timedelta(days=1)).execute()
    assert _do_aluno(client, auth)[0]["situacao"] == "atrasada"
    assert _lista(client, auth)["atividades"][0]["vencida"] is True


def test_leitura_concluida_grava_o_horario_uma_vez(client, auth, turmas):
    r = client.post("/progress/ova", headers=auth(1), json={"ova_id": 1, "perc_scrolled": 95, "completed": True})
    assert r.status_code == 200, r.data
    primeiro = OVAProgress.get(OVAProgress.student_id == 1, OVAProgress.ova_id == 1).completed_at
    assert primeiro is not None
    client.post("/progress/ova", headers=auth(1), json={"ova_id": 1, "perc_scrolled": 100, "completed": True})
    assert OVAProgress.get(OVAProgress.student_id == 1, OVAProgress.ova_id == 1).completed_at == primeiro


def test_validacoes(client, auth, turmas):
    assert _cria(client, auth, due=_dia(-1)).status_code == 400
    assert _cria(client, auth, due="amanhã").status_code == 400
    assert _cria(client, auth, note="x" * 301).status_code == 400
    assert _cria(client, auth, class_id=9).status_code == 404          # turma de outro curso
    assert _cria(client, auth, class_id=2, ova_id=1).status_code == 400  # turma não cursa a matéria
    assert _cria(client, auth, ova_id=999).status_code == 404
    assert _cria(client, auth).status_code == 201
    assert _cria(client, auth).status_code == 409
    assert Assignments.select().count() == 1


def test_aluno_nao_mexe_e_professor_so_no_seu_curso(client, auth, turmas):
    h = auth(1)
    assert client.get("/tutor/assignments?class_id=1&subject_id=1", headers=h).status_code == 403
    assert client.post("/tutor/assignments", headers=h, json={}).status_code == 403
    assert client.get("/student/assignments").status_code == 401
    de_fora = Assignments.create(course_id=2, class_id=9, ova_id=1, due_date=HOJE,
                                 created_at=datetime.datetime.now())
    url = f"/tutor/assignments/{de_fora.assignment_id}"
    assert client.put(url, headers=auth(9), json={"due_date": _dia(5)}).status_code == 404
    assert client.delete(url, headers=auth(9)).status_code == 404


def test_mudar_prazo_e_tirar(client, auth, turmas):
    aid = _cria(client, auth, note="oi").get_json()["assignment_id"]
    url = f"/tutor/assignments/{aid}"
    assert client.put(url, headers=auth(9), json={"due_date": _dia(10), "note": ""}).status_code == 200
    a = _do_aluno(client, auth)[0]
    assert a["dias"] == 10 and a["recado"] is None
    # atividade vencida: dá para corrigir o recado sem mexer na data
    Assignments.update(due_date=HOJE - datetime.timedelta(days=2)).execute()
    assert client.put(url, headers=auth(9), json={"due_date": _dia(-2), "note": "a"}).status_code == 200
    assert client.delete(url, headers=auth(9)).status_code == 200
    assert _do_aluno(client, auth) == []


def test_modulo_fora_do_ar_some_dos_dois_lados(client, auth, turmas):
    _cria(client, auth)
    OVAs.update(unpublished_at=datetime.datetime.now()).where(OVAs.ova_id == 1).execute()
    assert _do_aluno(client, auth) == []
    assert _lista(client, auth)["atividades"] == []


def test_curso_real_lista_quem_nunca_entrou(client, auth, turmas):
    Courses.update(is_demo=False).where(Courses.course_id == 1).execute()
    Students.create(student_id=77, ra="77", student_name="Nunca Entrou", student_password="x", is_admin=False, course_id=1,
                    role="aluno", class_id=1)
    nomes = [a["nome"] for a in client.get("/tutor/turma?class_id=1&subject_id=1",
                                           headers=auth(9)).get_json(force=True)["alunos"]]
    assert "Nunca Entrou" in nomes
    _cria(client, auth)
    assert "Nunca Entrou" in [x["nome"] for x in _lista(client, auth)["atividades"][0]["alunos"]]
