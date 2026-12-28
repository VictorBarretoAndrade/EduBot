# MELHORIA (4.2) — Autenticação e contexto do aluno.
#
# O login original apenas devolvia os IDs e o frontend guardava tudo no
# localStorage; nenhuma requisição posterior era autenticada. Este módulo
# completa a autenticação com um token assinado (HMAC-SHA256, stdlib apenas,
# sem dependências novas):
#
#   1. POST /login passa a emitir um token via generate_token(student_id)
#   2. O frontend envia "Authorization: Bearer <token>" em cada requisição
#   3. Rotas protegidas usam o decorator @require_auth, que valida o token e
#      disponibiliza o aluno logado em flask.g.student — o "contexto do aluno"
#      acessível em qualquer ponto da aplicação (inclusive pelo edubot_agent).
#
# O segredo vem da variável de ambiente EDUBOT_SECRET (defina-a em produção;
# o default existe só para desenvolvimento local).
import os

import base64
import hashlib
import hmac
import json
import secrets
import time
from functools import wraps

from flask import request, g

from edubot.data.models.students import Students

_DEFAULT_SECRET = "dev-secret-change-me"
SECRET = os.environ.get("EDUBOT_SECRET", _DEFAULT_SECRET)

# S7: não quebra a inicialização, mas avisa no log sempre que o segredo é o padrão
# público (o default de EDUBOT_DEBUG é "1", então condicionar ao debug calaria o
# aviso justamente numa produção que esqueceu as duas variáveis).
if SECRET == _DEFAULT_SECRET:
    import logging as _logging
    _logging.getLogger("edubot.auth").warning(
        "ATENÇÃO: EDUBOT_SECRET ausente ou igual ao valor padrão público. "
        "Qualquer pessoa pode forjar tokens de login. Defina EDUBOT_SECRET em produção.")
TOKEN_TTL_SECONDS = 7 * 24 * 3600  # 7 days

# ---------------------------------------------------------------------------
# Hash de senha (Fase 4d — A5). Stdlib apenas: PBKDF2-HMAC-SHA256 com salt por
# usuário. Formato armazenado: "pbkdf2_sha256$<iterações>$<salt_hex>$<hash_hex>".
# Senhas legadas (texto plano do seed) são aceitas UMA vez e reescritas como
# hash no próprio login (upgrade-on-login) — ver loginRoute.
# ---------------------------------------------------------------------------
PBKDF2_ITERATIONS = 260_000
_HASH_PREFIX = "pbkdf2_sha256$"


def hash_password(password):
    """Gera o hash PBKDF2 com salt aleatório, pronto para armazenar."""
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode(), bytes.fromhex(salt), PBKDF2_ITERATIONS).hex()
    return f"{_HASH_PREFIX}{PBKDF2_ITERATIONS}${salt}${digest}"


def is_hashed(stored):
    """True se o valor armazenado já é um hash (não texto plano legado)."""
    return bool(stored) and stored.startswith(_HASH_PREFIX)


def verify_password(password, stored):
    """Confere a senha contra o valor armazenado (hash ou texto plano legado)."""
    if not stored:
        return False
    if not is_hashed(stored):
        # Legado (seed): comparação direta; o chamador deve fazer o upgrade.
        # .encode: compare_digest com str só aceita ASCII (TypeError em acentos).
        return hmac.compare_digest(str(password).encode("utf-8"),
                                   str(stored).encode("utf-8"))
    try:
        _, iterations, salt, expected = stored.split("$", 3)
        digest = hashlib.pbkdf2_hmac(
            "sha256", password.encode(), bytes.fromhex(salt), int(iterations)).hex()
        return hmac.compare_digest(digest, expected)
    except (ValueError, TypeError):
        return False


def password_login_enabled():
    """Entrada por RA e senha. EDUBOT_LOGIN_RA=0 desliga: só entra quem usa o Google
    (ou a demo sem login, enquanto o Google não estiver configurado)."""
    return os.environ.get("EDUBOT_LOGIN_RA", "1").lower() not in ("0", "false", "off", "no")


