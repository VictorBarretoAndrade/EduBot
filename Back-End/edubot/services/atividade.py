"""Onde o tempo do aluno foi: leitura, vídeo, áudio, atividades e quiz, por módulo.

Só lê o que o rastreio gravou (services/rastreio.py). É a mesma resposta para o aluno, em
"Meu progresso", e para o professor, na ficha do aluno: quem é medido vê a própria medida.
"""
import datetime
import json

from peewee import Case, fn

from edubot.data.models.learning_events import LearningEvents
from edubot.data.models.ova_progress import OVAProgress
from edubot.data.models.ova_section_progress import OVASectionProgress
from edubot.data.models.ovas import OVAs
from edubot.data.models.resource_progress import ResourceProgress
from edubot.data.models.resources import Resources
from edubot.data.models.students import Students
from edubot.data.models.subjects import Subjects
from edubot.data.models.tracking_sessions import TrackingSessions
from edubot.i18n import tr
from edubot.services import rastreio

MAX_SESSOES = 15
FAIXAS_RETENCAO = 20


def _trechos(texto):
    try:
        return json.loads(texto) if texto else []
    except ValueError:
        return []


def _com_fuso(valor):
    """Hora do servidor (sem fuso no banco) em ISO com fuso: o navegador mostra na hora do aluno."""
    if isinstance(valor, str):      # agregação no SQLite devolve texto
        valor = datetime.datetime.fromisoformat(valor)
    return valor.astimezone().isoformat(timespec="seconds") if valor else None


def _segundos_da_midia(r):
    """Tempo com a mídia tocando na frente do aluno. O áudio antigo só tinha seconds_consumed."""
    if r["resource_type"] == "podcast":
        return max(r["watched_seconds"] or 0, r["seconds_consumed"] or 0)
    return r["watched_seconds"] or 0


