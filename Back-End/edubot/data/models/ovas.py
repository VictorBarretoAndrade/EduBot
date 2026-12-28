# Import the necessary classes
from edubot.data.models.base import BaseModel
from edubot.data.models.subjects import Subjects
from peewee import *

# Class representing the OVAs table
class OVAs(BaseModel):
    # Unique identifier for the OVA
    ova_id = IntegerField(primary_key=True)
    # Name of the OVA
    ova_name = TextField()
    # Tradução EN (Fase 4 — A12); NULL cai no PT (degradação segura)
    ova_name_en = TextField(null=True)
    # Foreign key referencing the subject to which the OVA belongs
    subject_id = ForeignKeyField(Subjects, backref="ovas", on_delete="cascade", on_update="cascade")
    num_interactions = IntegerField()
    # HTML link to the OVA page
    link = TextField()
    # U.1: % mínimo de leitura para liberar o quiz do módulo (gate pedagógico).
    # 0 = sem gate. Validado no backend (services/quiz.quiz_unlocked).
    quiz_gate_perc = IntegerField(default=70)
    
    # Migration 027 (geração de OVAs): 'html' | 'db'. NULL = html (OVAs antigos).
    # Com 'db' o leitor busca GET /ova/<id>/content e nunca o HTML.
    content_source = CharField(max_length=10, null=True)
    # Professor autor (OVAs criados pela autoria); NULL nos OVAs do seed.
    created_by = IntegerField(null=True)
    # Ordem do OVA dentro da matéria; NULL vai para o fim.
    position = IntegerField(null=True)
    # Curso dono do OVA: o publicado pela autoria só aparece para o curso em que
    # foi criado (a matéria é compartilhada entre cursos via Offerings, e a demo
    # tem curso-sandbox próprio). NULL = todos os cursos que oferecem a matéria.
    course_id = IntegerField(null=True)
    # Migration 033: preenchido = fora do ar (ninguém vê; o progresso dos alunos fica).
    unpublished_at = DateTimeField(null=True)
