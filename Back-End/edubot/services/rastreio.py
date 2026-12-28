"""Rastreio por totais de sessão (migration 032).

Antes o navegador mandava DELTAS e o servidor somava. Resposta perdida virava soma
em dobro no reenvio; envio perdido virava tempo que sumia. Aqui o navegador manda o
total acumulado da sessão (`session_id`), e a diferença para o que já estava gravado é
que entra na soma do aluno: reenviar é inofensivo, e o próximo envio cobre o perdido.
É a mesma ideia do lote com identidade do plugin de vídeo do Moodle (mod_supervideo).

O tempo é sempre o que o navegador mediu; o servidor só apara o que é impossível.
"""
import datetime
import re

from peewee import IntegrityError, SqliteDatabase, fn

from edubot.data.models.base import db
from edubot.data.models.tracking_sessions import TrackingSessions

RECURSO, LEITURA, ATIVIDADES, QUIZ, SECAO = "recurso", "leitura", "atividades", "quiz", "secao"

MAX_SESSAO_S = 6 * 3600     # teto de uma sessão só (aba esquecida, cliente com defeito)
FOLGA_S = 600               # quanto a sessão pode andar além do relógio do servidor
MAX_VISITAS = 1000

_SESSAO_OK = re.compile(r"^[A-Za-z0-9_-]{8,64}$")


def sessao_valida(valor):
    return isinstance(valor, str) and bool(_SESSAO_OK.match(valor))


def inteiro(valor, teto):
    """int entre 0 e `teto`. Levanta ValueError/TypeError/OverflowError se não for número."""
    return max(0, min(teto, int(valor or 0)))


def trava(query):
    """SELECT ... FOR UPDATE no MySQL; no SQLite (testes, demo) o banco já serializa."""
    return query if isinstance(db, SqliteDatabase) else query.for_update()


def pega_ou_cria(modelo, chaves, padrao):
    """Linha travada de `modelo` com estas `chaves` ({campo: valor}); cria se faltar.

    Dois primeiros envios simultâneos (duas abas) esbarram no índice único: quem perde a
    corrida lê a linha do outro, em vez de devolver 500 e perder o progresso."""
    cond = None
    for campo, valor in chaves.items():
        cond = (campo == valor) if cond is None else cond & (campo == valor)
    # A primeira leitura não trava: um FOR UPDATE em linha que ainda não existe prende o
    # intervalo do índice no InnoDB, e duas abas estreando juntas dariam deadlock.
    criou = False
    if not modelo.select().where(cond).exists():
        try:
            with db.atomic():
                modelo.create(**{c.name: v for c, v in chaves.items()}, **padrao)
            criou = True
        except IntegrityError:
            pass
    # Relê em vez de usar o objeto do create: há modelos com `IntegerField(primary_key)`
    # em que o Peewee não preenche o id gerado pelo banco.
    return trava(modelo.select().where(cond)).get(), criou


def aplica_total(student_id, session_id, kind, object_id, *, section_id="",
                 ativos=0, fundo=0, visitas=0, agora=None):
    """Grava o total da sessão e devolve quanto é NOVO: (ativos, fundo, visitas).

    Chame dentro de `db.atomic()`, com a linha de progresso já travada: assim a sessão e a
    soma andam juntas."""
    agora = agora or datetime.datetime.now()
    T = TrackingSessions
    # A sessão começou antes deste envio: pelo menos o tempo que ele já traz.
    inicio = agora - datetime.timedelta(seconds=min(MAX_SESSAO_S, max(ativos, fundo)))
    linha, _ = pega_ou_cria(
        T, {T.student_id: student_id, T.session_id: session_id, T.kind: kind,
            T.object_id: object_id, T.section_id: section_id},
        {"started_at": inicio, "last_at": agora})
    # Ninguém estuda mais do que o relógio andou desde o começo da sessão. O que passar é
    # aparado, não recusado: entra nos próximos envios. (Contar do ÚLTIMO envio cortava tempo
    # de verdade quando um pacote atrasado chegava logo antes do total certo.)
    limite = min(MAX_SESSAO_S, max(0, int((agora - linha.started_at).total_seconds()) + FOLGA_S))
    d_ativos = max(0, min(limite, ativos) - linha.active_seconds)
    d_fundo = max(0, min(limite, fundo) - linha.background_seconds)
    d_visitas = max(0, min(MAX_VISITAS, visitas) - linha.visits)
    (T.update({T.active_seconds: linha.active_seconds + d_ativos,
               T.background_seconds: linha.background_seconds + d_fundo,
               T.visits: linha.visits + d_visitas,
               T.last_at: agora})
     .where(T.tracking_session_id == linha.tracking_session_id).execute())
    return d_ativos, d_fundo, d_visitas


def soma(campo, delta):
    """Expressão de soma feita no banco (NULL conta como zero)."""
    return fn.COALESCE(campo, 0) + delta


# --- Leitura: folheou ou leu? -------------------------------------------------
# 238 palavras por minuto: média da leitura silenciosa de adultos (Brysbaert, 2019). É um
# ritmo rápido para texto técnico, então errar aqui é a favor do aluno.
PALAVRAS_POR_MINUTO = 238
FOLHEOU, LEU = 0.3, 0.7


def segundos_esperados(palavras):
    return round((palavras or 0) * 60 / PALAVRAS_POR_MINUTO)


def leitura_efetiva(secoes, palavras_do_modulo=None):
    """% do texto com tempo compatível com leitura. `secoes`: [(segundos, palavras)] do que
    já apareceu na tela; `palavras_do_modulo` faz o que nunca apareceu contar como não lido.

    Cada seção vale até o próprio tempo esperado: demorar muito numa não compensa pular
    outra. None quando não há contagem de palavras (dados antigos)."""
    esperado = obtido = 0
    for segundos, palavras in secoes:
        alvo = segundos_esperados(palavras)
        esperado += alvo
        obtido += min(segundos or 0, alvo)
    esperado = max(esperado, segundos_esperados(palavras_do_modulo)) if esperado else 0
    return round(100 * obtido / esperado) if esperado else None


def ritmo(perc):
    if perc is None:
        return None
    return "folheou" if perc < FOLHEOU * 100 else "leu" if perc >= LEU * 100 else "parcial"
