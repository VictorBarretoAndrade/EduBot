"""Migration 032: totais por sessão, trechos de mídia, leitura por faixas e "onde o tempo foi"."""
import datetime
import json

import pytest

from edubot.data.models.learning_events import LearningEvents
from edubot.data.models.ova_progress import OVAProgress
from edubot.data.models.ova_section_progress import OVASectionProgress
from edubot.data.models.resource_progress import ResourceProgress
from edubot.data.models.resources import Resources
from edubot.data.models.tracking_sessions import TrackingSessions
from edubot.services import rastreio
from edubot.services.media import bitmap_dos_trechos, une_trechos

S1, S2 = "sessao-0001", "sessao-0002"


@pytest.fixture()
def video(seeded_db):
    return Resources.create(ova_id=1, resource_type="video", resource_title="V", media_type="youtube",
                            resource_url="https://youtu.be/WUvTyaaNkzM", duration_seconds=100).resource_id


def _manda(client, auth, rota, corpo, aluno=1):
    r = client.post(rota, json=corpo, headers=auth(aluno))
    assert r.status_code == 200, r.data
    return json.loads(r.data)


def _rp(rid, aluno=1):
    return ResourceProgress.get((ResourceProgress.student_id == aluno) & (ResourceProgress.resource_id == rid))


def _passou(segundos):
    """Faz de conta que o último envio foi há `segundos` (o servidor apara o impossível)."""
    antes = datetime.datetime.now() - datetime.timedelta(seconds=segundos)
    TrackingSessions.update(started_at=antes, last_at=antes).execute()


# --- vídeo --------------------------------------------------------------------
def test_reenviar_o_mesmo_total_nao_soma_de_novo(client, auth, video):
    corpo = {"resource_id": video, "session_id": S1, "watched_total": 30, "segments": [[0, 30]], "media_ref": "yt:a"}
    for _ in range(3):
        _manda(client, auth, "/progress/resource", corpo)
    _manda(client, auth, "/progress/resource", {**corpo, "watched_total": 50, "segments": [[0, 50]]})
    assert (_rp(video).watched_seconds, _rp(video).coverage_perc) == (50, 50)


def test_total_atrasado_nao_diminui_nem_soma(client, auth, video):
    for total in (50, 20, 50):
        _manda(client, auth, "/progress/resource", {"resource_id": video, "session_id": S1, "watched_total": total})
    assert _rp(video).watched_seconds == 50


def test_duas_sessoes_somam(client, auth, video):
    for s in (S1, S2):
        _manda(client, auth, "/progress/resource", {"resource_id": video, "session_id": s, "watched_total": 40})
    assert _rp(video).watched_seconds == 80


def test_arrastar_ate_o_fim_nao_conclui(client, auth, video):
    _manda(client, auth, "/progress/resource", {
        "resource_id": video, "session_id": S1, "watched_total": 4, "segments": [[0, 2], [98, 100]],
        "last_position_s": 100, "completed": True, "perc_consumed": 100, "media_ref": "yt:a"})
    rp = _rp(video)
    assert not rp.completed and rp.coverage_perc == 4 and rp.perc_consumed == 4


def test_assistir_noventa_por_cento_conclui_em_partes(client, auth, video):
    _manda(client, auth, "/progress/resource", {"resource_id": video, "session_id": S1, "watched_total": 50,
                                                "segments": [[0, 50]], "media_ref": "yt:a"})
    assert not _rp(video).completed
    _manda(client, auth, "/progress/resource", {"resource_id": video, "session_id": S2, "watched_total": 41,
                                                "segments": [[50, 91]], "media_ref": "yt:a"})
    assert _rp(video).completed and json.loads(_rp(video).segments) == [[0, 91]]


def test_cada_versao_do_video_guarda_o_que_foi_visto_dela(client, auth, video):
    base = {"resource_id": video, "session_id": S1}
    _manda(client, auth, "/progress/resource", {**base, "watched_total": 60, "segments": [[0, 60]], "media_ref": "yt:a"})
    # Abriu o outro vídeo sem assistir: nada muda.
    _manda(client, auth, "/progress/resource", {**base, "watched_total": 60, "background_total": 5, "media_ref": "yt:b"})
    assert (_rp(video).coverage_perc, _rp(video).media_ref, _rp(video).background_seconds) == (60, "yt:a", 5)
    _manda(client, auth, "/progress/resource", {**base, "watched_total": 70, "segments": [[90, 100]], "media_ref": "yt:b"})
    rp = _rp(video)
    assert (rp.media_ref, rp.coverage_perc, rp.watched_seconds) == ("yt:a", 60, 70)   # a mais vista
    ova = rp.resource_id.ova_id_id
    recurso = next(r for r in json.loads(client.get(f"/ova/{ova}/resources", headers=auth(1)).data)
                   if r["resource_id"] == video)
    assert recurso["other_media"]["yt:b"]["segments"] == [[90, 100]]
    # Voltou à primeira: soma com o que já tinha visto dela, e conclui.
    _manda(client, auth, "/progress/resource", {**base, "watched_total": 102, "segments": [[60, 92]], "media_ref": "yt:a"})
    rp = _rp(video)
    assert (rp.completed, rp.coverage_perc, json.loads(rp.segments)) == (True, 92, [[0, 92]])


