# MELHORIA (4.1/4.2) — Persistência do rastreamento de consumo.
#
# Antes destas rotas, read_time/perc_scrolled ficavam apenas no localStorage do
# navegador e as tabelas ova_progress/resource_progress nunca eram escritas.
# Estas rotas fecham o ciclo frontend -> backend -> banco:
#
#   GET  /ova/<id>/resources   -> recursos do OVA + progresso do aluno logado
#   POST /progress/ova         -> upsert de leitura/scroll/conclusão do OVA
#   POST /progress/resource    -> upsert de consumo de um recurso (vídeo/podcast/atividade)
#
# Todas exigem o token emitido no login (@require_auth) — o aluno é resolvido
# do token (g.student), nunca do payload, para impedir escrita em nome de outro.

import logging
from flask import Blueprint, request, g
from edubot.api.http import get_payload
from peewee import PeeweeException
import json
import datetime

from edubot.data.models.ovas import OVAs
from edubot.data.models.resources import Resources
from edubot.data.models.ova_progress import OVAProgress
from edubot.data.models.ova_section_progress import OVASectionProgress
from edubot.data.models.resource_progress import ResourceProgress

from edubot.api.auth import require_auth
from edubot.api.http import get_lang
from edubot.i18n import tr
from edubot.services.proactivity import trigger_evaluation
from edubot.services.events import emit as emit_event
from edubot.services import rastreio
from edubot.services.media import (COVERAGE_COMPLETED_PERC, bitmap_dos_trechos, guarda_midia, merge_bitmap,
                                   normaliza_duracao, outras_midias, une_trechos)
from edubot.services.reinforcement import suggest_for_ova
from edubot.services.ova_content import ova_visible_to
from edubot.data.models.base import db
import math

app_progress = Blueprint("progress", __name__)

# Tetos plausíveis por sincronização (o front manda um delta a cada ~15 s).
MAX_SECONDS_DELTA = 600
MIN_PLAYBACK_RATE, MAX_PLAYBACK_RATE = 0.25, 4.0


def _bad_request(msg):
    return json.dumps({"Error": msg}), 400


def _scoped_ova(ova_id):
    """Devolve (ova, resposta_de_erro). Inexistente -> 400 (contrato histórico);
    existente mas fora do escopo do usuário (outro curso/demo) -> 404."""
    ova = OVAs.get_or_none(OVAs.ova_id == ova_id) if (
        isinstance(ova_id, int) and not isinstance(ova_id, bool)) else None
    if ova is None:
        return None, (json.dumps({"Error": "Unknown ova_id"}), 400)
    if not ova_visible_to(g.student, ova):
        return None, (json.dumps({"Error": "OVA não encontrado"}), 404)
    return ova, None


def rastreio_da_midia(rp):
    """Campos da migration 032 que o player usa para continuar de onde parou."""
    try:
        trechos = json.loads(rp.segments) if rp and rp.segments else None
    except ValueError:
        trechos = None
    return {"segments": trechos, "media_ref": rp.media_ref if rp else None,
            "other_media": outras_midias(rp.other_media) if rp else {}}


