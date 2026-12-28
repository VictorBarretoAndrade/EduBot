"""Cadastro pela coordenação (migration 036)."""
import datetime

import pytest

from edubot.api.auth import hash_password, reset_login_throttle
from edubot.data.models.classes import Classes, ClassSubjects
from edubot.data.models.courses import Courses
from edubot.data.models.students import Students
from edubot.services import roster
from tests.test_classes import turmas  # noqa: F401


@pytest.fixture(autouse=True)
def coordenacao(turmas):
    reset_login_throttle()
    Courses.update(is_demo=False).where(Courses.course_id == 1).execute()
    Students.update(role="admin").where(Students.student_id == 9).execute()


def _importa(client, auth, texto, dry_run=True, class_id=1, sid=9):
    return client.post("/roster/import", headers=auth(sid),
                       json={"class_id": class_id, "csv": texto, "dry_run": dry_run})


def _sit(r):
    assert r.status_code == 200, r.data
    return [(x["ra"], x["situacao"]) for x in r.get_json()["linhas"]]


@pytest.mark.parametrize("texto", [
    "Nome;Matrícula\nAna Sá;A1\nBeto;B2\n",
    "\ufeffMATRICULA,nome completo\r\nA1,Ana Sá\r\nB2,Beto\r\n",
    "Ana Sá\tA1\nBeto\tB2",
    "Turma;Nome;RA\nx; Ana  Sá ;A1\n;;\nx;Beto;B2"])
def test_formatos_de_planilha(texto):
    assert [(n, ra) for _, n, ra in roster.parse(texto)] == [("Ana Sá", "A1"), ("Beto", "B2")]


def test_conferir_nao_grava_e_gravar_cria_com_senha_temporaria(client, auth):
    antes = Students.select().count()
    texto = "nome;matricula\nAna Sá;A1\n;A2\nAna Sá;a1\nCaio;tem espaço"
    r = _importa(client, auth, texto)
    assert _sit(r) == [("A1", "novo"), ("A2", "erro"), ("a1", "erro"), ("tem espaço", "erro")]
    assert Students.select().count() == antes
    assert "senha" not in r.get_json()["linhas"][0]

    texto = "nome;matricula\nAna Sá;A1\nBeto;B2"
    linhas = _importa(client, auth, texto, dry_run=False).get_json()["linhas"]
    ana = Students.get(Students.ra == "A1")
    assert (ana.role, ana.class_id, ana.course_id_id, ana.must_change_password) == ("aluno", 1, 1, True)
    assert linhas[0]["senha"] and linhas[0]["senha"] not in ana.student_password
    # repetir a planilha não duplica
    assert _sit(_importa(client, auth, texto, dry_run=False)) == [("A1", "ja_na_turma"), ("B2", "ja_na_turma")]
    assert Students.select().where(Students.ra == "A1").count() == 1


def test_esquecer_dry_run_nao_grava(client, auth):
    r = client.post("/roster/import", headers=auth(9), json={"class_id": 1, "csv": "Ana;A1"})
    assert r.get_json()["gravado"] is False
    assert not Students.select().where(Students.ra == "A1").exists()


def test_muda_de_turma_e_nao_toca_em_outro_curso_nem_na_equipe(client, auth):
    dois = Students.get_by_id(2)
    prof = Students.get_by_id(9)
    Students.create(ra="FORA", student_password="x", student_name="De fora", course_id=2, is_admin=False)
    texto = f"nome;ra\nOutro nome;{dois.ra}\nHacker;{prof.ra}\nX;fora"
    r = _importa(client, auth, texto, dry_run=False).get_json()["linhas"]
    assert [x["situacao"] for x in r] == ["muda_de_turma", "erro", "erro"]
    assert r[0]["detalhe"] == "Produção"
    depois = Students.get_by_id(2)
    assert depois.class_id == 1 and depois.student_name == dois.student_name
    assert depois.student_password == dois.student_password
    assert Students.get_by_id(9).student_password == prof.student_password


