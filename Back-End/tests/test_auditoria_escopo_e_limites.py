"""Auditoria 2026-12: escopo de OVA/curso, limites de entrada, rate limit e
atomicidade nas rotas do aluno e do tutor."""
import datetime
import io
import json
import zlib

import pytest
from peewee import IntegrityError

from edubot.agent import llm
from edubot.api.routes import edubotRoute, personalizedOvaRoute, speechRoute
from edubot.data.models.alerts import Alerts
from edubot.data.models.attempts import Attempts
from edubot.data.models.courses import Courses
from edubot.data.models.offerings import Offerings
from edubot.data.models.ovas import OVAs
from edubot.data.models.questions import Questions
from edubot.data.models.resources import Resources
from edubot.data.models.students import Students
from edubot.services import certificates, speech


@pytest.fixture(autouse=True)
def _reset_limites():
    edubotRoute.reset_ai_rate_limit()
    personalizedOvaRoute.reset_personalized_rate_limit()
    speechRoute.reset_speak_rate_limit()
    yield


@pytest.fixture()
def demo(seeded_db):
    """Curso-sandbox (demo) com um OVA próprio, questão e recurso; aluno 30 é de lá."""
    Courses.create(course_id=200, course_name="Demo", is_demo=True)
    Offerings.create(offering_id=50, course_id=200, subject_id=1)
    OVAs.create(ova_id=20, ova_name="OVA demo", subject_id=1, num_interactions=0,
                link="x.html", quiz_gate_perc=0, course_id=200)
    Questions.create(question_id=20, statement="Q demo",
                     alternatives={"alternatives": ["a", "b"]}, answer="a",
                     ova_id=20, competency_id=1)
    Resources.create(resource_id=600, ova_id=20, resource_type="curso_externo",
                     resource_title="Curso demo", resource_url="https://x.test")
    Students.create(student_id=30, ra="300", student_password="300",
                    student_name="Demo Aluno", course_id=200, is_admin=False, role="aluno")
    return 20


def _j(resp):
    return json.loads(resp.data)


def _post(client, headers, url, body):
    return client.post(url, data=json.dumps(body), headers=headers)


# ---------------------------------------------------------------- S2
def test_question_all_filtra_pelo_curso_do_tutor(client, auth, demo):
    ids = [q["question_id"] for q in _j(client.get("/question/all", headers=auth(9)))]
    assert ids == [1, 2]            # a questão do OVA de demo não aparece
    assert client.get("/question/all", headers=auth(1)).status_code == 403


# ---------------------------------------------------------------- S3
def test_listagens_de_curso_exigem_token(client, demo):
    assert client.get("/ova/course/1").status_code == 401
    assert client.get("/course/1/subjects").status_code == 401


def test_ova_course_nao_lista_ova_de_demo_nem_outro_curso(client, auth, demo):
    lista = _j(client.get("/ova/course/1", headers=auth(1)))
    assert [o["ova_id"] for o in lista["Assunto"]["ovas"]] == [1]
    assert client.get("/ova/course/200", headers=auth(1)).status_code == 403
    # o aluno da demo vê os globais + o próprio OVA
    h = auth(30)
    lista = _j(client.get("/ova/course/200", headers=h))
    assert sorted(o["ova_id"] for o in lista["Assunto"]["ovas"]) == [1, 20]


def test_subjects_de_curso_de_demo_ficam_ocultos_de_estranhos(client, auth, demo):
    assert client.get("/course/1/subjects", headers=auth(1)).status_code == 200
    assert client.get("/course/200/subjects", headers=auth(1)).status_code == 404
    assert client.get("/course/200/subjects", headers=auth(30)).status_code == 200


def test_api_publica_nao_expoe_questao_de_ova_de_curso(client, api_key, demo):
    h = api_key("catalog:read")
    r = _j(client.get("/api/v1/catalog/questions?include_answer=1", headers=h))
    assert sorted(q["question_id"] for q in r["data"]) == [1, 2]
    r = _j(client.get("/api/v1/catalog/questions?ova_id=20", headers=h))
    assert r["data"] == []