# Lists every resource of an OVA along with the logged student's progress.
# The frontend uses this to render the media section (video/audio players).
@app_progress.route("/ova/<int:ova_id>/resources", methods=["GET"])
@require_auth
def ova_resources(ova_id):
    try:
        # Fora do escopo do aluno (outro curso/demo) -> 404, sem revelar existência.
        if not ova_visible_to(g.student, OVAs.get_or_none(OVAs.ova_id == ova_id)):
            return json.dumps({"Error": "OVA não encontrado"}), 404
        lang = get_lang()
        resource_list = []
        for resource in Resources.select().where(Resources.ova_id == ova_id):
            rp = ResourceProgress.get_or_none(
                (ResourceProgress.student_id == g.student) &
                (ResourceProgress.resource_id == resource.resource_id))
            resource_list.append({
                "resource_id": resource.resource_id,
                "resource_type": resource.resource_type,
                "resource_title": tr(resource.resource_title, resource.resource_title_en, lang),
                "resource_url": tr(resource.resource_url, resource.resource_url_en, lang),
                "media_type": resource.media_type,
                # A duração que o player viu vale mais que a cadastrada (a versão em inglês é outra).
                "duration_seconds": (rp and rp.duration_seconds) or resource.duration_seconds,
                "perc_consumed": rp.perc_consumed if rp else 0,
                "seconds_consumed": rp.seconds_consumed if rp else 0,
                "completed": bool(rp.completed) if rp else False,
                # Fase 1: consumo real. O player usa `coverage_bitmap` para
                # retomar a cobertura já conquistada (sem recontar) e
                # `last_position_seconds` para oferecer "continuar de onde parou".
                "watched_seconds": rp.watched_seconds if rp else 0,
                "coverage_perc": rp.coverage_perc if rp else 0,
                "coverage_bitmap": (rp.coverage_bitmap if rp else None),
                "last_position_seconds": (rp.last_position_seconds if rp else None),
                **rastreio_da_midia(rp)
            })
        return json.dumps(resource_list), 200
    except PeeweeException:
        logging.getLogger(__name__).exception("Erro de banco de dados")
        return json.dumps({"Error": "Erro interno"}), 500


