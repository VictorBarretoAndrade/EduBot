-- ===========================================================================
-- MIGRAÇÃO 033 — editar, retirar do ar e duplicar um módulo publicado.
--
-- 1. ovas.unpublished_at: preenchido = fora do ar. Ninguém vê o módulo; o progresso fica.
-- 2. questions.retired: questão trocada numa edição. Sai do quiz e das práticas, mas as
--    respostas que os alunos já deram continuam no histórico.
-- 3. ova_draft.published_snapshot: o que está no ar enquanto o professor edita (JSON com
--    pacote, plano e material), para "descartar as mudanças" voltar a ele.
--
-- APLIQUE ANTES de recriar o Flask: os modelos leem as colunas novas.
-- IDEMPOTENTE. Volume existente:  bash deploy.sh migrar <este arquivo>
-- ===========================================================================
USE ova_db;

SET @stmt = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE ovas ADD COLUMN unpublished_at DATETIME NULL', 'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = 'ova_db' AND TABLE_NAME = 'ovas' AND COLUMN_NAME = 'unpublished_at');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;

SET @stmt = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE questions ADD COLUMN retired TINYINT(1) NOT NULL DEFAULT 0', 'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = 'ova_db' AND TABLE_NAME = 'questions' AND COLUMN_NAME = 'retired');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;

SET @stmt = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE ova_draft ADD COLUMN published_snapshot JSON NULL', 'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = 'ova_db' AND TABLE_NAME = 'ova_draft' AND COLUMN_NAME = 'published_snapshot');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;
