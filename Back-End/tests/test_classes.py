"""Turmas (migration_028): "Minhas turmas", OVA por matéria e recorte do aluno."""
import pytest

from edubot.api.auth import generate_token
from edubot.data.models.classes import Classes, ClassSubjects
from edubot.data.models.competencies import Competencies
from edubot.data.models.courses import Courses
from edubot.data.models.offerings import Offerings
from edubot.data.models.ovas import OVAs
from edubot.data.models.students import Students
from edubot.data.models.subjects import Subjects
from edubot.services import demo
from edubot.services.gamification import _completed_all_course_ovas
from edubot.services.ova_content import ova_visible_to


def _h(student_id):
    return {"Authorization": "Bearer " + generate_token(student_id)}


@pytest.fixture
def turmas(seeded_db):
    """Curso 1 com 2 matérias; turma 1 cursa as duas, turma 2 só a matéria 2."""
    Subjects.create(subject_id=2, subject_name="Cálculo", subject_name_en="Calculus")
    Offerings.create(course_id=1, subject_id=2)
    Competencies.create(competency_id=50, competency_description="Derivar", subject_id=2)
    OVAs.create(ova_id=50, ova_name="Limites", subject_id=2, num_interactions=0, link="b.html",
                quiz_gate_perc=0)
    Classes.create(class_id=1, course_id=1, class_name="Computação", term="2024.2")
    Classes.create(class_id=2, course_id=1, class_name="Produção", term="2023.1")
    for cid, sid in ((1, 1), (1, 2), (2, 2)):
        ClassSubjects.create(class_id=cid, subject_id=sid)
    Students.update(class_id=1).where(Students.student_id == 1).execute()
    Students.update(class_id=2).where(Students.student_id == 2).execute()
    Courses.update(is_demo=True).where(Courses.course_id == 1).execute()
    Courses.create(course_id=2, course_name="Outro")
    Classes.create(class_id=9, course_id=2, class_name="De fora", term="2024.2")


def _cards(client, sid=9):
    r = client.get("/tutor/classes", headers=_h(sid))
    assert r.status_code == 200
    return r.get_json(force=True)["turmas"]


def test_um_bloco_por_materia_e_turma(client, turmas):
    cards = _cards(client)
    assert [(c["materia"], c["turma"], c["periodo"]) for c in cards] == [
        ("Assunto", "Computação", "2024.2"),
        ("Cálculo", "Computação", "2024.2"),
        ("Cálculo", "Produção", "2023.1")]
    assert all(c["alunos"] == 1 and c["modulos"] == 1 for c in cards)


def test_classes_so_para_staff(client, turmas):
    assert client.get("/tutor/classes", headers=_h(1)).status_code == 403
    assert client.get("/tutor/classes").status_code == 401


def test_curso_sem_turma_mostra_o_curso(client, seeded_db):
    cards = _cards(client)
    assert [(c["class_id"], c["turma"], c["materia"]) for c in cards] == [(0, "Curso X", "Assunto")]


def test_aluno_sem_turma_aparece_em_bloco_proprio(client, turmas):
    Students.update(class_id=None).where(Students.student_id == 1).execute()
    extras = [c for c in _cards(client) if c["class_id"] == 0]
    assert len(extras) == 2 and all(c["alunos"] == 1 for c in extras)
    alunos = client.get("/tutor/turma?class_id=0", headers=_h(9)).get_json(force=True)["alunos"]
    assert [a["student_id"] for a in alunos] == [1]


def test_filtro_por_turma_no_painel(client, turmas):
    h = _h(9)
    alunos = client.get("/tutor/turma?class_id=2&subject_id=2", headers=h).get_json(force=True)["alunos"]
    assert [a["student_id"] for a in alunos] == [2]
    assert client.get("/tutor/turma", headers=h).get_json(force=True)["total"] == 2
    cols = client.get("/tutor/mastery?class_id=2&subject_id=2", headers=h).get_json(force=True)["competencias"]
    assert [c["competency_id"] for c in cols] == [50]