# ---------------------------------------------------------------- S4
def test_rotas_com_ova_fora_do_escopo_dao_404(client, auth, demo):
    h = auth(1)   # aluno do curso real
    assert client.get("/ova/20/resources", headers=h).status_code == 404
    assert _post(client, h, "/progress/ova", {"ova_id": 20}).status_code == 404
    assert _post(client, h, "/progress/ova-section",
                 {"ova_id": 20, "sections": []}).status_code == 404
    assert _post(client, h, "/progress/resource", {"resource_id": 600}).status_code == 404
    assert _post(client, h, "/question/answer",
                 {"question_id": 20, "selected": "a"}).status_code == 404
    assert Attempts.select().count() == 0
    assert _post(client, h, "/edubot/tutor-chat",
                 {"ova_id": 20, "messages": [{"role": "user", "content": "oi"}]}).status_code == 404
    r = client.post("/resource/600/certificate", headers=h,
                    data={"file": (io.BytesIO(b"%PDF-1.4"), "c.pdf")},
                    content_type="multipart/form-data")
    assert r.status_code == 404


def test_aluno_da_demo_usa_o_proprio_ova(client, auth, demo):
    h = auth(30)
    assert client.get("/ova/20/resources", headers=h).status_code == 200
    assert _post(client, h, "/progress/ova", {"ova_id": 20}).status_code == 200
    assert _post(client, h, "/question/answer",
                 {"question_id": 20, "selected": "a"}).status_code == 200


# ---------------------------------------------------------------- S5
def test_pdf_com_stream_que_expande_alem_do_teto_e_invalido(monkeypatch):
    monkeypatch.setattr(certificates, "MAX_INFLATED_BYTES", 1024)
    bomba = zlib.compress(b"cisco certificate " * 1000)    # ~18 KB expandidos
    pdf = b"%PDF-1.4\nstream\n" + bomba + b"\nendstream\n%%EOF"
    r = certificates.evaluate_certificate(pdf, "c.pdf", "Introduction to Cybersecurity")
    assert r["status"] == "recusado" and "PDF válido" in r["feedback"]


def test_pdf_dentro_do_teto_continua_aprovado():
    texto = zlib.compress(b"Cisco Networking Academy Certificate Introduction to Cybersecurity")
    pdf = b"%PDF-1.4\nstream\n" + texto + b"\nendstream\n%%EOF"
    assert certificates.evaluate_certificate(
        pdf, "c.pdf", "Introduction to Cybersecurity")["status"] == "aprovado"


# ---------------------------------------------------------------- S6
BODY_CHAT = {"ova_id": 1, "context": "texto", "messages": [{"role": "user", "content": "oi"}]}


def test_tutor_chat_tem_rate_limit(client, auth):
    for _ in range(edubotRoute.AI_LIMIT):
        assert _post(client, auth(1), "/edubot/tutor-chat", BODY_CHAT).status_code == 200
    r = _post(client, auth(1), "/edubot/tutor-chat", BODY_CHAT)
    assert r.status_code == 429 and r.headers.get("Retry-After")
    # outro usuário não é afetado, e o coach divide o mesmo balde
    assert _post(client, auth(2), "/edubot/tutor-chat", BODY_CHAT).status_code == 200
    assert client.get("/edubot/coach-message", headers=auth(1)).status_code == 429


def test_rate_limit_descarta_chaves_vazias():
    edubotRoute.reset_ai_rate_limit()
    edubotRoute._ai_calls[99].append(-1e9)   # chamada antiquíssima
    edubotRoute._ai_rate_limited(1)
    assert 99 not in edubotRoute._ai_calls


