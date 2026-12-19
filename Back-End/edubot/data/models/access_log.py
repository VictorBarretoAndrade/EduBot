from peewee import *

from edubot.data.models.base import BaseModel
from edubot.data.models.students import Students


# Quem entrou na aplicação e quando (migration_029). Horários em UTC.
class AccessLog(BaseModel):
    access_id = BigAutoField()
    student_id = ForeignKeyField(Students, backref="accesses", on_delete="cascade", on_update="cascade")
    # 'google' | 'senha' | 'demo' (sem login) | 'sessao' (voltou com a sessão ainda aberta)
    method = CharField(max_length=10)
    email = CharField(max_length=254, null=True)
    accessed_at = DateTimeField()

    class Meta:
        table_name = "access_log"
        indexes = ((("student_id", "accessed_at"), False),)
