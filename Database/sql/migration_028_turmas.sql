-- ===========================================================================
-- MIGRAÇÃO 028 — turmas e matérias de cada turma ("Minhas turmas", modelo Canvas).
--
-- 1. classes: turma de um curso (ex.: período 2024.2, "Engenharia de Computação").
--    O curso (courses) continua sendo o limite de isolamento entre professores.
-- 2. class_subjects: matérias que a turma cursa. O OVA é criado para a MATÉRIA:
--    toda turma do curso que cursa a matéria recebe o OVA, as outras não.
-- 3. students.class_id: turma do aluno. NULL = sem turma definida, e o aluno vê
--    todas as matérias do curso (comportamento anterior). Sem FK de propósito,
--    como demo_owner_id: ler o campo não pode custar consulta extra no /student/me.
--
-- Nada é criado para cursos existentes: curso sem turma continua como antes. As
-- turmas da DEMO nascem no backend (services/classes.ensure_demo_classes).
--
-- IDEMPOTENTE. Volume existente:
--   docker exec -i ova_db mysql -ueduardo -pPassword-1 ova_db \
--     < Database/sql/migration_028_turmas.sql
-- ===========================================================================
USE ova_db;

CREATE TABLE IF NOT EXISTS classes (
    class_id INT PRIMARY KEY AUTO_INCREMENT,
    course_id INT NOT NULL,
    class_name VARCHAR(100) NOT NULL,
    class_name_en VARCHAR(100) NULL,
    term VARCHAR(20) NOT NULL DEFAULT '',
    created_at DATETIME NULL,
    CONSTRAINT uq_classes UNIQUE (course_id, term, class_name),
    FOREIGN KEY (course_id) REFERENCES courses(course_id) ON DELETE CASCADE ON UPDATE CASCADE
) CHARACTER SET utf8mb4;

CREATE TABLE IF NOT EXISTS class_subjects (
    class_subject_id INT PRIMARY KEY AUTO_INCREMENT,
    class_id INT NOT NULL,
    subject_id INT NOT NULL,
    CONSTRAINT uq_class_subjects UNIQUE (class_id, subject_id),
    FOREIGN KEY (class_id) REFERENCES classes(class_id) ON DELETE CASCADE ON UPDATE CASCADE,
    FOREIGN KEY (subject_id) REFERENCES course_subjects(subject_id) ON DELETE CASCADE ON UPDATE CASCADE
) CHARACTER SET utf8mb4;

SET @stmt = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE students ADD COLUMN class_id INT NULL', 'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = 'ova_db' AND TABLE_NAME = 'students' AND COLUMN_NAME = 'class_id');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;

SET @stmt = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE students ADD INDEX idx_students_class (class_id)', 'SELECT 1')
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = 'ova_db' AND TABLE_NAME = 'students' AND INDEX_NAME = 'idx_students_class');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;