def atividade_do_aluno(student, lang="pt"):
    sid = student.student_id
    modulos = {}

    def modulo(r):
        return modulos.setdefault(r["ova_id"], {
            "ova_id": r["ova_id"],
            "ova_nome": tr(r["ova_name"], r["ova_name_en"], lang),
            "subject_nome": tr(r["subject_name"], r["subject_name_en"], lang),
            "leitura": {"segundos": 0, "perc": 0, "esperado": None, "efetiva": None, "ritmo": None,
                        "com_audio": 0},
            "atividades_segundos": 0,
            "quiz_segundos": 0,
            "secoes": [],
            "midias": [],
        })

    nomes = (OVAs.ova_id, OVAs.ova_name, OVAs.ova_name_en, Subjects.subject_name, Subjects.subject_name_en)
    com_nomes = lambda q, campo: (q.join(OVAs, on=(campo == OVAs.ova_id))  # noqa: E731
                                  .join(Subjects, on=(OVAs.subject_id == Subjects.subject_id)))

    palavras = {}
    for r in com_nomes(OVAProgress.select(OVAProgress.read_time, OVAProgress.perc_scrolled,
                                          OVAProgress.words, *nomes), OVAProgress.ova_id) \
            .where(OVAProgress.student_id == sid).dicts():
        m = modulo(r)
        m["leitura"].update(segundos=r["read_time"] or 0, perc=r["perc_scrolled"] or 0)
        palavras[r["ova_id"]] = r["words"]

    for r in com_nomes(OVASectionProgress.select(OVASectionProgress, *nomes), OVASectionProgress.ova_id) \
            .where(OVASectionProgress.student_id == sid) \
            .order_by(OVASectionProgress.section_index).dicts():
        modulo(r)["secoes"].append({
            "section_id": r["section_id"],
            "segundos": r["active_seconds"] or 0,
            "esperado": rastreio.segundos_esperados(r["words"]) if r["words"] else None,
            "visitas": r["visits"] or 0,
            "palavras": r["words"],
        })
    for m in modulos.values():
        secoes = [(s["segundos"], s.pop("palavras")) for s in m["secoes"]]
        efetiva = rastreio.leitura_efetiva(secoes, palavras.get(m["ova_id"]))
        m["leitura"].update(efetiva=efetiva, ritmo=rastreio.ritmo(efetiva))
        if palavras.get(m["ova_id"]):
            m["leitura"]["esperado"] = rastreio.segundos_esperados(palavras[m["ova_id"]])

    midias = com_nomes(
        ResourceProgress.select(
            ResourceProgress, Resources.resource_type, Resources.resource_title, Resources.resource_title_en,
            Resources.duration_seconds.alias("duracao_cadastrada"), *nomes)
        .join(Resources, on=(ResourceProgress.resource_id == Resources.resource_id)), Resources.ova_id) \
        .where((ResourceProgress.student_id == sid) &
               (Resources.resource_type.in_(("video", "podcast", "texto")))) \
        .order_by(Resources.resource_id).dicts()
    for r in midias:
        medida = r["coverage_bitmap"] is not None
        modulo(r)["midias"].append({
            "resource_id": r["resource_id"],
            "tipo": r["resource_type"],
            "titulo": tr(r["resource_title"], r["resource_title_en"], lang),
            "segundos": _segundos_da_midia(r),
            "escondido_segundos": r["background_seconds"] or 0,
            "duracao": r["duration_seconds"] or r["duracao_cadastrada"],
            # None = registro antigo, que só sabia a posição alcançada.
            "assistido_perc": (r["coverage_perc"] or 0) if medida else None,
            "trechos": _trechos(r["segments"]),
            "parou_em": r["last_position_seconds"],
            "concluido": bool(r["completed"]),
        })

    T = TrackingSessions
    for r in com_nomes(T.select(T.kind, fn.SUM(T.active_seconds).alias("s"), *nomes), T.object_id) \
            .where((T.student_id == sid) & T.kind.in_((rastreio.ATIVIDADES, rastreio.QUIZ))) \
            .group_by(T.kind, *nomes).dicts():
        modulo(r)["atividades_segundos" if r["kind"] == rastreio.ATIVIDADES else "quiz_segundos"] = int(r["s"] or 0)

    for r in com_nomes(T.select(fn.SUM(T.background_seconds).alias("s"), *nomes), T.object_id) \
            .where((T.student_id == sid) & (T.kind == rastreio.LEITURA)).group_by(*nomes).dicts():
        modulo(r)["leitura"]["com_audio"] = int(r["s"] or 0)

    lista = sorted(modulos.values(), key=lambda m: m["ova_id"])
    de = lambda tipo, campo: sum(x[campo] for m in lista for x in m["midias"] if x["tipo"] == tipo)  # noqa: E731
    return {
        "totais": {
            "leitura": sum(m["leitura"]["segundos"] for m in lista),
            "video": de("video", "segundos"),
            "video_escondido": de("video", "escondido_segundos"),
            "audio": de("podcast", "segundos"),
            "leitura_externa": de("texto", "escondido_segundos"),
            "atividades": sum(m["atividades_segundos"] for m in lista),
            "quiz": sum(m["quiz_segundos"] for m in lista),
        },
        "modulos": lista,
        "sessoes": _sessoes(sid, lang),
    }


def _sessoes(sid, lang):
    """As últimas sessões de estudo: quando começou, quanto tempo ativo e em que módulos."""
    T = TrackingSessions
    base = (T.student_id == sid) & (T.kind != rastreio.SECAO)
    recentes = list(T.select(T.session_id, fn.MIN(T.started_at).alias("inicio"), fn.MAX(T.last_at).alias("fim"),
                             # Lendo com o podcast tocando: o minuto é um só.
                             fn.SUM(Case(None, ((T.kind == rastreio.LEITURA, T.active_seconds - T.background_seconds),),
                                         T.active_seconds)).alias("s"))
                    .where(base).group_by(T.session_id).having(fn.SUM(T.active_seconds) > 0)
                    .order_by(fn.MAX(T.last_at).desc()).limit(MAX_SESSOES).dicts())
    if not recentes:
        return []
    alvos = list(T.select(T.session_id, T.kind, T.object_id)
                 .where(base & T.session_id.in_([r["session_id"] for r in recentes])).tuples())
    do_recurso = dict(Resources.select(Resources.resource_id, Resources.ova_id)
                      .where(Resources.resource_id.in_([o for _, k, o in alvos if k == rastreio.RECURSO] or [0]))
                      .tuples())
    por_sessao = {}
    for sessao, kind, objeto in alvos:
        ova = do_recurso.get(objeto) if kind == rastreio.RECURSO else objeto
        if ova:
            por_sessao.setdefault(sessao, set()).add(ova)
    nomes = {o: tr(n, en, lang) for o, n, en in
             OVAs.select(OVAs.ova_id, OVAs.ova_name, OVAs.ova_name_en)
             .where(OVAs.ova_id.in_({o for ids in por_sessao.values() for o in ids} or {0})).tuples()}
    return [{
        "inicio": _com_fuso(r["inicio"]),
        "fim": _com_fuso(r["fim"]),
        "segundos": int(r["s"] or 0),
        "modulos": [nomes[o] for o in sorted(por_sessao.get(r["session_id"], ())) if o in nomes],
    } for r in recentes if (r["s"] or 0) > 0]