def test_primeiro_acesso_obriga_a_trocar_a_senha(client, auth):
    senha = _importa(client, auth, "Ana Sá;A1", dry_run=False).get_json()["linhas"][0]["senha"]
    r = client.post("/login", json={"ra": "a1", "password": senha}).get_json(force=True)
    assert r["must_change_password"] is True
    h = {"Authorization": f"Bearer {r['token']}"}
    bloqueado = client.get("/student/me", headers=h)
    assert bloqueado.status_code == 403
    assert bloqueado.get_json(force=True)["error"] == "password_change_required"

    def troca(atual, nova):
        return client.post("/login/change-password", headers=h, json={"current": atual, "new": nova})
    assert troca("errada", "umasenhaboa").status_code == 400
    assert troca(senha, "curta").status_code == 400
    assert troca(senha, senha).status_code == 400
    assert troca(senha, "umasenhaboa").status_code == 200
    assert client.get("/student/me", headers=h).status_code == 200
    assert client.post("/login", json={"ra": "A1", "password": senha}).status_code == 401
    assert "must_change_password" not in client.post(
        "/login", json={"ra": "A1", "password": "umasenhaboa"}).get_json(force=True)


def test_desativar_derruba_o_acesso_e_a_planilha_traz_de_volta(client, auth):
    ra = Students.get_by_id(1).ra
    Students.update(student_password=hash_password("senha-dele")).where(Students.student_id == 1).execute()
    assert client.get("/student/me", headers=auth(1)).status_code == 200
    assert client.put("/roster/students/1", headers=auth(9), json={"ativo": False}).status_code == 200
    assert client.get("/student/me", headers=auth(1)).status_code == 401
    assert client.post("/login", json={"ra": ra, "password": "senha-dele"}).status_code == 401
    turma = client.get("/tutor/turma?class_id=1&subject_id=1", headers=auth(9)).get_json(force=True)["alunos"]
    assert 1 not in [a["student_id"] for a in turma]
    info = client.get("/roster?class_id=1", headers=auth(9)).get_json()
    assert [d["student_id"] for d in info["desativados"]] == [1]
    assert _sit(_importa(client, auth, f"x;{ra}", dry_run=False)) == [(ra, "reativa")]
    assert client.post("/login", json={"ra": ra, "password": "senha-dele"}).status_code == 200


def test_nome_repetido_nao_entra_pelo_nome(client, auth):
    for n, ra in ((71, "H1"), (72, "H2")):
        Students.create(student_id=n, ra=ra, student_password=hash_password(f"senha-{ra}"),
                        student_name="Homônimo", course_id=1, is_admin=False)
    assert client.post("/login", json={"ra": "Homônimo", "password": "senha-H1"}).status_code == 401
    assert client.post("/login", json={"ra": "H2", "password": "senha-H2"}).status_code == 200


def test_criar_turma(client, auth):
    def cria(**d):
        return client.post("/roster/classes", headers=auth(9), json={"nome": "Nova", "periodo": "2027.1", "materias": [1], **d})
    r = cria()
    assert r.status_code == 201
    cid = r.get_json()["class_id"]
    assert Classes.get_by_id(cid).course_id_id == 1
    assert ClassSubjects.select().where(ClassSubjects.class_id == cid).count() == 1
    assert cria(nome="nova").status_code == 400          # mesmo nome no mesmo período
    assert cria(periodo="2027.2").status_code == 201
    for ruim in ({"nome": " "}, {"materias": []}, {"materias": [999]}, {"materias": "1"}):
        assert cria(**{"nome": "Outra", **ruim}).status_code == 400


def test_so_a_coordenacao(client, auth):
    Students.update(role="tutor", is_admin=False).where(Students.student_id == 9).execute()
    assert client.get("/roster", headers=auth(9)).get_json()["pode_gerir"] is False
    assert _importa(client, auth, "Ana;A1", dry_run=False).status_code == 403
    assert client.post("/roster/classes", headers=auth(9), json={}).status_code == 403
    assert client.put("/roster/students/1", headers=auth(9), json={"ativo": False}).status_code == 403
    assert client.get("/roster", headers=auth(1)).status_code == 403
    assert _importa(client, auth, "Ana;A1", sid=1).status_code == 403


def test_nao_mexe_em_turma_nem_aluno_de_outro_curso(client, auth):
    assert _importa(client, auth, "Ana;A1", class_id=9).status_code == 404
    Students.update(course_id=2).where(Students.student_id == 2).execute()
    assert client.put("/roster/students/2", headers=auth(9), json={"ativo": False}).status_code == 404
    assert Students.get_by_id(2).deactivated_at is None


def test_planilha_ruim(client, auth):
    for texto in ("", "nome;matricula\n", "nome;telefone\nAna;1", "\n".join(f"A{i};{i + 1000}" for i in range(201))):
        assert _importa(client, auth, texto).status_code == 400
    assert _importa(client, auth, None).status_code == 400


