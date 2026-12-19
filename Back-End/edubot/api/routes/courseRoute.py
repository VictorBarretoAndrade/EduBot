

# Import necessary libraries
import logging
from flask import Blueprint, request, g
from flask_cors import cross_origin
from peewee import PeeweeException # ORM library
import json

# Import ORM classes used in the routes
from edubot.data.models.courses import Courses
from edubot.data.models.offerings import Offerings
from edubot.data.models.subjects import Subjects
from edubot.data.models.courses import Courses as _Courses
from edubot.api.auth import require_auth
from edubot.services.ova_content import offered_to

# Create a route blueprint as a reusable component
app_course = Blueprint("course", __name__)

# Define a route to return all courses
@app_course.route("/courses", methods=["GET"])
# Enable cross-origin requests from other domains
@cross_origin()
def get_courses():
    if request.method == "GET":
        try:
            # Retrieve all courses except those restricted to administrators
            # Migration 026: cursos-sandbox do modo DEMO não entram na lista pública.
            courses = Courses.select().where((Courses.course_id < 100) & (Courses.is_demo == False))  # noqa: E712
            course_list = []
            # Iterate over the retrieved courses
            for course in courses:
                # For each course, create a dictionary with course ID and name
                course_dict = {
                    "course_id": course.course_id,
                    "course_name": course.course_name
                }
                course_list.append(course_dict.copy())
            # Return a list of courses as a JSON array
            return json.dumps(course_list)
        # Handle errors and return the error description
        except PeeweeException:
            logging.getLogger(__name__).exception("Erro de banco de dados")
            return json.dumps({"Error": "Erro interno"}), 500
    else:
        # Return a message if the HTTP method is not GET
        return "Wrong Request Methods. Only GET Allowed", 405

# Define a route to return all subjects for a specific course ID
@app_course.route("/course/<int:course_id>/subjects", methods=["GET"])
# Enable cross-origin requests from other domains
@cross_origin()
# Exige token e esconde cursos-sandbox da demo (nada sem login depende desta rota).
@require_auth
def get_course_subjects(course_id):
    if request.method == "GET":
        try:
            course = _Courses.get_or_none(_Courses.course_id == course_id)
            own = g.student.__data__.get("course_id")
            if course is None or (course.is_demo and course_id != own):
                return json.dumps({"Error": "Curso não encontrado"}), 404
            # Aliases for convenience in the query
            s = Subjects.alias()
            of = Offerings.alias()
            
            # Retrieve all subjects associated with the specified course ID
            subjects =  s.select(s.subject_id, s.subject_name).join(of).where(of.course_id == course_id)
            # Aluno com turma (migration_028) só cursa as matérias dela.
            if course_id == own and g.student.__data__.get("class_id"):
                subjects = subjects.where(s.subject_id.in_(
                    Offerings.select(Offerings.subject_id).where(offered_to(g.student))))
            subject_list = []
            
            for subject in subjects:
                # For each subject, create a dictionary with subject ID and name
                subject_dict = {
                    "subject_id": subject.subject_id,
                    "subject_name": subject.subject_name
                }
                subject_list.append(subject_dict.copy())
            # Return a list of subjects as a JSON array
            return json.dumps(subject_list)
        # Handle errors and return the error description
        except PeeweeException:
            logging.getLogger(__name__).exception("Erro de banco de dados")
            return json.dumps({"Error": "Erro interno"}), 500
    else:
        # Return a message if the HTTP method is not GET
        return "Wrong Request Methods. Only GET Allowed", 405