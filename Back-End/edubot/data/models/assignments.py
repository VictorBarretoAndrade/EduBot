from peewee import *

from edubot.data.models.base import BaseModel
from edubot.data.models.courses import Courses
from edubot.data.models.ovas import OVAs


# Módulo passado a uma turma, com prazo (migration_034). class_id 0 = alunos sem turma.
class Assignments(BaseModel):
    assignment_id = IntegerField(primary_key=True)
    course_id = ForeignKeyField(Courses, backref="assignments", on_delete="cascade", on_update="cascade")
    class_id = IntegerField(default=0)
    ova_id = ForeignKeyField(OVAs, backref="assignments", on_delete="cascade", on_update="cascade")
    due_date = DateField()
    note = CharField(max_length=300, null=True)
    created_by = IntegerField(null=True)
    created_at = DateTimeField()

    class Meta:
        table_name = "assignments"
        indexes = ((("course_id", "class_id", "ova_id"), True),)
