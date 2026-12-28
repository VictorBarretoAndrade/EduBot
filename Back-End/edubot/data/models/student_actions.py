from peewee import *

from edubot.data.models.base import BaseModel
from edubot.data.models.students import Students


# O que a equipe fez com o aluno, quem e quando (migration_035).
class StudentActions(BaseModel):
    action_id = IntegerField(primary_key=True)
    student_id = ForeignKeyField(Students, backref="actions", on_delete="cascade", on_update="cascade")
    author_id = IntegerField(null=True)
    # mensagem | conversa | outro | alerta_tratado | recado_aprovado | recado_recusado | senha_redefinida
    kind = CharField(max_length=30)
    note = TextField(null=True)
    outcome = CharField(max_length=20, null=True)       # acompanhar | resolvido
    intervention_id = IntegerField(null=True)           # recado que chegou ao aluno
    alert_id = IntegerField(null=True)
    created_at = DateTimeField()

    class Meta:
        table_name = "student_actions"