def test_na_demonstracao_a_matricula_ganha_prefixo(client, auth):
    """Um visitante da demo não pode ocupar a matrícula de um aluno de verdade."""
    Courses.update(is_demo=True).where(Courses.course_id == 1).execute()
    assert _sit(_importa(client, auth, "Ana;20261234", dry_run=False)) == [("d1-20261234", "novo")]
    assert _sit(_importa(client, auth, "Ana;20261234\nBeto;d1-9")) == [("d1-20261234", "ja_na_turma"), ("d1-9", "novo")]
    assert not Students.select().where(Students.ra == "20261234").exists()


def test_planilha_estranha_nao_derruba(client, auth):
    assert _importa(client, auth, ";;;\n;;").status_code == 400
    assert _sit(_importa(client, auth, "Ana;R1\rBeto;R2")) == [("R1", "novo"), ("R2", "novo")]


def test_senha_temporaria_nao_prende_sem_entrada_por_senha(client, auth, monkeypatch):
    Students.update(must_change_password=True).where(Students.student_id == 1).execute()
    assert client.get("/student/me", headers=auth(1)).status_code == 403
    monkeypatch.setattr("edubot.api.auth.password_login_enabled", lambda: False)
    assert client.get("/student/me", headers=auth(1)).status_code != 403


def test_homonimo_da_demo_nao_trava_a_entrada_por_nome(client, auth):
    from edubot.api.routes.loginRoute import _find_account
    real = Students.get_by_id(1)
    Students.create(ra="d9-1", student_password="x", student_name=real.student_name, course_id=1,
                    is_admin=False, role="aluno", demo_kind="criado")
    assert _find_account(real.student_name).student_id == 1


def test_perfil_diz_quem_tem_senha(client, auth, monkeypatch):
    tem = lambda: client.get("/student/me", headers=auth(1)).get_json(force=True)["estudante"]["tem_senha"]
    assert tem() is True
    Students.update(google_sub="g-1").where(Students.student_id == 1).execute()
    assert tem() is False


def test_na_demo_reconhece_quem_ja_e_do_curso(client, auth):
    """A matrícula gerada pela demonstração (d1234567) não ganha prefixo nem duplica."""
    Courses.update(is_demo=True).where(Courses.course_id == 1).execute()
    ra = Students.get_by_id(1).ra
    assert _sit(_importa(client, auth, f"Outro nome;{ra}"))[0][1] != "novo"


def test_senha_so_de_espacos_nao_vale(client, auth):
    from edubot.api.auth import hash_password
    Students.update(student_password=hash_password("temporaria")).where(Students.student_id == 1).execute()
    r = client.post("/login/change-password", headers=auth(1), json={"current": "temporaria", "new": " " * 9})
    assert r.status_code == 400 and r.get_json(force=True)["error"] == "weak_password"


def test_desativado_sai_da_matriz_e_da_fila(client, auth):
    import datetime

    from edubot.data.models.alerts import Alerts
    from edubot.data.models.competencies import Competencies
    from edubot.data.models.student_mastery import StudentMastery
    now = datetime.datetime.now()
    StudentMastery.insert(student_id=1, competency_id=Competencies.select().first().competency_id, p_mastery=0.5).on_conflict_replace().execute()
    fila = Alerts.create(student_id=1, type="risco_alto", message="x", severity="alta", status="aguardando_aprovacao", created_at=now)
    Alerts.create(student_id=1, type="risco_alto", message="x", severity="alta", created_at=now)
    Alerts.create(student_id=1, type="delete_request", message="x", severity="alta", created_at=now)
    get = lambda url: client.get(url, headers=auth(9)).get_json(force=True)
    na_fila = lambda: [a["alert_id"] for a in get("/tutor/queue")["fila"]]
    na_matriz = lambda: 1 in [m["student_id"] for m in get("/tutor/mastery")["matriz"]]
    avisos = lambda: sorted(a["type"] for a in get("/tutor/alerts")["alertas"] if a["student_id"] == 1)
    assert fila.alert_id in na_fila() and avisos() == ["delete_request", "risco_alto"]
    antes = na_matriz()
    Students.update(deactivated_at=now).where(Students.student_id == 1).execute()
    assert fila.alert_id not in na_fila() and avisos() == ["delete_request"]
    assert antes and not na_matriz()