def test_a_versao_mais_vista_assume_as_colunas(client, auth, video):
    base = {"resource_id": video, "session_id": S1}
    for ref, trechos in (("yt:a", [[0, 10]]), ("yt:b", [[0, 30]]), ("yt:a", [[10, 20]])):
        _manda(client, auth, "/progress/resource", {**base, "segments": trechos, "media_ref": ref, "duration_s": 100})
    rp = _rp(video)
    assert (rp.media_ref, rp.coverage_perc) == ("yt:b", 30)
    assert json.loads(rp.other_media)["yt:a"]["segments"] == [[0, 20]]


def test_ler_ouvindo_o_podcast_nao_conta_o_minuto_duas_vezes(client, auth, video):
    ova = Resources.get_by_id(video).ova_id_id
    Resources.update(resource_type="podcast").where(Resources.resource_id == video).execute()
    _manda(client, auth, "/progress/resource", {"resource_id": video, "session_id": S1, "watched_total": 300})
    _manda(client, auth, "/progress/ova", {"ova_id": ova, "session_id": S1, "read_total": 300,
                                           "read_with_audio_total": 240, "perc_scrolled": 50})
    d = json.loads(client.get("/student/me/atividade", headers=auth(1)).data)
    assert d["sessoes"][0]["segundos"] == 360
    m = next(m for m in d["modulos"] if m["ova_id"] == ova)
    assert (m["leitura"]["segundos"], m["leitura"]["com_audio"]) == (300, 240)


def test_tempo_impossivel_e_aparado(client, auth, video):
    base = {"resource_id": video, "session_id": S1}
    _manda(client, auth, "/progress/resource", {**base, "watched_total": 10})
    _manda(client, auth, "/progress/resource", {**base, "watched_total": 50_000})
    assert _rp(video).watched_seconds <= 10 + rastreio.FOLGA_S + 1
    _passou(3600)
    _manda(client, auth, "/progress/resource", {**base, "watched_total": 50_000})
    assert _rp(video).watched_seconds > 3600


def test_front_antigo_continua_valendo(client, auth, video):
    for _ in range(2):
        _manda(client, auth, "/progress/resource", {"resource_id": video, "watched_seconds_delta": 15,
                                                    "coverage_bitmap": "1" * 95})
    assert _rp(video).watched_seconds == 30 and _rp(video).completed


def test_um_aluno_nao_mexe_na_sessao_do_outro(client, auth, video):
    for aluno in (1, 2):
        _manda(client, auth, "/progress/resource", {"resource_id": video, "session_id": S1, "watched_total": 20}, aluno)
    assert _rp(video, 1).watched_seconds == _rp(video, 2).watched_seconds == 20


@pytest.mark.parametrize("ruim", ["x", [["a", 1]], [[5]], [[9, 3]], [[-1, 4]], [None], {"0": 1}])
def test_trecho_malformado_e_ignorado(client, auth, video, ruim):
    _manda(client, auth, "/progress/resource", {"resource_id": video, "session_id": S1, "watched_total": 1, "segments": ruim})
    assert _rp(video).coverage_perc == 0


def test_trechos_e_baldes():
    assert une_trechos([[0, 10], [20, 30]], [[9, 21]]) == [[0, 30]]
    assert bitmap_dos_trechos([[0, 1]], 1200).count("1") == 0       # 1 s de um balde de 12 s
    assert bitmap_dos_trechos([[0, 6]], 1200).count("1") == 1
    assert bitmap_dos_trechos([[0, 9999]], 100) == "1" * 100


# --- leitura --------------------------------------------------------------------
def _leitura():
    return OVAProgress.get((OVAProgress.student_id == 1) & (OVAProgress.ova_id == 1))