@pytest.mark.parametrize("rota", ["turma", "mastery", "alerts", "queue"])
@pytest.mark.parametrize("ruim", ["9", "999", "abc"])
def test_turma_de_outro_curso_da_404(client, turmas, rota, ruim):
    assert client.get(f"/tutor/{rota}?class_id={ruim}", headers=_h(9)).status_code == 404


def test_materia_de_outro_curso_da_404(client, turmas):
    Subjects.create(subject_id=3, subject_name="De fora")
    assert client.get("/tutor/turma?subject_id=3", headers=_h(9)).status_code == 404
    assert client.post("/tutor/evaluate?class_id=9", headers=_h(9)).status_code == 404


def test_taxa_de_erro_e_so_da_materia_aberta(client, turmas):
    from edubot.data.models.attempts import Attempts
    Attempts.create(student_id=1, question_id=1, is_correct=False)
    h = _h(9)
    na_1 = client.get("/tutor/turma?class_id=1&subject_id=1", headers=h).get_json(force=True)["alunos"][0]
    na_2 = client.get("/tutor/turma?class_id=1&subject_id=2", headers=h).get_json(force=True)["alunos"][0]
    assert na_1["taxa_erro"] == 1.0 and na_2["taxa_erro"] is None
    assert na_1["risco"] == na_2["risco"]


def test_ova_da_materia_chega_so_as_turmas_que_a_cursam(client, turmas):
    """O pedido do Victor: OVA criado para a matéria aparece para todas as turmas dela."""
    novo = {m: OVAs.create(ova_name=f"Novo {m}", subject_id=m, num_interactions=0, link="",
                           content_source="db", course_id=1) for m in (1, 2)}

    def vistos(sid):
        me = client.get("/student/me", headers=_h(sid)).get_json(force=True)
        return {o["ova_id"] for o in me["ovas"]}
    assert {novo[1].ova_id, novo[2].ova_id} <= vistos(1)
    assert vistos(2) == {50, novo[2].ova_id}
    ana, bia, tutor = (Students.get_by_id(i) for i in (1, 2, 9))
    assert ova_visible_to(ana, novo[1]) and ova_visible_to(bia, novo[2])
    assert not ova_visible_to(bia, novo[1])
    assert not ova_visible_to(bia, OVAs.get_by_id(1))      # global de matéria que não cursa
    assert ova_visible_to(tutor, novo[1])


def test_rotas_antigas_respeitam_a_turma(client, turmas):
    h = _h(2)
    assert list(client.get("/ova/course/1", headers=h).get_json(force=True)) == ["Cálculo"]
    assert client.get("/ova/subject/1", headers=h).get_json(force=True) == []
    assert len(client.get("/ova/subject/1").get_json(force=True)) == 1
    assert [s["subject_id"] for s in
            client.get("/course/1/subjects", headers=h).get_json(force=True)] == [2]


def test_concluir_o_curso_conta_so_as_materias_da_turma(turmas):
    from edubot.data.models.ova_progress import OVAProgress
    OVAProgress.create(student_id=2, ova_id=50, read_time=1, perc_scrolled=100, completed=True)
    assert _completed_all_course_ovas(2) is True
    OVAProgress.create(student_id=1, ova_id=50, read_time=1, perc_scrolled=100, completed=True)
    assert _completed_all_course_ovas(1) is False


def test_autoria_informa_as_turmas_da_materia(client, turmas):
    subjects = {s["subject_id"]: s for s in
                client.get("/authoring/subjects", headers=_h(9)).get_json(force=True)}
    assert [c["nome"] for c in subjects[1]["classes"]] == ["Computação"]
    assert [c["class_id"] for c in subjects[2]["classes"]] == [1, 2]


# ------------------------------------------------------------------ workspace DEMO
def _workspace():
    for i in (2, 3):
        Subjects.create(subject_id=i, subject_name=f"Matéria {i}")
        Offerings.create(course_id=1, subject_id=i)
    return demo.get_or_create_workspace("sub-x", None, "Vera", "pt")