# Upserts the per-OVA reading progress.
#
# CONTRATO ATUAL (migration 032): `session_id` + totais da sessão (`read_total`,
# `activities_total`, `quiz_total`); ver services/rastreio.py. O que segue abaixo é o
# contrato anterior, ainda aceito para abas abertas antes do deploy.
#
# CONTRATO A1 — tempo de leitura por DELTA, acumulado no servidor:
#   seconds_delta : segundos lidos DESDE o último sync (o servidor SOMA).
# O front envia o delta a cada ~15s e um último no unload. Antes o front
# mandava o tempo ABSOLUTO da sessão e o backend fazia max(): ler 10min hoje e
# 10min amanhã registrava 10min (a maior sessão), não 20 — a métrica central do
# rastreamento era estruturalmente errada.
#
# `read_time` (absoluto) ainda é aceito como caminho legado (leitor jQuery, que
# manda o valor absoluto): sem seconds_delta, cai no max() antigo até o legado
# ser aposentado (Fase 5). perc_scrolled continua sendo marca d'água (max).
@app_progress.route("/progress/ova", methods=["POST"])
@require_auth
def save_ova_progress():
    try:
        data = get_payload()
        if "ova_id" not in data:
            return _bad_request("Campo 'ova_id' é obrigatório")
        ova, err_resp = _scoped_ova(data["ova_id"])
        if err_resp:
            return err_resp

        session_id = data.get("session_id")
        por_sessao = rastreio.sessao_valida(session_id)
        try:
            seconds_delta = data.get("seconds_delta")
            # Teto por sincronização: corta em vez de recusar. Depois de uma queda de
            # rede o front reenvia o delta acumulado; recusar travaria o progresso
            # (e o perc_scrolled que destrava o quiz) pelo resto da sessão.
            seconds_delta = min(MAX_SECONDS_DELTA, max(0, int(seconds_delta))) if seconds_delta is not None else None
            read_time_abs = max(0, int(data.get("read_time", 0) or 0))
            perc_scrolled = max(0, min(100, int(data.get("perc_scrolled", 0) or 0)))
            # Migration 032: total da sessão em cada passo do módulo. Só o passo
            # Conteúdo é leitura; antes o tempo do quiz e das atividades entrava junto.
            totais = {kind: rastreio.inteiro(data.get(campo), rastreio.MAX_SESSAO_S)
                      for kind, campo in ((rastreio.LEITURA, "read_total"),
                                          (rastreio.ATIVIDADES, "activities_total"),
                                          (rastreio.QUIZ, "quiz_total"))}
            # Parte da leitura feita com um podcast tocando: o mesmo minuto está nos dois.
            com_audio = rastreio.inteiro(data.get("read_with_audio_total"), rastreio.MAX_SESSAO_S)
            words = rastreio.inteiro(data.get("words"), 1_000_000) or None
        except (TypeError, ValueError, OverflowError):
            return json.dumps({"Error": "Campos numéricos inválidos"}), 400
        faixas = data.get("scroll_bitmap") if por_sessao else None
        completed = bool(data.get("completed", False)) and not por_sessao

        now = datetime.datetime.now()
        with db.atomic():
            progress, _ = rastreio.pega_ou_cria(
                OVAProgress, {OVAProgress.student_id: g.student.student_id, OVAProgress.ova_id: ova.ova_id},
                {"read_time": 0, "perc_scrolled": 0, "completed": False, "last_access": now})
            was_completed = bool(progress.completed)
            faixas_unidas = progress.scroll_bitmap
            if faixas is not None:
                # Quem leu antes da 032 só tem a marca da rolagem: ela vira o começo do texto.
                antes = progress.scroll_bitmap or "1" * min(100, progress.perc_scrolled or 0)
                faixas_unidas, perc_scrolled = merge_bitmap(antes, faixas)
            completed = completed or max(perc_scrolled, progress.perc_scrolled or 0) >= 90
            updates = {
                OVAProgress.scroll_bitmap: faixas_unidas,
                OVAProgress.words: words or progress.words,
                OVAProgress.perc_scrolled: max(progress.perc_scrolled or 0, perc_scrolled),
                OVAProgress.completed: was_completed or completed,
                OVAProgress.completed_at: progress.completed_at or (
                    now if completed and not was_completed else None),
                OVAProgress.last_access: now,
            }
            if por_sessao:
                for kind, total in totais.items():
                    if not total:
                        continue
                    novos, _, _ = rastreio.aplica_total(
                        g.student.student_id, session_id, kind, ova.ova_id, ativos=total,
                        fundo=com_audio if kind == rastreio.LEITURA else 0, agora=now)
                    if kind == rastreio.LEITURA:
                        updates[OVAProgress.read_time] = rastreio.soma(OVAProgress.read_time, novos)
            elif seconds_delta is not None:
                # Front anterior à 032 (aba aberta desde antes do deploy): soma o delta no banco.
                updates[OVAProgress.read_time] = rastreio.soma(OVAProgress.read_time, seconds_delta)
            else:
                # legado: valor absoluto, nunca retrocede
                updates[OVAProgress.read_time] = max(progress.read_time or 0, read_time_abs)
            (OVAProgress
             .update(updates)
             .where((OVAProgress.student_id == g.student) & (OVAProgress.ova_id == ova))
             .execute())

        # A13 — proatividade por evento: ao CONCLUIR um OVA (transição), o agente
        # reavalia o aluno e pode empurrar o próximo passo (ex.: quiz pendente,
        # trilha mínima) sem esperar clique. Só na transição, não a cada delta,
        # para não repetir a montagem cara do perfil (A9).
        if completed and not was_completed:
            # D.1 — `completed` na transição de conclusão: alimenta a contagem
            # por verbo e a janela de engajamento do outcome (B.6).
            emit_event(g.student, "completed", "ova", ova.ova_id,
                       perc=perc_scrolled)
            trigger_evaluation(g.student, lang=get_lang(), trigger_type="ova_completed")
            # Fase 4 — gatilho 2 do reforço: avalia as competências DESTE OVA
            # (não a mais fraca global), para o reforço ser sobre o que o aluno
            # acabou de estudar. Best-effort, já isolado dentro do serviço.
            suggest_for_ova(g.student.student_id, ova.ova_id)
            # G.1 (Plano 2) — concluir um módulo é esforço: concede XP (1x por
            # OVA/dia). Best-effort, flag-guarded dentro de award.
            try:
                from edubot.services.gamification import award, check_achievements
                award(g.student.student_id, "modulo_concluido", "ova", ova.ova_id)
                check_achievements(g.student.student_id)
            except Exception:
                pass
        # G.3 — ler/estudar conta para a sequência (dia de estudo), independentemente
        # de concluir. Idempotente por dia; best-effort.
        try:
            from edubot.services.gamification import register_daily_activity
            register_daily_activity(g.student.student_id)
        except Exception:
            pass
        return json.dumps({"saved": True, "completed": completed or was_completed,
                           "perc_scrolled": updates[OVAProgress.perc_scrolled]}), 200
    except PeeweeException:
        logging.getLogger(__name__).exception("Erro de banco de dados")
        return json.dumps({"Error": "Erro interno"}), 500


