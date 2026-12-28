from peewee import *
from playhouse.mysql_ext import JSONField

from edubot.data.models.base import BaseModel
from edubot.data.models.subjects import Subjects


# Rascunho de OVA em autoria (migration_027). Nunca aparece para o aluno:
# só vira OVA (tabela ovas) em services/ova_content.publish_draft.
class OvaDraft(BaseModel):
    draft_id = IntegerField(primary_key=True)
    # Professor autor (do token). IntegerField sem FK, como ovas.created_by.
    author_id = IntegerField()
    course_id = IntegerField(null=True)
    subject_id = ForeignKeyField(Subjects, backref="drafts", on_delete="cascade", on_update="cascade")
    # 'rascunho' | 'publicado' | 'descartado'
    status = CharField(max_length=20, default="rascunho")
    lesson_date = DateField(null=True)
    plan_json = JSONField()
    source_text = TextField(null=True)
    package_json = JSONField(null=True)
    published_ova_id = IntegerField(null=True, unique=True)
    # Migration 033: o que está no ar enquanto o professor edita ({package, plan, source_text}).
    published_snapshot = JSONField(null=True)
    created_at = DateTimeField(null=True)
    updated_at = DateTimeField(null=True)

    class Meta:
        table_name = "ova_draft"
