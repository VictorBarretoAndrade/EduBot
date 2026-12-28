

# Import necessary libraries
import logging
from flask import Blueprint, g, request
from peewee import PeeweeException, Value, fn # ORM library
import json
from collections import defaultdict

# Import ORM classes used in the routes
from edubot.data.models.offerings import Offerings
from edubot.data.models.subjects import Subjects
from edubot.data.models.ovas import OVAs
from edubot.data.models.ova_draft import OvaDraft
from edubot.data.models.students import Students
from edubot.api.auth import get_current_student, require_auth
from edubot.api.http import get_lang
from edubot.services.ova_content import get_content, offered_to, ova_visible_to, visible_in_course


def visible_in_course_alias(o, course_id):
    """visible_in_course para a tabela com alias `o`: globais ou do próprio curso."""
    return o.unpublished_at.is_null() & (o.course_id.is_null() | (o.course_id == course_id))


def _class_subjects_only(student, subjects):
    """Aluno com turma (migration_028) só vê as matérias dela; os demais, sem recorte."""
    if student is None or not student.__data__.get("class_id"):
        return Value(1) == 1
    return subjects.subject_id.in_(Offerings.select(Offerings.subject_id).where(offered_to(student)))


# Create a route blueprint as a reusable component
app_ova = Blueprint("ova", __name__)

# Given a course, return all the OVAs associated with that course
@app_ova.route("/ova/course/<int:course_id>", methods=["GET"])
# Exige token: nenhum código do front/integrações usa a rota sem login, e ela
# listava OVAs (inclusive de cursos de demo) a qualquer anônimo.
@require_auth
def show_course_OVAs(course_id):
    if request.method == "GET":
        try:
            # Só o próprio curso (admin sem curso = coordenação geral vê qualquer um).
            own = g.student.__data__.get("course_id")
            is_admin = g.student.__data__.get("role") == "admin" or bool(g.student.__data__.get("is_admin"))
            if course_id != own and not (is_admin and own is None):
                return json.dumps({"Error": "Acesso restrito"}), 403
            # Create aliases for less verbose queries
            of = Offerings.alias()
            s = Subjects.alias()
            o = OVAs.alias()
            
            # Query all OVAs for the specified course, joining the tables by their IDs and filtering by course ID
            query = o.select(s.subject_id, s.subject_name, o.ova_id, o.ova_name, o.link, o.content_source).join(s).join(of).where((of.course_id == course_id) & visible_in_course_alias(o, course_id) & _class_subjects_only(g.student, s)).order_by(
                s.subject_id, fn.COALESCE(o.position, o.ova_id), o.ova_id)
            
            # Initialize a defaultdict to handle missing keys automatically
            result = defaultdict(lambda: {"subject_id": -1, "ovas": []})
            
            # For each OVA, append the ID, name, and link to the result
            for ova in query:
                subject = ova.subject_id
                if result[subject.subject_name]["subject_id"] == -1:
                    result[subject.subject_name]["subject_id"] = subject.subject_id
                result[subject.subject_name]["ovas"].append({
                    "ova_id": ova.ova_id,
                    "ova_name": ova.ova_name,
                    "link": ova.link,
                    "content_source": ova.content_source
                })
            return json.dumps(result)
        # Handle errors and return the error description
        except PeeweeException:
            logging.getLogger(__name__).exception("Erro de banco de dados")
            return json.dumps({"Error": "Erro interno"}), 500
    else:
        # Return a message if the HTTP method is not GET
        return "Wrong Request Methods. Only GET Allowed", 405

# Return all OVAs associated with a specific subject
@app_ova.route("/ova/subject/<int:subject_id>", methods=["GET"])
def show_subject_OVAs(subject_id):
    if request.method == "GET":
        try:
            # Retrieve all OVAs for the specified subject
            # Token opcional: com ele, entram também os OVAs do curso do usuário
            # (ex.: o publicado num curso da demo); sem ele, só os globais.
            who = get_current_student()
            course_id = who.__data__.get("course_id") if who is not None else None
            ovas = (OVAs.select().where((OVAs.subject_id == subject_id) & visible_in_course(course_id) & _class_subjects_only(who, OVAs))
                    .order_by(fn.COALESCE(OVAs.position, OVAs.ova_id), OVAs.ova_id))
            ova_list = []
            # For each OVA, append its ID and name to the list
            for ova in ovas:
                ova_dict = {
                    "ova_id": ova.ova_id,
                    "ova_name": ova.ova_name,
                    "content_source": ova.content_source
                }
                ova_list.append(ova_dict.copy())
            # Return the resulting array
            return json.dumps(ova_list)
        except PeeweeException:
            # Handle errors and return the error description
            logging.getLogger(__name__).exception("Erro de banco de dados")
            return json.dumps({"Error": "Erro interno"}), 500
    else:
        # Return a message if the HTTP method is not GET
        return "Wrong Request Methods. Only GET Allowed", 405


# Conteúdo do OVA gravado no banco (OVAs gerados na autoria). ?lang=en cai no PT
# quando não há tradução. 404 para OVA antigo (em HTML) ou inexistente.
@app_ova.route("/ova/<int:ova_id>/content", methods=["GET"])
@require_auth
def show_ova_content(ova_id):
    try:
        # Só quem é do curso da matéria do OVA (staff é liberado). Mesmo 404 de
        # "sem conteúdo" para não revelar a existência do OVA.
        # OVA de outro curso (ex.: criado num curso da demo) também cai aqui.
        if not ova_visible_to(g.student, OVAs.get_or_none(OVAs.ova_id == ova_id)):
            return json.dumps({"Error": "OVA sem conteúdo no banco"}), 404
        row = get_content(ova_id, get_lang())
        content = None
        if row is not None:
            # `lang` (opcional): o idioma do texto, que pode não ser o da interface.
            content = {**row.content_json, "lang": row.lang}
            # Campos opcionais: OVA publicado pela autoria (tem rascunho de origem)
            # é "gerado com IA e revisado" pelo professor que o publicou. OVA legado
            # (sem rascunho) segue sem os campos.
            origem = OvaDraft.select(OvaDraft.author_id).where(
                OvaDraft.published_ova_id == ova_id).first()
            if origem is not None:
                autor = Students.get_or_none(Students.student_id == origem.author_id)
                content = {**content, "generated_with_ai": True,
                           "reviewed_by": (autor.student_name if autor else None)}
    except PeeweeException:
        logging.getLogger(__name__).exception("Erro de banco de dados")
        return json.dumps({"Error": "Erro interno"}), 500
    if content is None:
        return json.dumps({"Error": "OVA sem conteúdo no banco"}), 404
    return json.dumps(content), 200, {"Content-Type": "application/json"}