# Upserts the consumption of one resource:
#   video    -> tempo assistido REAL + cobertura da linha do tempo (Fase 1)
#   podcast  -> seconds_consumed (listening time) + perc/completed when known
#   atividade-> completed (checklist button)
#
# CONTRATO NOVO (Plano de Rastreabilidade — Fase 1), todos os campos OPCIONAIS
# (degradação segura: um front antigo continua funcionando com os 3 de sempre):
#   watched_seconds_delta : segundos assistidos DESDE o último sync (o servidor
#                           SOMA, atomicamente — mesmo padrão do read_time).
#   coverage_bitmap       : 100 baldes '0'/'1' ACUMULADOS na sessão; o servidor
#                           faz OR com o salvo e recalcula coverage_perc.
#   last_position_s       : onde o player parou (retomada + ponto de abandono).
#   playback_rate         : velocidade de reprodução corrente.
#
# CONTRATO ATUAL (migration 032): `session_id`, `watched_total`, `background_total`,
# `segments` ([[ini, fim], ...] em segundos), `duration_s` e `media_ref`. O servidor
# une os trechos, deriva deles o bitmap e é ele quem decide a conclusão.
#
# `perc_consumed` continua sendo aceito e guardado como POSIÇÃO máxima (legado):
# quem quer saber consumo de verdade lê coverage_perc/watched_seconds.
@app_progress.route("/progress/resource", methods=["POST"])
@require_auth
def save_resource_progress():
    try:
        data = get_payload()
        if "resource_id" not in data:
            return _bad_request("Campo 'resource_id' é obrigatório")
        resource = Resources.get_or_none(Resources.resource_id == data["resource_id"])
        if resource is None:
            return json.dumps({"Error": "Unknown resource_id"}), 400
        # Recurso de OVA fora do escopo do aluno (outro curso/demo) -> 404.
        if not ova_visible_to(
                g.student, OVAs.get_or_none(OVAs.ova_id == resource.__data__["ova_id"])):
            return json.dumps({"Error": "Recurso não encontrado"}), 404

        session_id = data.get("session_id")
        por_sessao = rastreio.sessao_valida(session_id)
        try:
            perc = max(0, min(100, int(data.get("perc_consumed", 0) or 0)))
            seconds = max(0, int(data.get("seconds_consumed", 0) or 0))
            watched_delta = min(MAX_SECONDS_DELTA, max(0, int(data.get("watched_seconds_delta", 0) or 0)))
            watched_total = rastreio.inteiro(data.get("watched_total"), rastreio.MAX_SESSAO_S)
            background_total = rastreio.inteiro(data.get("background_total"), rastreio.MAX_SESSAO_S)
            last_position = data.get("last_position_s")
            last_position = max(0, int(last_position)) if last_position is not None else None
            playback_rate = data.get("playback_rate")
            playback_rate = float(playback_rate) if playback_rate is not None else None
            if playback_rate is not None and not (
                    math.isfinite(playback_rate)
                    and MIN_PLAYBACK_RATE <= playback_rate <= MAX_PLAYBACK_RATE):
                return _bad_request("playback_rate deve ser um número entre 0.25 e 4.0")
        except (TypeError, ValueError, OverflowError):
            return json.dumps({"Error": "Campos numéricos inválidos"}), 400
        completed = bool(data.get("completed", False))
        media_ref = str(data.get("media_ref") or "")[:64] or None

        now = datetime.datetime.now()
        with db.atomic():
            rp, _ = rastreio.pega_ou_cria(
                ResourceProgress, {ResourceProgress.student_id: g.student.student_id,
                                   ResourceProgress.resource_id: resource.resource_id},
                {"last_access": now})
            # Trechos em segundos só valem para a mídia em que foram medidos: o recurso pode
            # ter outro vídeo em inglês, ou o vídeo pode ter sido trocado.
            try:
                guardados = json.loads(rp.segments) if rp.segments else []
            except ValueError:
                guardados = []
            principal = {"segments": guardados, "bitmap": rp.coverage_bitmap, "perc": rp.coverage_perc or 0,
                         "duration": rp.duration_seconds, "position": rp.last_position_seconds}
            outras = outras_midias(rp.other_media)
            ref = media_ref or rp.media_ref
            desta = principal if rp.media_ref in (None, ref) else outras.get(ref, {})
            # A duração cadastrada é a da versão principal; a da outra só o player sabe.
            duracao = (normaliza_duracao(data.get("duration_s")) or normaliza_duracao(desta.get("duration"))
                       or (normaliza_duracao(resource.duration_seconds) if desta is principal else None))
            trechos = une_trechos(desta.get("segments"), data.get("segments"))
            bitmap_novo = bitmap_dos_trechos(trechos, duracao) or data.get("coverage_bitmap")
            merged_bitmap, coverage_perc = merge_bitmap(desta.get("bitmap"), bitmap_novo)
            if desta is principal or trechos:
                # (Só abrir a outra versão, sem assistir, não registra nada dela.)
                desta = {"segments": trechos, "bitmap": merged_bitmap, "perc": coverage_perc,
                         "duration": round(duracao) if duracao else desta.get("duration"),
                         "position": last_position if last_position is not None else desta.get("position")}
                ref, principal, outras = guarda_midia(rp.media_ref, principal, outras, ref, desta)
            else:
                ref = rp.media_ref
            if resource.resource_type in ("video", "podcast") and (por_sessao or bitmap_novo is not None):
                # Chegar ao fim não é assistir: arrastar a barra até o último segundo dispara
                # "terminou" no player. Com a cobertura medida, é ela que conclui.
                completed = False
                perc = coverage_perc if por_sessao else perc
            completed = completed or coverage_perc >= COVERAGE_COMPLETED_PERC

            updates = {
                ResourceProgress.perc_consumed: max(rp.perc_consumed or 0, perc),
                ResourceProgress.seconds_consumed: max(rp.seconds_consumed or 0, seconds),
                ResourceProgress.completed: bool(rp.completed) or completed,
                ResourceProgress.last_access: now,
                ResourceProgress.media_ref: ref,
                ResourceProgress.coverage_bitmap: principal["bitmap"],
                ResourceProgress.coverage_perc: principal["perc"],
                ResourceProgress.segments: (json.dumps(principal["segments"], separators=(",", ":"))
                                            if principal["segments"] else None),
                ResourceProgress.duration_seconds: principal["duration"],
                ResourceProgress.last_position_seconds: principal["position"],
                ResourceProgress.max_position_seconds: (
                    max(rp.max_position_seconds or 0 if ref == rp.media_ref or rp.media_ref is None else 0,
                        principal["position"]) if principal["position"] is not None else rp.max_position_seconds),
                ResourceProgress.other_media: json.dumps(outras, separators=(",", ":")) if outras else None,
            }
            if por_sessao:
                if watched_total or background_total:
                    novos, fundo, _ = rastreio.aplica_total(
                        g.student.student_id, session_id, rastreio.RECURSO, resource.resource_id,
                        ativos=watched_total, fundo=background_total, agora=now)
                    updates[ResourceProgress.watched_seconds] = rastreio.soma(
                        ResourceProgress.watched_seconds, novos)
                    updates[ResourceProgress.background_seconds] = rastreio.soma(
                        ResourceProgress.background_seconds, fundo)
            elif watched_delta:
                updates[ResourceProgress.watched_seconds] = rastreio.soma(
                    ResourceProgress.watched_seconds, watched_delta)
            if playback_rate is not None:
                updates[ResourceProgress.playback_rate_last] = playback_rate
            (ResourceProgress
             .update(updates)
             .where((ResourceProgress.student_id == g.student) &
                    (ResourceProgress.resource_id == resource))
             .execute())
        return json.dumps("Resource progress saved"), 200
    except PeeweeException:
        logging.getLogger(__name__).exception("Erro de banco de dados")
        return json.dumps({"Error": "Erro interno"}), 500


