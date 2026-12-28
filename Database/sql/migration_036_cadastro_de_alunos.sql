-- ===========================================================================
-- MIGRAÇÃO 036 — cadastro de alunos pela coordenação.
--
-- 1. students.must_change_password: senha temporária. O aluno troca antes de usar.
-- 2. students.deactivated_at: conta desativada. Não entra e sai das listas; o histórico
--    fica e a conta pode voltar.
-- 3. students.ra: de VARCHAR(10) para VARCHAR(50). Matrícula de instituição passa de 10.
--
-- APLIQUE ANTES de recriar o Flask: os modelos leem as colunas novas.
-- IDEMPOTENTE. Volume existente:  bash deploy.sh migrar <este arquivo>
-- ===========================================================================
USE ova_db;

SET @stmt = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE students ADD COLUMN must_change_password TINYINT(1) NOT NULL DEFAULT 0', 'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = 'ova_db' AND TABLE_NAME = 'students' AND COLUMN_NAME = 'must_change_password');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;

SET @stmt = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE students ADD COLUMN deactivated_at DATETIME NULL', 'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = 'ova_db' AND TABLE_NAME = 'students' AND COLUMN_NAME = 'deactivated_at');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;

SET @stmt = (SELECT IF(COUNT(*) = 1,
  'ALTER TABLE students MODIFY COLUMN ra VARCHAR(50) NULL', 'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = 'ova_db' AND TABLE_NAME = 'students' AND COLUMN_NAME = 'ra'
    AND CHARACTER_MAXIMUM_LENGTH < 50);
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;
