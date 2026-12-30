-- ===========================================================================
-- MIGRAÇÃO 037 — avatar que o aluno monta (cabelo, olhos, roupa...).
--
--   students.avatar   JSON com nomes de opções do catálogo
--                     (Back-End/edubot/services/avatar.py), nunca imagem ou foto.
--                     NULL = ainda não montou: a sala usa o avatar padrão.
--
-- Os números 033 a 036 estão no ramo feat/piloto-turma-real.
--
-- IDEMPOTENTE (só adiciona a coluna se ausente). Volume MySQL existente:
--   docker exec -i ova_db mysql -ueduardo -pPassword-1 ova_db \
--     < Database/sql/migration_037_avatar.sql
-- ===========================================================================
USE ova_db;

SET @stmt = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE students ADD COLUMN avatar VARCHAR(600) NULL', 'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA='ova_db' AND TABLE_NAME='students' AND COLUMN_NAME='avatar');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;