def test_tutor_chat_com_llm_real_sem_consentimento_ou_teto_degrada(client, auth, monkeypatch):
    """Sem consentimento ou com o teto estourado, o tutor responde sem LLM (não 403/429)."""
    chamadas = []

    def falso(titulo, context, messages, lang="pt", persona=None, allow_llm=True):
        chamadas.append(allow_llm)
        return {"reply": "ok", "model_id": "m", "mock": True, "sources": []}
    monkeypatch.setattr(edubotRoute, "tutor_reply", falso)
    monkeypatch.setattr(llm, "is_real", lambda breaker="default": True)
    assert _post(client, auth(1), "/edubot/tutor-chat", BODY_CHAT).status_code == 200
    from edubot.services.consents import set_consent
    set_consent(1, "ia_sobre_dados", True)
    assert _post(client, auth(1), "/edubot/tutor-chat", BODY_CHAT).status_code == 200
    monkeypatch.setattr(edubotRoute, "budget_exceeded", lambda: True)
    assert _post(client, auth(1), "/edubot/tutor-chat", BODY_CHAT).status_code == 200
    assert chamadas == [False, True, False]
    # o coach degrada para o texto local quando o teto estoura
    r = client.get("/edubot/coach-message", headers=auth(1))
    assert r.status_code == 200 and _j(r) == {"message": None, "ai": False}


def test_personalized_ova_com_llm_real_exige_consentimento(client, auth, monkeypatch):
    monkeypatch.setattr(llm, "is_real", lambda breaker="default": True)
    r = client.post("/edubot/personalized-ova", headers=auth(1))
    assert r.status_code == 403 and _j(r)["error"] == "consent_required"


def test_personalized_ova_tem_rate_limit(client, auth, monkeypatch):
    monkeypatch.setattr(personalizedOvaRoute, "PERSONALIZED_LIMIT", 0)
    assert client.post("/edubot/personalized-ova", headers=auth(1)).status_code == 429


def test_speak_sem_consentimento_de_voz_degrada(client, auth, monkeypatch):
    chamadas = []
    monkeypatch.setattr(speech, "is_available", lambda: True)
    monkeypatch.setattr(speech, "synthesize",
                        lambda *a, **k: chamadas.append(1) or {"key": "a" * 64, "visemes": [], "cached": False})
    r = _post(client, auth(1), "/edubot/speak", {"text": "oi"})
    assert _j(r) == {"available": False} and not chamadas
    from edubot.services.consents import set_consent
    set_consent(1, "imagem_voz", True)
    assert _j(_post(client, auth(1), "/edubot/speak", {"text": "oi"}))["available"] is True


def test_speak_rate_limit_e_texto_invalido(client, auth, monkeypatch):
    assert _post(client, auth(1), "/edubot/speak", {"text": 123}).status_code == 400
    monkeypatch.setattr(speechRoute, "SPEAK_LIMIT", 1)
    assert _post(client, auth(1), "/edubot/speak", {"text": "a"}).status_code == 200
    assert _post(client, auth(1), "/edubot/speak", {"text": "a"}).status_code == 429


# ---------------------------------------------------------------- B3
@pytest.mark.parametrize("url,body", [
    ("/question/ova", {}),
    ("/question/answer", {}),
    ("/question/answer", {"question_id": "1"}),
    ("/progress/ova", {}),
    ("/progress/resource", {}),
    ("/student/persona", {"persona": 5}),
    ("/gamification/participate", {"nickname": ["x"]}),
])
def test_campos_obrigatorios_ou_de_tipo_errado_dao_400(client, auth, url, body):
    assert _post(client, auth(1), url, body).status_code == 400


# ---------------------------------------------------------------- B5
def test_context_do_tutor_so_aceita_texto(client, auth):
    assert _post(client, auth(1), "/edubot/tutor-chat",
                 {**BODY_CHAT, "context": {"x": 1}}).status_code == 400


def test_context_longo_e_cortado(client, auth, monkeypatch):
    vistos = []

    def falso(titulo, context, messages, lang="pt", persona=None, allow_llm=True):
        vistos.append(len(context))
        return {"reply": "ok", "model_id": "m", "mock": True, "sources": []}
    monkeypatch.setattr(edubotRoute, "tutor_reply", falso)
    assert _post(client, auth(1), "/edubot/tutor-chat",
                 {**BODY_CHAT, "context": "x" * 100000}).status_code == 200
    assert vistos[0] <= edubotRoute.MAX_CONTEXT_CHARS