# --- Turma --------------------------------------------------------------------
def videos_da_turma(sids, lang="pt"):
    """Um item por vídeo: quanto foi assistido, onde param e que partes foram vistas.

    Cada vídeo tem a sua duração; médias de segundos entre vídeos diferentes não dizem nada."""
    linhas = (ResourceProgress
              .select(ResourceProgress, Resources.resource_title, Resources.resource_title_en,
                      Resources.duration_seconds.alias("duracao_cadastrada"), OVAs.ova_name, OVAs.ova_name_en)
              .join(Resources, on=(ResourceProgress.resource_id == Resources.resource_id))
              .join(OVAs, on=(Resources.ova_id == OVAs.ova_id))
              .where(ResourceProgress.student_id.in_(sids) & (Resources.resource_type == "video"))
              .dicts())
    falhas = dict(LearningEvents
                  .select(LearningEvents.object_id, fn.COUNT(LearningEvents.student_id.distinct()))
                  .where(LearningEvents.student_id.in_(sids) & (LearningEvents.verb == "failed") &
                         (LearningEvents.object_type == "resource"))
                  .group_by(LearningEvents.object_id).tuples())
    grupos = {}
    for r in linhas:
        if (r["watched_seconds"] or 0) > 0 and r["coverage_bitmap"]:
            grupos.setdefault(r["resource_id"], []).append(r)
    # Vídeo que não abriu para ninguém não tem progresso, e é justo o que precisa aparecer.
    so_falha = set(falhas) - set(grupos)
    nomes_falha = {r["resource_id"]: r for r in
                   Resources.select(Resources.resource_id, Resources.resource_title, Resources.resource_title_en,
                                    OVAs.ova_name, OVAs.ova_name_en)
                   .join(OVAs, on=(Resources.ova_id == OVAs.ova_id))
                   # O evento vem do navegador: só vale para vídeo que estes alunos podem ver.
                   .where(Resources.resource_id.in_(so_falha or {0}) & (Resources.resource_type == "video") &
                          (OVAs.course_id.is_null() | OVAs.course_id.in_(
                              Students.select(Students.course_id).where(Students.student_id.in_(sids)))))
                   .dicts()}

    def item(rid, r, rs):
        n = len(rs)
        paradas = [x["last_position_seconds"] for x in rs
                   if not x["completed"] and x["last_position_seconds"] is not None]
        passo = 100 // FAIXAS_RETENCAO
        return {
            "resource_id": rid,
            "titulo": tr(r["resource_title"], r["resource_title_en"], lang),
            "ova_nome": tr(r["ova_name"], r["ova_name_en"], lang),
            "alunos": n,
            "assistido_perc": round(sum(x["coverage_perc"] or 0 for x in rs) / n) if n else 0,
            "segundos": sum(x["watched_seconds"] or 0 for x in rs),
            "duracao": max((x["duration_seconds"] or x["duracao_cadastrada"] or 0 for x in rs), default=0) or None,
            # Só de quem não terminou: quem viu até o fim não abandonou.
            "param_em": round(sum(paradas) / len(paradas)) if paradas else None,
            "param_alunos": len(paradas),
            # % dos alunos que viram cada vigésimo do vídeo.
            "retencao": [round(100 * sum(x["coverage_bitmap"][i:i + passo].count("1") for x in rs) / (n * passo))
                         for i in range(0, 100, passo)] if n else [],
            "nao_abriu": falhas.get(rid, 0),
        }

    itens = [item(rid, rs[0], rs) for rid, rs in grupos.items()]
    itens += [item(rid, r, []) for rid, r in nomes_falha.items()]
    return sorted(itens, key=lambda v: (-v["nao_abriu"], -v["alunos"], v["resource_id"]))
