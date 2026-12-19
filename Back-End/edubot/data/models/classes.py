from peewee import *

from edubot.data.models.base import BaseModel
from edubot.data.models.courses import Courses
from edubot.data.models.subjects import Subjects


# Turma de um curso (migration_028), ex.: período "2024.2", "Engenharia de Computação".
class Classes(BaseModel):
    class_id = IntegerField(primary_key=True)
    course_id = ForeignKeyField(Courses, backref="classes", on_delete="cascade", on_update="cascade")
    class_name = CharField(max_length=100)
    class_name_en = CharField(max_length=100, null=True)
    term = CharField(max_length=20, default="")
    created_at = DateTimeField(null=True)

    class Meta:
        table_name = "classes"
        indexes = ((("course_id", "term", "class_name"), True),)


# Matérias que a turma cursa: é por aqui que o OVA da matéria chega à turma.
class ClassSubjects(BaseModel):
    class_subject_id = IntegerField(primary_key=True)
    class_id = ForeignKeyField(Classes, backref="subjects", on_delete="cascade", on_update="cascade")
    subject_id = ForeignKeyField(Subjects, backref="classes", on_delete="cascade", on_update="cascade")

    class Meta:
        table_name = "class_subjects"
        indexes = ((("class_id", "subject_id"), True),)