def test_deltas_e_velocidade_com_limites(client, auth, seeded_db):
    h = auth(1)
    # acima do teto é cortado (não recusado) e o resto do envio é gravado
    r = _post(client, h, "/progress/ova", {"ova_id": 1, "seconds_delta": 615, "perc_scrolled": 100})
    assert r.status_code == 200
    from edubot.data.models.ova_progress import OVAProgress
    p = OVAProgress.get((OVAProgress.student_id == 1) & (OVAProgress.ova_id == 1))
    assert p.perc_scrolled == 100 and p.read_time <= 600
    p.delete_instance()
    assert _post(client, h, "/progress/ova", {"ova_id": 1, "seconds_delta": 600}).status_code == 200
    Resources.create(resource_id=700, ova_id=1, resource_type="video",
                     resource_title="v", resource_url="https://x.test")
    base = {"resource_id": 700}
    assert _post(client, h, "/progress/resource",
                 {**base, "watched_seconds_delta": 9999}).status_code == 200
    for ruim in (0.1, 9, "nan", "inf", 1e999):
        assert _post(client, h, "/progress/resource",
                     {**base, "playback_rate": ruim}).status_code == 400, ruim
    assert _post(client, h, "/progress/resource",
                 {**base, "playback_rate": 1.5, "watched_seconds_delta": 15}).status_code == 200


# ---------------------------------------------------------------- B7
def test_resposta_certa_desfaz_a_tentativa_se_o_acerto_falha(client, auth, monkeypatch):
    from edubot.data.models.answers import Answers

    def colide(*a, **k):
        raise IntegrityError("duplicado")
    monkeypatch.setattr(Answers, "create", colide)
    r = _post(client, auth(1), "/question/answer", {"question_id": 1, "selected": "b"})
    assert r.status_code == 500
    assert Attempts.select().count() == 0     # a tentativa foi desfeita junto


def test_aprovar_item_da_fila_e_tudo_ou_nada(client, auth, monkeypatch):
    from edubot.api.routes import tutorRoute
    alert = Alerts.create(student_id=1, type="x", message="m", severity="media",
                          created_at=datetime.datetime.now(), status="aguardando_aprovacao",
                          proposed_action={"type": "intervencao_do_tutor", "mensagem_aluno": "oi"})
    from peewee import OperationalError

    def quebra(*a, **k):
        raise OperationalError("falha")
    monkeypatch.setattr(tutorRoute, "_set_decision_outcome", quebra)
    alert.decision_id = 1
    alert.save()
    r = _post(client, auth(9), "/tutor/queue/approve", {"alert_id": alert.alert_id})
    assert r.status_code == 500
    from edubot.data.models.interventions import Interventions
    assert Alerts.get_by_id(alert.alert_id).status == "aguardando_aprovacao"
    assert Interventions.select().count() == 0


def test_trilha_de_reforco_nao_mistura_questoes_e_recursos_de_outro_curso(client, auth, seeded_db):
    """Revisão Opus: as ferramentas do agente filtravam só por competência."""
    from edubot.agent.tools import (criar_ova_personalizada, listar_questoes_reforco,
                                    listar_recursos_remediacao)
    from edubot.data.models.courses import Courses
    from edubot.data.models.ovas import OVAs
    from edubot.data.models.students import Students
    Courses.create(course_id=2, course_name="Demo", is_demo=True)
    OVAs.create(ova_id=50, ova_name="OVA demo", subject_id=1, num_interactions=0,
                link="x.html", quiz_gate_perc=0, course_id=2)
    Questions.create(question_id=50, statement="SEGREDO outro curso",
                     alternatives={"alternatives": ["a", "b"]}, answer="a",
                     ova_id=50, competency_id=1)
    Resources.create(resource_id=50, ova_id=50, resource_type="link",
                     resource_title="URL de visitante", resource_url="https://x.test", competency_id=1)
    ctx = {"student": Students.get_by_id(1)}
    assert all(q["question_id"] != 50 for q in listar_questoes_reforco(ctx, competency_id=1)["questoes"])
    assert all(r["resource_id"] != 50 for r in listar_recursos_remediacao(ctx, competency_id=1)["recursos"])
    out = criar_ova_personalizada(ctx, target_competency_id=1, question_ids=[50], resource_ids=[50])
    assert "error" in out
