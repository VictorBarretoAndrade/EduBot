"""Avatar montado pelo aluno (migration 037)."""
import json

import pytest

from edubot.data.models.students import Students
from edubot.services.avatar import CATALOGO, gravar

AVATAR = {campo: opcoes[-1] for campo, opcoes in CATALOGO.items()}


def manda(client, auth, avatar, aluno=1):
    return client.post("/student/avatar", data=json.dumps({"avatar": avatar}), headers=auth(aluno))


def perfil(client, auth, aluno=1):
    return json.loads(client.get("/student/me", headers=auth(aluno)).data)["estudante"]


def test_sem_avatar_o_perfil_nao_traz_o_campo(client, auth, seeded_db):
    assert "avatar" not in perfil(client, auth)


def test_grava_e_volta_no_perfil_so_de_quem_montou(client, auth, seeded_db):
    resp = manda(client, auth, AVATAR)
    assert resp.status_code == 200
    assert json.loads(resp.data)["avatar"] == AVATAR
    assert perfil(client, auth)["avatar"] == AVATAR
    assert Students.select().where(Students.avatar.is_null(False)).count() == 1


def test_o_dono_vem_do_token_e_campo_de_fora_nao_e_guardado(client, auth, seeded_db):
    resp = client.post("/student/avatar", headers=auth(1),
                       data=json.dumps({"student_id": 2, "avatar": {**AVATAR, "extra": "<script>"}}))
    assert resp.status_code == 200
    assert Students.get_by_id(2).avatar is None
    assert json.loads(Students.get_by_id(1).avatar) == AVATAR


@pytest.mark.parametrize("ruim", [
    "texto", 3, [], {}, False, {**AVATAR, "cabelo": "peruca"}, {**AVATAR, "pele": 1}, {**AVATAR, "olhos": ["azul"]},
    {k: v for k, v in AVATAR.items() if k != "roupa"},
])
def test_avatar_invalido_nao_troca_o_atual(client, auth, seeded_db, ruim):
    manda(client, auth, AVATAR)
    assert manda(client, auth, ruim).status_code == 400
    assert perfil(client, auth)["avatar"] == AVATAR


def test_corpo_sem_avatar_nao_apaga(client, auth, seeded_db):
    manda(client, auth, AVATAR)
    assert client.post("/student/avatar", data="{}", headers=auth(1)).status_code == 400
    assert perfil(client, auth)["avatar"] == AVATAR


def test_null_volta_ao_padrao(client, auth, seeded_db):
    manda(client, auth, AVATAR)
    assert manda(client, auth, None).status_code == 200
    assert "avatar" not in perfil(client, auth)


def test_precisa_de_login(client, seeded_db):
    resp = client.post("/student/avatar", data=json.dumps({"avatar": AVATAR}),
                       headers={"Content-Type": "application/json"})
    assert resp.status_code == 401


@pytest.mark.parametrize("estragado", ["{quebrado", "[]", "3", ""])
def test_texto_estragado_no_banco_nao_derruba_o_perfil(client, auth, seeded_db, estragado):
    Students.update(avatar=estragado).where(Students.student_id == 1).execute()
    assert "avatar" not in perfil(client, auth)


def test_o_maior_avatar_cabe_na_coluna():
    maior = {campo: max(opcoes, key=len) for campo, opcoes in CATALOGO.items()}
    assert len(gravar(maior)) <= Students.avatar.max_length
