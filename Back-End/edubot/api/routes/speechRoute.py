# V.1 — Rotas de voz do EduBot (AWS Polly neural + visemas).
#
#   POST /edubot/speak            body: {text, lang}
#     -> {available, audio_url, visemes:[{time_ms, viseme}], cached}
#        available:false quando a síntese real não está disponível (o front
#        cai no Web Speech). O aluno vem do token (@require_auth).
#   GET  /edubot/speech/<key>.mp3 -> serve o mp3 em cache (key = hash sha256,
#        não sensível: é a voz do BOT). Sem auth para o <audio> do navegador
#        conseguir tocar (o <audio src> não manda header Authorization).
from flask import Blueprint, request, send_file, g
from flask_cors import cross_origin
import json
import time
from collections import defaultdict, deque

from edubot.api.auth import require_auth
from edubot.api.http import get_payload
from edubot.services import speech
from edubot.services.consents import has_consent

app_speech = Blueprint("speech", __name__)

# Rate limit simples em memória, por usuário (mesma ideia do _check_rate_limit da
# autoria). Chaves sem chamadas recentes são descartadas a cada checagem.
SPEAK_LIMIT = 20
SPEAK_WINDOW_SECONDS = 60
_speak_calls = defaultdict(deque)


def reset_speak_rate_limit():
    _speak_calls.clear()


def _rate_limited(student_id):
    """True se o usuário estourou o limite na janela (a chamada barrada não conta)."""
    now = time.monotonic()
    cutoff = now - SPEAK_WINDOW_SECONDS
    for key in [k for k, dq in list(_speak_calls.items()) if not dq or dq[-1] < cutoff]:
        del _speak_calls[key]
    calls = _speak_calls[student_id]
    while calls and calls[0] < cutoff:
        calls.popleft()
    if len(calls) >= SPEAK_LIMIT:
        return True
    calls.append(now)
    return False


def _too_many_requests():
    return (json.dumps({"Error": "Muitas requisições em pouco tempo; aguarde um minuto."}),
            429, {"Retry-After": str(SPEAK_WINDOW_SECONDS)})


@app_speech.route("/edubot/speak", methods=["POST"])
@cross_origin()
@require_auth
def speak():
    data = get_payload()
    text = data.get("text") or ""
    if not isinstance(text, str):
        return json.dumps({"Error": "text deve ser texto"}), 400
    if _rate_limited(g.student.student_id):
        return _too_many_requests()
    # Síntese real (Polly, paga) só com consentimento `imagem_voz`; sem ele degrada
    # como "indisponível" e o front usa o Web Speech do navegador.
    if speech.is_available() and not has_consent(g.student, "imagem_voz"):
        return json.dumps({"available": False}), 200
    lang = "en" if data.get("lang") == "en" else "pt"
    # AV.4: persona opcional escolhe a voz (Einstein/Curie têm voz própria).
    persona = data.get("persona")
    result = speech.synthesize(text, lang, persona=persona)
    if result is None:
        # Degradação graciosa: o front usa o Web Speech.
        return json.dumps({"available": False}), 200
    return json.dumps({
        "available": True,
        "audio_url": f"/edubot/speech/{result['key']}.mp3",
        "visemes": result["visemes"],
        "cached": result["cached"],
    }), 200


@app_speech.route("/edubot/speech/<key>.mp3", methods=["GET"])
@cross_origin()
def speech_mp3(key):
    path = speech.cached_mp3_path(key)
    if path is None:
        return json.dumps({"Error": "Áudio não encontrado"}), 404
    resp = send_file(path, mimetype="audio/mpeg", conditional=True)
    # Cache no navegador: a voz de um mesmo texto não muda.
    resp.headers["Cache-Control"] = "public, max-age=86400"
    return resp
