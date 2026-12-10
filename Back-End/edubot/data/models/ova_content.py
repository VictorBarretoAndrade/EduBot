from peewee import *
from playhouse.mysql_ext import JSONField

from edubot.data.models.base import BaseModel
from edubot.data.models.ovas import OVAs


# Conteúdo publicado de um OVA gerado/escrito no banco (migration_027).
# Uma linha por (ova, idioma, versão); o leitor usa a última versão.
class OvaContent(BaseModel):
    ova_content_id = IntegerField(primary_key=True)
    ova_id = ForeignKeyField(OVAs, backref="contents", on_delete="cascade", on_update="cascade")
    lang = CharField(max_length=5, default="pt")
    version = IntegerField(default=1)
    # OvaContent do leitor: {title, heroLabel, intro, sections[{id, heading, blocks, hasQuiz}]}
    content_json = JSONField()
    created_by = IntegerField(null=True)
    created_at = DateTimeField(null=True)

    class Meta:
        table_name = "ova_content"
        indexes = ((("ova_id", "lang", "version"), True),)