# Máximo de seções aceitas num lote — um OVA real tem poucas dezenas; o limite
# só evita que um cliente defeituoso mande um payload gigante.
MAX_SECTIONS_PER_BATCH = 60


# Plano de Rastreabilidade — Fase 2: leitura por SEÇÃO do OVA.
#
#   POST /progress/ova-section
#   body: {ova_id, sections: [{section_id, section_index, seconds_delta,
#                              max_scroll_perc, visits_delta}, ...]}
#
# Mesmo contrato de acumulação do /progress/ova (o servidor SOMA os deltas), só
# que por seção — é o que responde "ONDE o aluno travou", e não apenas "quanto
# ele leu". O lote existe porque o leitor sincroniza várias seções de uma vez.
@app_progress.route("/progress/ova-section", methods=["POST"])
@require_auth
def save_ova_section_progress():
    try:
        data = get_payload()
        ova, err_resp = _scoped_ova(data.get("ova_id"))
        if err_resp:
            return err_resp

        sections = data.get("sections")
        if not isinstance(sections, list):
            return json.dumps({"Error": "Campo 'sections' deve ser uma lista"}), 400

        session_id = data.get("session_id")
        por_sessao = rastreio.sessao_valida(session_id)
        now = datetime.datetime.now()
        saved = 0
        # B7: o lote inteiro grava junto ou nada (várias linhas em ova_section_progress).
        # Sempre na mesma ordem: duas abas travando as linhas em ordens diferentes dão deadlock.
        lote = sorted((s for s in sections[:MAX_SECTIONS_PER_BATCH] if isinstance(s, dict)),
                      key=lambda s: str(s.get("section_id") or ""))
        with db.atomic():
            for item in lote:
                section_id = str(item.get("section_id") or "").strip()[:120]
                if not section_id:
                    continue
                try:
                    seconds_delta = min(MAX_SECONDS_DELTA,
                                        max(0, int(item.get("seconds_delta", 0) or 0)))
                    visits_delta = max(0, int(item.get("visits_delta", 0) or 0))
                    seconds_total = rastreio.inteiro(item.get("seconds_total"), rastreio.MAX_SESSAO_S)
                    visits_total = rastreio.inteiro(item.get("visits_total"), rastreio.MAX_VISITAS)
                    words = rastreio.inteiro(item.get("words"), 100_000) or None
                    section_index = max(0, int(item.get("section_index", 0) or 0))
                    scroll_perc = min(100, max(0, int(item.get("max_scroll_perc", 0) or 0)))
                except (TypeError, ValueError, OverflowError):
                    continue  # item ruim não derruba o lote (mesma política de /events)

                S = OVASectionProgress
                row, _ = rastreio.pega_ou_cria(
                    S, {S.student_id: g.student.student_id, S.ova_id: ova.ova_id, S.section_id: section_id},
                    {"section_index": section_index, "last_access": now})
                if por_sessao:
                    seconds_delta, _, visits_delta = rastreio.aplica_total(
                        g.student.student_id, session_id, rastreio.SECAO, ova.ova_id,
                        section_id=section_id, ativos=seconds_total, visitas=visits_total, agora=now)
                # Acumulação NO BANCO: duas abas do mesmo OVA somam em vez de se sobrescrever.
                (S.update({
                    S.active_seconds: rastreio.soma(S.active_seconds, seconds_delta),
                    S.visits: rastreio.soma(S.visits, visits_delta),
                    S.max_scroll_perc: max(row.max_scroll_perc or 0, scroll_perc),
                    S.section_index: section_index,
                    S.words: words or row.words,
                    S.last_access: now,
                 })
                 .where(S.section_progress_id == row.section_progress_id)
                 .execute())
                saved += 1

        return json.dumps({"saved": saved}), 200
    except PeeweeException:
        logging.getLogger(__name__).exception("Erro de banco de dados")
        return json.dumps({"Error": "Erro interno"}), 500