def generate_token(student_id):
    """Builds a signed token: base64(payload).hexdigest(hmac)."""
    payload = {"sid": student_id, "exp": int(time.time()) + TOKEN_TTL_SECONDS}
    body = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode()
    signature = hmac.new(SECRET.encode(), body.encode(), hashlib.sha256).hexdigest()
    return f"{body}.{signature}"


def verify_token(token):
    """Returns the student_id if the token is valid/unexpired, else None."""
    try:
        body, signature = token.split(".", 1)
        expected = hmac.new(SECRET.encode(), body.encode(), hashlib.sha256).hexdigest()
        # compare_digest avoids timing attacks on the signature comparison
        if not hmac.compare_digest(signature, expected):
            return None
        payload = json.loads(base64.urlsafe_b64decode(body.encode()))
        if payload.get("exp", 0) < time.time():
            return None
        return payload.get("sid")
    except Exception:
        return None


def get_current_student():
    """Resolves the logged-in student from the Authorization header (or None)."""
    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer "):
        return None
    student_id = verify_token(header[len("Bearer "):].strip())
    if student_id is None:
        return None
    # Conta desativada (migration_036): o token antigo deixa de valer na hora.
    return Students.get_or_none((Students.student_id == student_id) & Students.deactivated_at.is_null())


# Com senha temporária, só a troca de senha responde.
CHANGE_PASSWORD_PATH = "/login/change-password"


def _blocked_by_password(student):
    # Com a entrada por senha desligada não há senha para trocar.
    if student.must_change_password and request.path != CHANGE_PASSWORD_PATH and password_login_enabled():
        return json.dumps({"error": "password_change_required",
                           "Error": "Troque a senha temporária para continuar."}), 403
    return None


def require_auth(view):
    """Decorator: rejects the request with 401 unless a valid token is sent.

    On success the Student row is exposed as flask.g.student, so any route or
    service in the request cycle can know which student is logged in.
    """
    @wraps(view)
    def wrapper(*args, **kwargs):
        student = get_current_student()
        if student is None:
            return json.dumps({"Error": "Não autenticado"}), 401
        g.student = student
        return _blocked_by_password(student) or view(*args, **kwargs)
    return wrapper


def is_staff(student):
    """True para tutor/admin — fonte única do papel de gestão pedagógica (A15).

    Antes essa lógica vivia solta em tutorRoute (`_is_tutor`); centralizá-la aqui
    evita divergência entre rotas que precisam distinguir aluno de tutor."""
    role = getattr(student, "role", "aluno") or "aluno"
    return role in ("tutor", "admin") or bool(getattr(student, "is_admin", False))


def require_roles(*allowed):
    """Decorator: exige token válido E papel em `allowed` (ou is_admin) (A.3).

    Uso: `@require_roles("tutor", "admin")`. Falha com 401 (sem token) ou 403
    (papel insuficiente). Expõe g.student como o require_auth."""
    def deco(view):
        @wraps(view)
        def wrapper(*args, **kwargs):
            student = get_current_student()
            if student is None:
                return json.dumps({"Error": "Não autenticado"}), 401
            g.student = student
            blocked = _blocked_by_password(student)
            if blocked:
                return blocked
            role = getattr(student, "role", "aluno") or "aluno"
            if role in allowed or bool(getattr(student, "is_admin", False)):
                return view(*args, **kwargs)
            return json.dumps({"Error": "Acesso restrito"}), 403
        return wrapper
    return deco


# ---------------------------------------------------------------------------
# Rate-limit do login (A.3). In-process, suficiente para 1 réplica de protótipo.
# Guarda contra força bruta: o RA é enumerável e a senha do seed é o próprio RA
# até o primeiro login. Para multi-réplica, mover para um store compartilhado
# (Redis) — documentado no plano.
# ---------------------------------------------------------------------------
import threading as _threading
import time as _time
from collections import defaultdict, deque

