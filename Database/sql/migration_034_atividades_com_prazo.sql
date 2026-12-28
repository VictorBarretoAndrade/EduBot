-- ===========================================================================
-- MIGRAÇÃO 034 — atividade com prazo: um módulo passado a uma turma.
--
-- 1. assignments: módulo, turma, prazo e recado do professor. class_id 0 = alunos sem
--    turma do curso (curso que não usa turmas). Sem FK em class_id por causa do 0.
-- 2. ova_progress.completed_at: quando a leitura foi concluída. Sem isso não dá para
--    separar "no prazo" de "depois do prazo". Fica NULL no que já existia.
--
-- APLIQUE ANTES de recriar o Flask: os modelos leem a coluna nova.
-- IDEMPOTENTE. Volume existente:  bash deploy.sh migrar <este arquivo>
-- ===========================================================================
USE ova_db;

CREATE TABLE IF NOT EXISTS assignments (
    assignment_id INT PRIMARY KEY AUTO_INCREMENT,
    course_id INT NOT NULL,
    class_id INT NOT NULL DEFAULT 0,
    ova_id INT NOT NULL,
    due_date DATE NOT NULL,
    note VARCHAR(300) NULL,
    created_by INT NULL,
    created_at DATETIME NOT NULL,
    CONSTRAINT uq_assignment UNIQUE (course_id, class_id, ova_id),
    FOREIGN KEY (course_id) REFERENCES courses(course_id) ON DELETE CASCADE ON UPDATE CASCADE,
    FOREIGN KEY (ova_id) REFERENCES ovas(ova_id) ON DELETE CASCADE ON UPDATE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

SET @stmt = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE ova_progress ADD COLUMN completed_at DATETIME NULL', 'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = 'ova_db' AND TABLE_NAME = 'ova_progress' AND COLUMN_NAME = 'completed_at');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;
