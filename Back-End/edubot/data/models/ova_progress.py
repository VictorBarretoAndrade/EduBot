from edubot.data.models.base import BaseModel
from edubot.data.models.students import Students
from edubot.data.models.ovas import OVAs
from peewee import *


class OVAProgress(BaseModel):
    progress_id = IntegerField(primary_key=True)
    student_id = ForeignKeyField(Students, backref="ova_progress", on_delete="cascade", on_update="cascade")
    ova_id = ForeignKeyField(OVAs, backref="ova_progress", on_delete="cascade", on_update="cascade")
    read_time = IntegerField(null=True)  # seconds
    perc_scrolled = IntegerField(null=True)  # 0-100
    # Migration 032: faixas de 1% do texto que ficaram na tela ('0'/'1'). perc_scrolled é a
    # contagem delas; antes era o ponto mais baixo da rolagem (apertar End marcava 100%).
    scroll_bitmap = CharField(max_length=100, null=True)
    words = IntegerField(null=True)            # palavras do módulo: tempo esperado de leitura
    completed = BooleanField(default=False)
    completed_at = DateTimeField(null=True)    # migration 034: quando a leitura foi concluída
    last_access = DateTimeField(null=True)

    class Meta:
        # BUGFIX: sem isso o Peewee procura a tabela "ovaprogress", mas o DDL
        # (ddl_extra.sql) cria "ova_progress" — quebrava só no MySQL, pois no
        # fallback SQLite as tabelas eram criadas pelo próprio Peewee.
        table_name = "ova_progress"