LOGIN_MAX_ATTEMPTS = int(os.environ.get("EDUBOT_LOGIN_MAX_ATTEMPTS", "5"))
LOGIN_WINDOW_SECONDS = int(os.environ.get("EDUBOT_LOGIN_WINDOW_SECONDS", "60"))
_login_hits = defaultdict(deque)
_login_lock = _threading.Lock()     # o servidor atende em várias threads
_login_last_prune = 0.0
# Maior RA/usuário aceito no login (student_name tem 100 caracteres no banco).
MAX_LOGIN_ID_CHARS = 100
# S9: limite de FALHAS por IP somando todos os RAs (impede varrer RAs de um
# mesmo IP) e teto de chaves no dicionário. Só falhas contam: uma turma inteira
# atrás do mesmo NAT logando com a senha certa não é barrada (revisão Opus).
# Na nuvem, EDUBOT_PROXY_HOPS=1 é obrigatório, senão todos chegam com o IP do proxy.
LOGIN_IP_MAX_ATTEMPTS = int(os.environ.get("EDUBOT_LOGIN_IP_MAX_ATTEMPTS", "30"))
LOGIN_MAX_KEYS = 10_000


def prune_hits(store, window, now, max_keys):
    """Remove chaves vazias/expiradas de `store` (dict de deques de timestamps).
    Se ainda passar de `max_keys`, descarta as chaves com atividade mais antiga."""
    for key in list(store.keys()):
        hits = store[key]
        while hits and now - hits[0] > window:
            hits.popleft()
        if not hits:
            del store[key]
    excess = len(store) - max_keys
    if excess > 0:
        oldest = sorted(store.keys(), key=lambda k: store[k][-1])[:excess]
        for key in oldest:
            del store[key]


def login_throttled(ra, ip, max_attempts=None):
    """True se (ra, ip) já excedeu o limite (padrão LOGIN_MAX_ATTEMPTS) na
    janela, ou se o IP excedeu LOGIN_IP_MAX_ATTEMPTS somando todos os RAs.
    Registra a tentativa atual quando ainda dentro dos limites."""
    with _login_lock:
        return _login_throttled(ra, ip, max_attempts)


def _login_throttled(ra, ip, max_attempts):
    global _login_last_prune
    # O RA vem do cliente, sem login: a chave é um hash (tamanho fixo), senão textos
    # enormes ficariam guardados na memória.
    key = hashlib.sha256(f"{ra}|{ip}".encode("utf-8", "surrogatepass")).hexdigest()
    ip_key = f"@ip|{ip}"
    now = _time.time()
    if (len(_login_hits) > LOGIN_MAX_KEYS
            or now - _login_last_prune > LOGIN_WINDOW_SECONDS):
        prune_hits(_login_hits, LOGIN_WINDOW_SECONDS, now, LOGIN_MAX_KEYS)
        _login_last_prune = now
    ip_hits = _login_hits[ip_key]
    while ip_hits and now - ip_hits[0] > LOGIN_WINDOW_SECONDS:
        ip_hits.popleft()
    hits = _login_hits[key]
    while hits and now - hits[0] > LOGIN_WINDOW_SECONDS:
        hits.popleft()
    # O teto por IP só vale para chamadas com o limite padrão (login/esqueci a
    # senha); quem passa max_attempts próprio (demoRoute) mantém seu limite.
    # O balde do IP só recebe falhas (record_login_failure).
    ip_over = (max_attempts is None and _ip_is_public(ip)
               and len(ip_hits) >= LOGIN_IP_MAX_ATTEMPTS)
    if not ip_hits:
        del _login_hits[ip_key]
    if len(hits) >= (max_attempts or LOGIN_MAX_ATTEMPTS) or ip_over:
        if not hits:
            del _login_hits[key]
        return True
    hits.append(now)
    return False


def _ip_is_public(ip):
    """O teto por IP só vale para IP público. Endereço privado/loopback é, na
    prática, o proxy (Caddy) sem EDUBOT_PROXY_HOPS ou a rede local da escola:
    contar ali faria as falhas de alguns travarem o login de todos. O limite
    por RA continua valendo nesses casos."""
    import ipaddress
    try:
        return ipaddress.ip_address(ip).is_global
    except ValueError:
        return False


def record_login_failure(ip):
    """Conta uma falha (senha errada, RA inexistente, pedido de 'esqueci a senha')
    no balde do IP usado por login_throttled."""
    with _login_lock:
        _login_hits[f"@ip|{ip}"].append(_time.time())


def reset_login_throttle():
    """Limpa o estado do rate-limit (usado em testes)."""
    global _login_last_prune
    with _login_lock:
        _login_hits.clear()
        _login_last_prune = 0.0