def test_apertar_end_nao_marca_o_texto_todo(client, auth):
    r = _manda(client, auth, "/progress/ova", {"ova_id": 1, "session_id": S1, "read_total": 5,
                                               "scroll_bitmap": "1" * 10 + "0" * 80 + "1" * 10})
    assert (r["perc_scrolled"], r["completed"]) == (20, False)
    r = _manda(client, auth, "/progress/ova", {"ova_id": 1, "session_id": S2, "read_total": 60,
                                               "scroll_bitmap": "0" * 10 + "1" * 80 + "0" * 10})
    assert (r["perc_scrolled"], r["completed"]) == (100, True)
    assert _leitura().read_time == 65


def test_quem_ja_tinha_lido_nao_perde(client, auth):
    _manda(client, auth, "/progress/ova", {"ova_id": 1, "seconds_delta": 30, "perc_scrolled": 60})
    r = _manda(client, auth, "/progress/ova", {"ova_id": 1, "session_id": S1, "read_total": 1,
                                               "scroll_bitmap": "0" * 60 + "1" * 10 + "0" * 30})
    assert r["perc_scrolled"] == 70


def test_quiz_e_atividades_nao_entram_na_leitura(client, auth):
    _manda(client, auth, "/progress/ova", {"ova_id": 1, "session_id": S1, "read_total": 10,
                                           "activities_total": 200, "quiz_total": 300})
    assert _leitura().read_time == 10
    d = json.loads(client.get("/student/me/atividade", headers=auth(1)).data)
    assert (d["totais"]["leitura"], d["totais"]["atividades"], d["totais"]["quiz"]) == (10, 200, 300)
    assert d["sessoes"][0]["segundos"] == 510 and d["sessoes"][0]["modulos"]


def test_secao_por_sessao_e_idempotente(client, auth):
    corpo = {"ova_id": 1, "session_id": S1, "sections": [
        {"section_id": "intro", "section_index": 0, "seconds_total": 40, "visits_total": 2, "words": 238}]}
    for _ in range(2):
        _manda(client, auth, "/progress/ova-section", corpo)
    linha = OVASectionProgress.get()
    assert (linha.active_seconds, linha.visits, linha.words) == (40, 2, 238)


def test_folhear_nao_e_ler(client, auth):
    """100% rolado em 12 s de um texto de 4 min: concluído, mas o painel diz que folheou."""
    _manda(client, auth, "/progress/ova", {"ova_id": 1, "session_id": S1, "read_total": 12, "words": 952,
                                           "scroll_bitmap": "1" * 100})
    _manda(client, auth, "/progress/ova-section", {"ova_id": 1, "session_id": S1, "sections": [
        {"section_id": "a", "seconds_total": 12, "visits_total": 1, "words": 238}]})
    d = json.loads(client.get("/tutor/student/1/atividade", headers=auth(9)).data)
    leitura = d["modulos"][0]["leitura"]
    # 12 s de 60 na seção vista, e as outras 3/4 do texto nunca apareceram.
    assert (leitura["esperado"], leitura["efetiva"], leitura["ritmo"]) == (240, 5, "folheou")


def test_demorar_numa_secao_nao_compensa_pular_outra():
    assert rastreio.leitura_efetiva([(1000, 238), (0, 238)]) == 50
    assert rastreio.leitura_efetiva([(10, None)]) is None
    assert [rastreio.ritmo(p) for p in (None, 10, 50, 90)] == [None, "folheou", "parcial", "leu"]


# --- eventos --------------------------------------------------------------------
def test_evento_reenviado_entra_uma_vez(client, auth):
    ev = {"id": "abcdefgh-1", "verb": "played", "object_type": "resource", "object_id": 1}
    for _ in range(2):
        assert _manda(client, auth, "/events", {"events": [ev]}) == {"accepted": 1, "errors": 0}
    assert LearningEvents.select().where(LearningEvents.client_id == "abcdefgh-1").count() == 1


# --- painel do professor -----------------------------------------------------------
def test_atividade_so_para_quem_pode(client, auth):
    assert client.get("/tutor/student/2/atividade", headers=auth(1)).status_code == 403
    assert client.get("/tutor/student/99999/atividade", headers=auth(9)).status_code == 404
    assert client.get("/student/me/atividade").status_code == 401


def test_videos_da_turma(client, auth, video):
    _manda(client, auth, "/progress/resource", {"resource_id": video, "session_id": S1, "watched_total": 100,
                                                "segments": [[0, 100]], "last_position_s": 100}, 1)
    _manda(client, auth, "/progress/resource", {"resource_id": video, "session_id": S2, "watched_total": 20,
                                                "segments": [[0, 20]], "last_position_s": 20}, 2)
    quebrado = Resources.create(ova_id=1, resource_type="video", resource_title="Q", resource_url="x").resource_id
    _manda(client, auth, "/events", {"events": [
        {"id": f"falha-000{i}", "verb": "failed", "object_type": "resource", "object_id": quebrado} for i in (1, 2)]}, 2)
    v = json.loads(client.get("/tutor/overview", headers=auth(9)).data)["video"]
    assert [x["resource_id"] for x in v["videos"]] == [quebrado, video]
    assert v["videos"][0]["nao_abriu"] == 1 and v["videos"][0]["alunos"] == 0
    bom = v["videos"][1]
    # Quem viu até o fim não conta como abandono.
    assert (bom["alunos"], bom["assistido_perc"], bom["param_em"], bom["param_alunos"]) == (2, 60, 20, 1)
    assert bom["retencao"] == [100] * 4 + [50] * 16


