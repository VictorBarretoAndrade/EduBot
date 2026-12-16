"""Saúde das questões (GET /tutor/question-health) e aviso de IA no conteúdo do OVA."""
import json

from edubot.data.models.attempts import Attempts
from edubot.data.models.courses import Courses
from edubot.data.models.learning_events import LearningEvents
from edubot.data.models.offerings import Offerings
from edubot.data.models.ova_content import OvaContent
from edubot.data.models.ova_draft import OvaDraft
from edubot.data.models.ovas import OVAs
from edubot.data.models.questions import Questions
from edubot.data.models.students import Students

_next_sid = [1000]


def _aluno(course_id=1):
    _next_sid[0] += 1
    sid = _next_sid[0]
    Students.create(student_id=sid, ra=f"r{sid}", student_password=f"r{sid}",
                    student_name=f"Aluno {sid}", course_id=course_id,
                    is_admin=False, role="aluno")
    return sid


def _questao(qid, ova_id=1, alts=("x", "y", "z", "w"), answer="a"):
    Questions.create(question_id=qid, statement=f"Enunciado {qid} " + "x" * 200,
                     alternatives={"alternatives": list(alts)}, answer=answer,
                     ova_id=ova_id, competency_id=1)


def _respostas(qid, certas, erradas, escolhas=None, course_id=1):
    """certas/erradas = nº de tentativas; escolhas = letras das alternativas, em ordem
    (primeiro as certas, depois as erradas), gravadas como evento 'answered'."""
    letras = list(escolhas or [])
    for i in range(certas + erradas):
        sid = _aluno(course_id)
        ok = i < certas
        Attempts.create(student_id=sid, question_id=qid, is_correct=ok)
        if letras:
            LearningEvents.create(student_id=sid, verb="answered", object_type="question",
                                  object_id=qid,
                                  context={"correct": ok, "selected": letras[i]})


def _get(client, auth, sid=9, lang=None):
    url = "/tutor/question-health" + (f"?lang={lang}" if lang else "")
    return client.get(url, headers=auth(sid))


def test_aluno_recebe_403(client, auth):
    assert _get(client, auth, sid=1).status_code == 403


def test_facil_demais(client, auth):
    _questao(10)
    _respostas(10, 20, 0)
    r = _get(client, auth)
    assert r.status_code == 200
    qs = json.loads(r.data)["questoes"]
    assert [q["question_id"] for q in qs] == [10]
    q = qs[0]
    assert q["anomalias"] == ["facil_demais"]
    assert q["respostas"] == 20 and q["taxa_acerto"] == 1.0
    assert q["ova_id"] == 1 and q["ova_nome"] == "OVA 1"
    assert len(q["enunciado"]) <= 120
    assert "answer" not in q and "gabarito" not in q


def test_dificil_demais(client, auth):
    _questao(11)
    _respostas(11, 0, 8)
    q = json.loads(_get(client, auth).data)["questoes"][0]
    assert q["anomalias"] == ["dificil_demais"]
    assert q["taxa_acerto"] == 0.0


def test_distrator_morto(client, auth):
    _questao(12)  # gabarito "a"; alternativas b e c nunca escolhidas, d escolhida
    escolhas = ["a"] * 6 + ["d"] * 6
    _respostas(12, 6, 6, escolhas=escolhas)
    q = json.loads(_get(client, auth).data)["questoes"][0]
    assert q["anomalias"] == ["distrator_morto"]
    assert q["alternativas_nunca_escolhidas"] == ["b", "c"]
    assert q["taxa_acerto"] == 0.5


def test_menos_de_5_respostas_nao_aparece(client, auth):
    _questao(13)
    _respostas(13, 4, 0)
    assert json.loads(_get(client, auth).data)["questoes"] == []


def test_questao_normal_nao_aparece(client, auth):
    _questao(14)
    _respostas(14, 6, 6, escolhas=["a"] * 6 + ["b", "c", "d"] * 2)
    assert json.loads(_get(client, auth).data)["questoes"] == []


def test_tutor_de_outro_curso_nao_ve_questao_alheia(client, auth):
    _questao(15)
    _respostas(15, 20, 0)
    Courses.create(course_id=2, course_name="Curso Y")
    Students.create(student_id=50, ra="t50", student_password="t50", student_name="Tutor Y",
                    course_id=2, is_admin=True, role="tutor")
    assert json.loads(_get(client, auth, sid=50).data)["questoes"] == []
    assert len(json.loads(_get(client, auth, sid=9).data)["questoes"]) == 1


def test_ova_de_outro_curso_nao_aparece(client, auth):
    Courses.create(course_id=2, course_name="Curso Y")
    OVAs.create(ova_id=5, ova_name="OVA do Y", subject_id=1, num_interactions=0,
                link="", course_id=2)
    _questao(16, ova_id=5)
    _respostas(16, 20, 0)
    assert json.loads(_get(client, auth, sid=9).data)["questoes"] == []


# --- aviso de IA no conteúdo do OVA ------------------------------------------

def _ova_com_conteudo(ova_id):
    OVAs.create(ova_id=ova_id, ova_name=f"OVA {ova_id}", subject_id=1, num_interactions=0,
                link="", content_source="db")
    OvaContent.create(ova_id=ova_id, lang="pt", version=1,
                      content_json={"title": "T", "heroLabel": None, "intro": None, "sections": []})


def test_conteudo_publicado_pela_autoria_traz_aviso_de_ia(client, auth):
    _ova_com_conteudo(7)
    OvaDraft.create(author_id=9, course_id=1, subject_id=1, plan_json={}, status="publicado",
                    published_ova_id=7)
    data = json.loads(client.get("/ova/7/content", headers=auth(1)).data)
    assert data["generated_with_ai"] is True
    assert data["reviewed_by"] == "Tuto Tutor"
    assert data["title"] == "T"


def test_conteudo_legado_sem_aviso_de_ia(client, auth):
    _ova_com_conteudo(8)
    data = json.loads(client.get("/ova/8/content", headers=auth(1)).data)
    assert "generated_with_ai" not in data
