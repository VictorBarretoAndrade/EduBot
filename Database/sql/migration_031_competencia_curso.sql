-- ===========================================================================
-- MIGRAÇÃO 031 — curso dono da competência criada pela autoria (segurança).
--
-- A matéria é compartilhada entre cursos (offerings), inclusive com os cursos-sandbox
-- da demo pública. O OVA publicado já nascia preso ao curso (ovas.course_id, migration
-- 027), mas a competência nova não: o texto de um visitante da demo aparecia para
-- alunos e professores reais da mesma matéria.
--
-- 1. competencies.course_id: NULL = todos os cursos da matéria (as do seed).
-- 2. Acerta as já publicadas: a competência que nasceu como "nova" num rascunho
--    publicado passa ao curso dele, a menos que um OVA global ou de outro curso REAL
--    já a use (nesse caso continua global, para não sumir de quem estuda por ela).
--
-- APLIQUE ANTES de recriar o Flask: o modelo lê a coluna em toda consulta.
-- IDEMPOTENTE. Volume existente:
--   docker exec -i ova_db mysql -ueduardo -p ova_db \
--     < Database/sql/migration_031_competencia_curso.sql
-- ===========================================================================
USE ova_db;

SET @stmt = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE competencies ADD COLUMN course_id INT NULL', 'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = 'ova_db' AND TABLE_NAME = 'competencies' AND COLUMN_NAME = 'course_id');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;

-- O recurso "texto" que a publicação cria por competência liga a linha ao OVA do rascunho.
UPDATE competencies c
JOIN (
    SELECT c2.competency_id, MIN(d.course_id) AS course_id
    FROM ova_draft d
    CROSS JOIN JSON_TABLE(d.package_json, '$.outline.competencies[*]'
        COLUMNS (nova TEXT CHARACTER SET utf8mb4 PATH '$.new' NULL ON EMPTY NULL ON ERROR)) j
    JOIN resources r ON r.ova_id = d.published_ova_id
    JOIN competencies c2 ON c2.competency_id = r.competency_id
    WHERE d.status = 'publicado' AND d.course_id IS NOT NULL
      -- Sem os espaços: a publicação grava o texto com strip() (que tira também quebra de
      -- linha e tab), e o TRIM do MySQL só tira espaço.
      AND CONVERT(REGEXP_REPLACE(c2.competency_description, '[[:space:]]+', '') USING utf8mb4) COLLATE utf8mb4_bin
          = CONVERT(REGEXP_REPLACE(j.nova, '[[:space:]]+', '') USING utf8mb4) COLLATE utf8mb4_bin
      AND NOT EXISTS (
          SELECT 1 FROM questions q
          JOIN ovas o ON o.ova_id = q.ova_id
          LEFT JOIN courses k ON k.course_id = o.course_id
          WHERE q.competency_id = c2.competency_id
            AND (o.course_id IS NULL
                 OR (o.course_id <> d.course_id AND COALESCE(k.is_demo, 0) = 0)))
    GROUP BY c2.competency_id
) origem ON origem.competency_id = c.competency_id
SET c.course_id = origem.course_id
WHERE c.course_id IS NULL;
