"""B6 (AUDITORIA 2026-12-16) — o painel do tutor não pode fazer N+1.

Conta as queries SQL de cada rota que o TutorPanel chama, com 10 e com 30 alunos
no curso. O número de queries tem de ficar (quase) constante: laço com query por
aluno faria a diferença crescer linearmente (20 alunos a mais = dezenas de queries).

Também congela a resposta JSON (byte a byte) de cada rota para o mesmo seed:
`tests/data/tutor_painel_golden.json` foi gerado ANTES da otimização, com o código
que consultava aluno a aluno. Para regerar de propósito:
    EDUBOT_REGEN_GOLDEN=1 python -m pytest tests/test_tutor_painel_queries.py
"""
import datetime
import json
import os
from pathlib import Path

import pytest

from edubot.data.models.base import db
from edubot.data.models.students import Students
from edubot.data.models.interactions import Interactions
from edubot.data.models.attempts import Attempts
from edubot.data.models.ova_progress import OVAProgress
from edubot.data.models.alerts import Alerts
from edubot.data.models.review_schedule import ReviewSchedule
from edubot.data.models.student_mastery import StudentMastery
from edubot.data.models.student_mastery_history import StudentMasteryHistory
from edubot.data.models.student_streak import StudentStreak
from edubot.data.models.xp_events import XpEvents
from edubot.data.models.learning_events import LearningEvents
from edubot.data.models.consents import Consents
from edubot.data.models.competencies import Competencies

GOLDEN = Path(__file__).parent / "data" / "tutor_painel_golden.json"

ROTAS = [
    "/tutor/turma",
    "/tutor/alerts",
    "/tutor/mastery",
    "/tutor/queue",
    "/tutor/agent-kpi",
    "/tutor/engagement",
    "/tutor/overview",
]

# Folga constante tolerada entre 10 e 30 alunos (sem crescer com o nº de alunos).
FOLGA = 3


def _seed_turma(n):
    """n alunos ativos no curso 1, com perfis variados (determinístico)."""
    today = datetime.date.today()
    now = datetime.datetime.now()
    Competencies.create(competency_id=2, competency_description="Comp B", subject_id=1)
    for i in range(n):
        sid = 100 + i
        Students.create(student_id=sid, ra=f"ra{sid}", student_password=f"ra{sid}",
                        student_name=f"Aluno {i:03d}", course_id=1, is_admin=False,
                        role="aluno")
        Interactions.create(student_id=sid, ova_id=1, student_action="click",
                            interaction_date=today - datetime.timedelta(days=i % 9),
                            interaction_time=datetime.time(10, 0))
        OVAProgress.create(student_id=sid, ova_id=1, perc_scrolled=(i * 7) % 101,
                           read_time=60 + i, last_access=now - datetime.timedelta(days=i % 5))
        for k in range(1 + i % 4):
            Attempts.create(student_id=sid, question_id=1 + k % 2,
                            is_correct=bool((i + k) % 3 == 0),
                            attempt_time=now - datetime.timedelta(days=k))
        if i % 3 == 0:
            Alerts.create(student_id=sid, type="risco", message=f"Alerta {i}",
                          message_en=f"Alert {i}", severity="alta", created_at=now)
        if i % 5 == 0:
            Alerts.create(student_id=sid, type="reforco", message=f"Fila {i}",
                          severity="media", created_at=now,
                          status="aguardando_aprovacao",
                          proposed_action={"type": "intervencao_do_tutor"})
        if i % 2 == 0:
            ReviewSchedule.create(student_id=sid, competency_id=1,
                                  due_date=today - datetime.timedelta(days=2),
                                  status="vencida")
        for cid in (1, 2):
            p = round(((i * 13 + cid * 7) % 100) / 100, 2)
            StudentMastery.create(student_id=sid, competency_id=cid, p_mastery=p)
            StudentMasteryHistory.create(student_id=sid, competency_id=cid,
                                         snapshot_date=today - datetime.timedelta(days=3),
                                         p_mastery=round(min(1.0, p + (0.2 if i % 2 else -0.2)), 2)
                                         if 0 <= p + (0.2 if i % 2 else -0.2) <= 1 else p)
        StudentStreak.create(student_id=sid, current_days=i % 9, best_days=9,
                             last_activity_date=today - datetime.timedelta(days=i % 3))
        XpEvents.create(student_id=sid, rule="dia_de_estudo", points=10 + i,
                        awarded_on=today, created_at=now)
        for verb in ("companion_spoke", "played", "login"):
            if i % 2 == 0 or verb == "login":
                LearningEvents.create(student_id=sid, verb=verb,
                                      object_type="ova_section" if verb == "played" else "session",
                                      occurred_at=now - datetime.timedelta(days=(i * 3) % 40))
        if i % 4 == 0:
            Consents.create(student_id=sid, purpose="ranking_turma", granted=True)


class _Contador:
    """Conta execute_sql do Peewee durante o bloco."""

    def __init__(self):
        self.n = 0

    def __enter__(self):
        self._orig = db.execute_sql

        def _wrap(sql, params=None, *a, **k):
            self.n += 1
            return self._orig(sql, params, *a, **k)
        db.execute_sql = _wrap
        return self

    def __exit__(self, *exc):
        db.execute_sql = self._orig


def _medir(client, auth, n):
    _seed_turma(n)
    out = {}
    for rota in ROTAS:
        with _Contador() as c:
            r = client.get(rota, headers=auth(9))
        assert r.status_code == 200, (rota, r.status_code, r.data[:200])
        out[rota] = (c.n, r.get_data(as_text=True))
    return out


@pytest.mark.parametrize("rota", ROTAS)
def test_queries_nao_crescem_com_alunos(client, auth, seeded_db, rota):
    from tests.conftest import ALL_MODELS  # noqa: F401  (garante o import do conftest)
    pequena = _medir(client, auth, 10)[rota][0]
    # recomeça com um banco limpo e 30 alunos
    for m in reversed([StudentMastery, StudentMasteryHistory, StudentStreak, XpEvents,
                       LearningEvents, Consents, ReviewSchedule, Alerts, Attempts,
                       OVAProgress, Interactions]):
        m.delete().execute()
    Students.delete().where(Students.student_id >= 100).execute()
    Competencies.delete().where(Competencies.competency_id == 2).execute()
    grande = _medir(client, auth, 30)[rota][0]
    print(f"QUERIES {rota}: 10 alunos={pequena} 30 alunos={grande}")
    assert grande - pequena <= FOLGA, (rota, pequena, grande)


def test_resposta_identica_ao_golden(client, auth):
    medidas = _medir(client, auth, 30)
    atual = {rota: json.loads(corpo) for rota, (_, corpo) in medidas.items()}
    # created_at/str(now) mudam a cada execução: normaliza antes de comparar.
    texto = json.dumps(atual, sort_keys=True, ensure_ascii=False)
    texto = _normaliza(texto)
    if os.environ.get("EDUBOT_REGEN_GOLDEN"):
        GOLDEN.parent.mkdir(exist_ok=True)
        GOLDEN.write_text(texto, encoding="utf-8")
    assert GOLDEN.exists(), "golden ausente"
    assert texto == GOLDEN.read_text(encoding="utf-8")


def _normaliza(texto):
    import re
    return re.sub(r"\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d+)?", "<ts>", texto)
