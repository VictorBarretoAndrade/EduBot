"""Grava e lê o rastreio num MySQL de verdade. Só roda na cópia (Database/fumaca_rastreio.sh).

A suíte usa SQLite: travas de linha, colunas novas e datas do MySQL só aparecem aqui."""
import json
import os
import sys
import uuid
from concurrent.futures import ThreadPoolExecutor

if os.environ.get("DB_NAME") != "ova_ensaio" or os.environ.get("EDUBOT_LLM_PROVIDER") != "mock":
    sys.exit("Só na cópia ova_ensaio e com a IA em mock: use Database/fumaca_rastreio.sh")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from edubot.api.app import app  # noqa: E402
from edubot.api.auth import generate_token, is_staff  # noqa: E402
from edubot.data.models.learning_events import LearningEvents  # noqa: E402
from edubot.data.models.resource_progress import ResourceProgress  # noqa: E402
from edubot.data.models.students import Students  # noqa: E402

falhas = 0


def confere(nome, certo, detalhe=""):
    global falhas
    falhas += not certo
    print("ok  " if certo else "ERRO", nome, "" if certo else str(detalhe)[:300])


def chama(quem, metodo, rota, corpo=None):
    r = getattr(app.test_client(), metodo)(
        rota, headers={"Authorization": f"Bearer {generate_token(quem)}"}, **({"json": corpo} if corpo else {}))
    try:
        return r.status_code, json.loads(r.data)
    except ValueError:
        return r.status_code, r.data


pessoas = list(Students.select().order_by(Students.student_id))
equipe = [s.student_id for s in pessoas if is_staff(s)][:4]
alunos = [s.student_id for s in pessoas if not is_staff(s)]

for a in alunos[:12]:
    for rota in ("/student/me", "/student/me/atividade"):
        codigo, r = chama(a, "get", rota)
        if codigo != 200:
            confere(f"{rota} do aluno {a}", False, (codigo, r))
print("leituras de", min(12, len(alunos)), "alunos feitas")

# Um aluno que enxerga o módulo 1 e ainda não viu o vídeo 2 (o do cronômetro).
ja = {p.__data__["student_id"] for p in ResourceProgress.select().where(ResourceProgress.resource_id == 2)}
aluno = next(a for a in alunos if a not in ja and chama(a, "get", "/ova/1/resources")[0] == 200)
sessao = str(uuid.uuid4())
video = {"resource_id": 2, "session_id": sessao, "media_ref": "yt:pt", "duration_s": 100}
linha = lambda: ResourceProgress.get(ResourceProgress.student_id == aluno, ResourceProgress.resource_id == 2)  # noqa: E731

with ThreadPoolExecutor(8) as varios:
    codigos = list(varios.map(lambda _: chama(aluno, "post", "/progress/resource", {
        **video, "watched_total": 40, "segments": [[0, 40]], "last_position_s": 40})[0], range(8)))
p = linha()
confere("8 envios iguais ao mesmo tempo", codigos == [200] * 8, codigos)
confere("somam uma vez só", (p.watched_seconds, p.coverage_perc, p.completed) == (40, 40, False),
        (p.watched_seconds, p.coverage_perc, p.completed))
chama(aluno, "post", "/progress/resource", {**video, "media_ref": "yt:en", "watched_total": 50, "segments": [[0, 10]]})
p = linha()
confere("versão em inglês não apaga a em português",
        p.media_ref == "yt:pt" and p.coverage_perc == 40 and "yt:en" in (p.other_media or ""), p.other_media)
chama(aluno, "post", "/progress/resource", {**video, "watched_total": 110, "segments": [[40, 100]]})
p = linha()
confere("vídeo inteiro conclui", bool(p.completed) and p.coverage_perc == 100, p.coverage_perc)

lidas = "1" * 95 + "0" * 5
codigo, r = chama(aluno, "post", "/progress/ova", {
    "ova_id": 1, "session_id": sessao, "read_total": 90, "read_with_audio_total": 30, "quiz_total": 12,
    "words": 600, "scroll_bitmap": lidas})
confere("leitura", codigo == 200 and r.get("perc_scrolled") == 95, (codigo, r))
secoes = [{"section_id": s, "section_index": i, "seconds_total": 20, "visits_total": 1, "words": 100}
          for i, s in enumerate("abc")]
with ThreadPoolExecutor(6) as varios:
    codigos = list(varios.map(lambda n: chama(aluno, "post", "/progress/ova-section", {
        "ova_id": 1, "session_id": sessao, "sections": secoes[::-1] if n % 2 else secoes})[0], range(6)))
confere("seções em ordens trocadas, sem travar", codigos == [200] * 6, codigos)

evento = {"id": str(uuid.uuid4()), "verb": "played", "object_type": "resource", "object_id": 2}
for _ in range(2):
    codigo, r = chama(aluno, "post", "/events", {"events": [evento]})
n = LearningEvents.select().where(LearningEvents.client_id == evento["id"]).count()
confere("evento repetido entra uma vez", codigo == 200 and n == 1, (codigo, r, n))

codigo, r = chama(aluno, "get", "/student/me/atividade")
confere("'Onde meu tempo foi'", codigo == 200 and r["totais"]["video"] >= 100 and r["totais"]["leitura"] >= 60,
        (codigo, r if codigo != 200 else r["totais"]))
for e in equipe:
    for rota in ("/tutor/overview", f"/tutor/student/{aluno}/atividade"):
        codigo, r = chama(e, "get", rota)
        confere(f"{rota.replace(str(aluno), '<id>')} da equipe ({codigo})", codigo in (200, 403, 404), r)
print("RESULTADO:", "FALHOU" if falhas else "PASSOU")
sys.exit(bool(falhas))