def test_perfil_usa_tempo_assistido_e_nao_a_posicao(client, auth, video):
    _manda(client, auth, "/progress/resource", {"resource_id": video, "session_id": S1, "watched_total": 8,
                                                "segments": [[90, 98]], "last_position_s": 98, "seconds_consumed": 98})
    perfil = json.loads(client.get("/student/me", headers=auth(1)).data)
    r = next(r for o in perfil["ovas"] for r in o["recursos"] if r["resource_id"] == video)
    assert r["concluido"] is False and r["segundos_consumidos"] == 8


def test_api_publica_de_midia(client, auth, api_key, video):
    _manda(client, auth, "/progress/resource", {"resource_id": video, "session_id": S1, "watched_total": 20,
                                                "segments": [[0, 20]], "media_ref": "yt:a"})
    r = client.get("/api/v1/tracking/media", headers=api_key("tracking:read"))
    assert r.status_code == 200, r.data
    linha = json.loads(r.data)["data"][0]
    assert (linha["segments"], linha["watched_seconds"], linha["coverage_perc"]) == ([[0, 20]], 20, 20)
    assert "student_id" not in linha


# --- achados da revisão cruzada -----------------------------------------------
def test_sem_trecho_nenhum_o_cliente_nao_conclui_video(client, auth, video):
    _manda(client, auth, "/progress/resource", {"resource_id": video, "session_id": S1, "segments": [],
                                                "watched_total": 0, "perc_consumed": 100, "completed": True})
    assert (_rp(video).completed, _rp(video).perc_consumed) == (False, 0)


def test_pacote_atrasado_nao_corta_o_tempo_que_vem_depois(client, auth, video):
    base = {"resource_id": video, "session_id": S1}
    _manda(client, auth, "/progress/resource", {**base, "watched_total": 15})
    _passou(1530)        # 25 min sem rede
    _manda(client, auth, "/progress/resource", {**base, "watched_total": 30})
    _manda(client, auth, "/progress/resource", {**base, "watched_total": 1530})
    assert _rp(video).watched_seconds == 1530


def test_duracao_da_outra_versao_nao_vale_para_esta(client, auth, video):
    base = {"resource_id": video, "session_id": S1}
    _manda(client, auth, "/progress/resource", {**base, "segments": [[0, 60]], "media_ref": "yt:a", "duration_s": 100})
    _manda(client, auth, "/progress/resource", {**base, "segments": [], "media_ref": "yt:b", "duration_s": 1200})
    assert _rp(video).duration_seconds == 100
    _manda(client, auth, "/progress/resource", {**base, "segments": [[0, 95]], "media_ref": "yt:b"})
    assert not _rp(video).completed     # 95 s de um vídeo cuja duração ninguém informou


def test_numero_gigante_no_corpo_nao_derruba(client, auth, video):
    _manda(client, auth, "/progress/resource", {"resource_id": video, "session_id": S1, "duration_s": 10 ** 400,
                                                "segments": [[0, 10 ** 400], [0, 10]]})
    assert _rp(video).coverage_perc == 10


def test_evento_de_mesmo_id_de_outro_aluno_nao_some(client, auth, seeded_db):
    ev = {"id": "12345678-repetido", "verb": "opened", "object_type": "ova", "object_id": 1}
    for aluno in (1, 1, 9):
        r = client.post("/events", json={"events": [ev]}, headers=auth(aluno))
        assert json.loads(r.data)["accepted"] == 1
    assert LearningEvents.select().where(LearningEvents.client_id == ev["id"]).count() == 2


def test_sessao_so_de_leitura_externa_nao_empurra_as_outras(client, auth, video):
    _manda(client, auth, "/progress/resource", {"resource_id": video, "session_id": S1, "watched_total": 60})
    for i in range(16):
        _manda(client, auth, "/progress/resource", {"resource_id": video, "session_id": f"so-fundo-{i:03}", "background_total": 40})
    d = json.loads(client.get("/student/me/atividade", headers=auth(1)).data)
    assert [s["segundos"] for s in d["sessoes"]] == [60]
