# Import the main libraries
import logging
import os

from flask import Flask, jsonify
from werkzeug.exceptions import HTTPException
from flask_cors import CORS

# Import the API routes
from edubot.api.routes.loginRoute import app_login
from edubot.api.routes.ovaRoute import app_ova
from edubot.api.routes.courseRoute import app_course
from edubot.api.routes.interactionRoute import app_interaction
from edubot.api.routes.studentRoute import app_student
from edubot.api.routes.questionRoute import app_question
# MELHORIA (4.1/4.2/4.3): rastreamento de consumo e agente EduBot
from edubot.api.routes.progressRoute import app_progress
from edubot.api.routes.edubotRoute import app_edubot
# MELHORIA (OVA personalizada): agente de tool-use que monta OVA de reforço
from edubot.api.routes.personalizedOvaRoute import app_personalized_ova
# MELHORIA (Roteiro Cena 4): painel do tutor + central de alertas
from edubot.api.routes.tutorRoute import app_tutor
# ETAPA 3: eventos de aprendizado (D.1) e consentimento/LGPD (D.5)
from edubot.api.routes.eventRoute import app_event
from edubot.api.routes.consentRoute import app_consent
# ETAPA 4: revisão espaçada (D.3)
from edubot.api.routes.reviewRoute import app_review
# ETAPA 5: voz do EduBot (V.1 — Polly + visemas)
from edubot.api.routes.speechRoute import app_speech
# ETAPA 7 (Plano 2): tendência de domínio do aluno (H.1)
from edubot.api.routes.masteryRoute import app_mastery
# ETAPA 8 (Plano 2): gamificação (XP, nível, sequência, conquistas, ranking)
from edubot.api.routes.gamificationRoute import app_gamification
# ETAPA 9 (Plano 2): metas semanais (E.3)
from edubot.api.routes.goalsRoute import app_goals
# INTEGRACAO EXTERNA: API publica /api/v1 para sistemas parceiros (chave + escopo)
from edubot.api.routes.publicApiRoute import app_public_api
# INTEGRACAO EXTERNA: coleta de eventos do edubot-tracker.js (/api/v1/collect)
from edubot.api.routes.collectRoute import app_collect
# Plano 6: cursos externos com certificado (Cisco NetAcad).
from edubot.api.routes.certificateRoute import app_certificate
# Migration 026: login com Google + workspace DEMO (visão aluno/coordenador).
from edubot.api.routes.demoRoute import app_demo
# Geração de OVAs por IA: autoria do professor (rascunho -> publicação).
from edubot.api.routes.authoringRoute import app_authoring
from edubot.api.routes.assignmentRoute import app_assignment
from edubot.api.routes.rosterRoute import app_roster

# Create the Flask app and configure CORS
# A.3: CORS restrito à(s) origem(ns) do frontend por env (antes liberava
# qualquer origem). Default = Apache local do compose; produção define
# EDUBOT_CORS_ORIGINS. "*" ainda é possível explicitamente para dev.
#
# A API publica de parceiros (/api/v1) fica DELIBERADAMENTE fora dessa lista: ela
# e' autenticada por chave de API, e uma chave so' existe em servidor. Se o CORS
# permitisse chamar /api/v1 de um front de terceiro, a chave teria de viajar no
# JavaScript do navegador - ou seja, ficaria publica. A integracao do parceiro e'
# servidor-a-servidor (o PHP dele chama o Flask); CORS nao se aplica.
#
# A unica excecao e' POST /api/v1/collect (collectRoute), que existe justamente
# para ser chamado do navegador: ele abre CORS na propria rota, e a chave dele
# (escopo events:write) e' publica por desenho - so' grava, nunca le.
#
# Nenhuma outra rota usa @cross_origin(): sem argumento ele devolve "*" e anula,
# naquela rota, a lista definida aqui.
app = Flask(__name__)
_DEV_ORIGINS = "http://localhost:8010,http://localhost:5173,http://127.0.0.1:5173"
_proxy_hops = int(os.environ.get("EDUBOT_PROXY_HOPS", "0") or 0)


def cors_origins(configured, proxy_hops):
    """Lista do .env; vazia, só o desenvolvimento local e nunca atrás do proxy (nuvem),
    onde o app e a API têm o mesmo endereço e não precisam de CORS."""
    raw = configured or ("" if proxy_hops > 0 else _DEV_ORIGINS)
    return [o.strip() for o in raw.split(",") if o.strip()]


cors = CORS(app, origins=cors_origins(os.environ.get("EDUBOT_CORS_ORIGINS"), _proxy_hops))

# Teto do corpo da requisição: cabe o maior envio real (certificado em PDF de 5 MB)
# e impede que um corpo gigante esgote a memória do servidor. Acima disso, 413.
app.config["MAX_CONTENT_LENGTH"] = 8 * 1024 * 1024

