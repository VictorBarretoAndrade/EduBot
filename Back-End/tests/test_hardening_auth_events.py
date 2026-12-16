"""Endurecimento: login com senha acentuada, admin sem curso, throttle por IP,
limpeza dos contadores e validação do lote de eventos."""
import datetime
import json
from collections import deque

from edubot.api import auth as auth_mod
from edubot.api import apikey as apikey_mod
from edubot.data.models.learning_events import LearningEvents
from edubot.data.models.students import Students
from edubot.services import events as ev


def test_verify_password_legado_acentuado_nao_levanta():
    assert auth_mod.verify_password("sénha", "sénha") is True
    assert auth_mod.verify_password("senha", "sénha") is False


def test_login_senha_acentuada_conta_legada(client):
    Students.update(student_password="sénha").where(Students.student_id == 1).execute()
    r = client.post("/login", json={"ra": "111", "password": "sénha"})
    assert r.status_code == 200
    r = client.post("/login", json={"ra": "111", "password": "outrá"})
    assert r.status_code == 401


def test_login_curso_ausente_nao_da_500(client, seeded_db):
    from edubot.data.models.courses import Courses
    Courses.delete().where(Courses.course_id == 1).execute()
    r = client.post("/login", json={"ra": "111", "password": "111"})
    assert r.status_code == 200
    assert json.loads(r.data)["ids"]["course_id"] is None


def test_throttle_por_ip_conta_so_falhas():
    ip = "9.9.9.9"
    # Tentativas sem falha (turma atrás do mesmo NAT) não enchem o balde do IP.
    assert not any(auth_mod.login_throttled(f"ok{i}", ip) for i in range(40))
    for _ in range(auth_mod.LOGIN_IP_MAX_ATTEMPTS):
        auth_mod.record_login_failure(ip)
    assert auth_mod.login_throttled("novo", ip) is True
    assert auth_mod.login_throttled("ra0", "8.8.8.8") is False  # outro IP livre



def test_throttle_por_ip_ignora_ip_privado_do_proxy():
    """Atrás do Caddy sem EDUBOT_PROXY_HOPS, todos chegam com o IP do proxy."""
    for _ in range(auth_mod.LOGIN_IP_MAX_ATTEMPTS + 5):
        auth_mod.record_login_failure("172.18.0.5")
    assert auth_mod.login_throttled("qualquer", "172.18.0.5") is False


def test_turma_inteira_no_mesmo_ip_consegue_logar(client, seeded_db):
    from edubot.api.auth import hash_password
    from edubot.data.models.students import Students
    for i in range(40):
        Students.create(student_name=f"nat{i}", ra=f"nat{i}", student_password=hash_password("s3nha"),
                        course_id=1, role="aluno", is_admin=False)
    codes = [client.post("/login", json={"ra": f"nat{i}", "password": "s3nha"},
                         environ_base={"REMOTE_ADDR": "10.0.0.1"}).status_code for i in range(40)]
    assert codes == [200] * 40


def test_throttle_limite_por_ra_inalterado():
    for _ in range(auth_mod.LOGIN_MAX_ATTEMPTS):
        assert auth_mod.login_throttled("x", "1.1.1.1") is False
    assert auth_mod.login_throttled("x", "1.1.1.1") is True


def test_prune_hits_remove_expiradas_e_aplica_teto():
    store = {}
    store["velha"] = deque([0.0])
    store["vazia"] = deque()
    for i in range(10):
        store[f"k{i}"] = deque([100.0 + i])
    auth_mod.prune_hits(store, window=60, now=105.0, max_keys=5)
    assert "velha" not in store and "vazia" not in store
    assert len(store) == 5
    assert "k9" in store  # mantém os mais recentes


def test_rate_limited_apikey_limpa_dicionario(monkeypatch):
    monkeypatch.setattr(apikey_mod, "_HITS_MAX_KEYS", 3)
    for i in range(10):
        apikey_mod.rate_limited(i)
    assert len(apikey_mod._hits) <= 4


def test_emit_batch_valida_itens_e_context(seeded_db):
    long_ctx = {"text": "x" * 5000}
    futuro = (datetime.datetime.now() + datetime.timedelta(days=2)).isoformat()
    batch = [
        "lixo",
        {"verb": "opened", "object_type": "ova", "context": "string"},
        {"verb": "opened", "object_type": "ova", "context": long_ctx},
        # chaves que colidiriam com parâmetros de emit()
        {"verb": "opened", "object_type": "ova", "object_id": 1,
         "context": {"student": "x", "verb": "y", "occurred_at": "z"}},
        {"verb": "opened", "object_type": "ova", "object_id": 1, "occurred_at": futuro},
    ]
    aceitos, erros = ev.emit_batch(1, batch)
    assert (aceitos, erros) == (2, 3)
    rows = list(LearningEvents.select())
    assert len(rows) == 2
    assert all(r.verb == "opened" for r in rows)
    assert all(r.occurred_at <= datetime.datetime.now() + datetime.timedelta(minutes=5)
               for r in rows)


def test_preferences_aluno_inexistente(seeded_db):
    from edubot.services.preferences import learning_preference
    assert learning_preference(99999)["formato"] is None
