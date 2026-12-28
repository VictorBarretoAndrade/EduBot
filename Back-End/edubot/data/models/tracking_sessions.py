from edubot.data.models.base import BaseModel
from edubot.data.models.students import Students
from peewee import *
import datetime


# Migration 032 — uma linha por (sessão de estudo, alvo). O navegador manda o TOTAL
# acumulado da sessão, nunca um delta: reenviar o mesmo total não soma de novo, e um
# envio perdido é coberto pelo seguinte. As tabelas de progresso (ova_progress,
# resource_progress, ova_section_progress) continuam com a soma de todas as sessões.
#
# kind: recurso | leitura | atividades | quiz | secao   (ver services/rastreio.py)
class TrackingSessions(BaseModel):
    tracking_session_id = BigAutoField()
    student_id = ForeignKeyField(Students, backref="tracking_sessions",
                                 on_delete="cascade", on_update="cascade")
    session_id = CharField(max_length=64)
    kind = CharField(max_length=20)
    object_id = IntegerField()                      # ova_id ou resource_id, conforme o kind
    section_id = CharField(max_length=120, default="")   # só em kind=secao
    active_seconds = IntegerField(default=0)        # em uso, na frente do aluno
    background_seconds = IntegerField(default=0)    # vídeo com a aba escondida; em `leitura`, com áudio junto
    visits = IntegerField(default=0)
    started_at = DateTimeField(default=datetime.datetime.now)
    last_at = DateTimeField(default=datetime.datetime.now)

    class Meta:
        table_name = "tracking_sessions"
        indexes = (
            (("student_id", "session_id", "kind", "object_id", "section_id"), True),
        )