logger = logging.getLogger("edubot.api")

# Atrás de proxy reverso (Caddy no perfil cloud), request.remote_addr é o IP do
# proxy para TODOS os clientes — os rate-limits por IP virariam globais. Com
# EDUBOT_PROXY_HOPS=N, confia nos N últimos saltos do X-Forwarded-For. Padrão 0
# (acesso direto): sem proxy, o cabeçalho seria forjável pelo cliente.
if _proxy_hops > 0:
    from werkzeug.middleware.proxy_fix import ProxyFix
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=_proxy_hops, x_proto=_proxy_hops)


# O servidor de produção reaproveita as threads: sem fechar a conexão ao fim de cada
# requisição, ela envelheceria aberta até o MySQL a derrubar por inatividade.
# No SQLite em memória (testes) fechar apagaria o banco.
@app.teardown_request
def close_db_connection(_exc):
    from edubot.data.models.base import DB_BACKEND, db
    if DB_BACKEND != "sqlite" and not db.is_closed():
        db.close()


# Error handler global (A10) — respostas de erro coerentes em JSON.
#
# Antes, cada rota capturava só PeeweeException e devolvia 501 (Not Implemented);
# qualquer outro erro (payload malformado, IndexError do envelope [data], etc.)
# virava um 500 sem corpo. Estes handlers garantem que TODA falha volte como
# JSON com o status HTTP correto.
@app.errorhandler(HTTPException)
def handle_http_exception(err):
    return jsonify({"error": err.description, "status": err.code}), err.code


@app.errorhandler(Exception)
def handle_unexpected_exception(err):
    # Erros inesperados: loga o stack trace no servidor, devolve 500 genérico
    # ao cliente (sem vazar detalhes internos).
    logger.exception("Erro não tratado na requisição")
    return jsonify({"error": "Erro interno do servidor", "status": 500}), 500

# Register the API routes as blueprints
app.register_blueprint(app_login)
app.register_blueprint(app_ova)
app.register_blueprint(app_course)
app.register_blueprint(app_interaction)
app.register_blueprint(app_student)
app.register_blueprint(app_question)
app.register_blueprint(app_progress)
app.register_blueprint(app_edubot)
app.register_blueprint(app_personalized_ova)
app.register_blueprint(app_tutor)
app.register_blueprint(app_event)
app.register_blueprint(app_consent)
app.register_blueprint(app_review)
app.register_blueprint(app_speech)
app.register_blueprint(app_mastery)
app.register_blueprint(app_gamification)
app.register_blueprint(app_goals)
app.register_blueprint(app_public_api)
app.register_blueprint(app_collect)
app.register_blueprint(app_certificate)
app.register_blueprint(app_demo)
app.register_blueprint(app_authoring)
app.register_blueprint(app_assignment)
app.register_blueprint(app_roster)

def check_secret(secret, default, proxy_hops):
    """Na nuvem (atrás do proxy) o servidor não sobe com o segredo público: com ele,
    qualquer pessoa assinaria um token válido para qualquer conta."""
    if proxy_hops > 0 and (not secret or secret == default):
        raise SystemExit("EDUBOT_SECRET ausente ou igual ao valor padrão público. "
                         "Defina um valor longo e aleatório no .env.")


# Start the application
if __name__ == "__main__":
    from edubot.api import auth
    check_secret(auth.SECRET, auth._DEFAULT_SECRET, _proxy_hops)

    # Scheduler in-process (A13). Só no processo que serve de fato: sob o
    # reloader do Flask debug, o Werkzeug reexecuta o script num filho com
    # WERKZEUG_RUN_MAIN=true — iniciar só ali evita rodar a varredura duas vezes.
    debug = os.environ.get("EDUBOT_DEBUG", "0").lower() in ("1", "true", "on", "yes")
    if os.environ.get("WERKZEUG_RUN_MAIN") == "true" or not debug:
        from edubot.services.scheduler import start_scheduler
        start_scheduler()

    if debug:
        # O depurador do Werkzeug executa código pelo navegador: só com EDUBOT_DEBUG=1.
        app.run(debug=True, host="0.0.0.0", port=8090)
    else:
        # Um processo só, com threads: os limites por IP e o agendador vivem na memória.
        # clear_untrusted_proxy_headers=False mantém o X-Forwarded-For do Caddy, que só
        # é usado quando EDUBOT_PROXY_HOPS > 0 (ProxyFix acima).
        from waitress import serve
        serve(app, host="0.0.0.0", port=8090, ident=None,
              threads=int(os.environ.get("EDUBOT_HTTP_THREADS") or 64),
              max_request_body_size=app.config["MAX_CONTENT_LENGTH"],
              clear_untrusted_proxy_headers=False)