def test_demo_nasce_com_turmas(client, seeded_db):
    coord = _workspace()
    cards = _cards(client, coord.student_id)
    assert len(cards) == 7 and len({c["class_id"] for c in cards}) == 3
    assert all(c["alunos"] >= 2 for c in cards)
    teste = demo.switch_target(coord)
    primeira = Classes.select().where(Classes.course_id == coord.course_id).order_by(Classes.class_id).first()
    assert teste.class_id == primeira.class_id


def test_demo_antiga_ganha_turmas_uma_vez_so(client, seeded_db, monkeypatch):
    # Como era antes da migration_028: 4 alunos de exemplo, nenhuma turma.
    with monkeypatch.context() as m:
        m.setattr(demo, "_create_classes", lambda course, coord, now: [
            demo.create_student(coord, nome, profile=perfil, kind=demo.KIND_SAMPLE)
            for nome, perfil in demo.SAMPLE_STUDENTS])
        coord = _workspace()
    course = coord.course_id
    assert not Classes.select().where(Classes.course_id == course).exists()

    assert len(_cards(client, coord.student_id)) == 7
    n = Students.select().where(Students.course_id == course).count()
    assert n == 1 + 1 + 4 + 3 + 2
    assert not Students.select().where((Students.course_id == course) & (Students.role == "aluno") &
                                       Students.class_id.is_null()).exists()
    demo.get_or_create_workspace("sub-x", None, "Vera", "pt")
    assert Students.select().where(Students.course_id == course).count() == n


def test_aluno_criado_entra_na_turma_aberta(client, seeded_db):
    coord = _workspace()
    h = _h(coord.student_id)
    turma = Classes.get((Classes.course_id == coord.course_id) & (Classes.term == "2023.1"))
    r = client.post("/tutor/students", headers=h, json={"nome": "Léo", "class_id": turma.class_id})
    assert r.status_code == 201
    assert Students.get(Students.student_name == "Léo").class_id == turma.class_id
    Classes.create(class_id=900, course_id=1, class_name="De fora", term="x")
    assert client.post("/tutor/students", headers=h,
                       json={"nome": "Z", "class_id": 900}).status_code == 404


def test_cota_padrao_da_demo_permite_varios_ovas(monkeypatch):
    """Regressão: com 30 chamadas/dia por conta, um OVA real (~25) esgotava a cota."""
    from edubot.api.routes.authoringRoute import _demo_limits
    monkeypatch.delenv("EDUBOT_AUTHORING_DEMO_CALLS_PER_AUTHOR_DAY", raising=False)
    monkeypatch.delenv("EDUBOT_AUTHORING_DEMO_CALLS_PER_DAY", raising=False)
    por_conta, por_dia = _demo_limits()
    assert por_conta >= 25 * 8 and por_dia >= por_conta * 4


def test_consumo_conta_os_modulos_que_o_aluno_nao_abriu(client, turmas):
    """Quem leu um de dois módulos leu metade da matéria, não ela toda."""
    from edubot.data.models.ova_progress import OVAProgress
    from edubot.data.models.ovas import OVAs
    base = OVAs.get(OVAs.subject_id == 1)
    OVAs.delete().where((OVAs.subject_id == 1) & (OVAs.ova_id != base.ova_id)).execute()
    OVAs.create(ova_id=901, ova_name="Segundo", subject_id=1, num_interactions=0, link="")
    OVAs.create(ova_id=902, ova_name="De outro curso", subject_id=1, num_interactions=0, link="", course_id=999)
    OVAProgress.delete().where(OVAProgress.student_id == 1).execute()
    OVAProgress.create(student_id=1, ova_id=base.ova_id, perc_scrolled=100)
    aluno = client.get("/tutor/turma?class_id=1&subject_id=1", headers=_h(9)).get_json(force=True)["alunos"][0]
    assert aluno["consumo_percentual"] == 50
