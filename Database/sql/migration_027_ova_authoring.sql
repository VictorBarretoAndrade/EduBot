-- ===========================================================================
-- MIGRAÇÃO 027 (Geração de OVAs por IA — Lote A): autoria de OVAs no banco.
--
-- O professor monta o OVA de UMA aula a partir do plano de aula: a IA gera o
-- esboço, as seções, as questões e as mídias; o professor revisa e publica.
--
--   ova_draft    rascunho (plano, material de apoio e pacote em construção).
--                Não aparece para o aluno em lugar nenhum.
--   ova_content  conteúdo publicado do OVA (PT e EN), lido por
--                GET /ova/<id>/content. Substitui o HTML quando
--                ovas.content_source = 'db'.
--   ovas         + content_source ('html' | 'db'; NULL = html),
--                + created_by (professor autor), + position (ordem na matéria),
--                + course_id (curso dono; NULL = todos os cursos da matéria).
--
-- Contrato: docs/geracao-ova/CONTRATO.md (seção 3).
--
-- IDEMPOTENTE. Volume MySQL existente:
--   docker exec -i ova_db mysql -ueduardo -pPassword-1 ova_db \
--     < Database/sql/migration_027_ova_authoring.sql
-- ===========================================================================
USE ova_db;

-- --- ovas: 3 colunas novas (todas NULL) ------------------------------------
SET @stmt = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE ovas ADD COLUMN content_source VARCHAR(10) NULL', 'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA='ova_db' AND TABLE_NAME='ovas' AND COLUMN_NAME='content_source');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;

SET @stmt = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE ovas ADD COLUMN created_by INT NULL', 'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA='ova_db' AND TABLE_NAME='ovas' AND COLUMN_NAME='created_by');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;

SET @stmt = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE ovas ADD COLUMN position INT NULL', 'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA='ova_db' AND TABLE_NAME='ovas' AND COLUMN_NAME='position');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;

-- course_id: curso dono do OVA publicado pela autoria (NULL = todos os cursos que
-- oferecem a matéria). Isola o OVA criado num curso-sandbox da demo.
SET @stmt = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE ovas ADD COLUMN course_id INT NULL', 'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA='ova_db' AND TABLE_NAME='ovas' AND COLUMN_NAME='course_id');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;

-- --- ova_content: conteúdo publicado, por idioma e versão ------------------
CREATE TABLE IF NOT EXISTS ova_content (
    ova_content_id INT PRIMARY KEY AUTO_INCREMENT,
    ova_id         INT NOT NULL,
    lang           VARCHAR(5) NOT NULL DEFAULT 'pt',
    version        INT NOT NULL DEFAULT 1,
    content_json   JSON NOT NULL,
    created_by     INT NULL,
    created_at     DATETIME NULL,
    FOREIGN KEY (ova_id) REFERENCES ovas(ova_id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT uc_ova_content UNIQUE (ova_id, lang, version)
);

-- --- ova_draft: rascunhos de autoria ---------------------------------------
CREATE TABLE IF NOT EXISTS ova_draft (
    draft_id         INT PRIMARY KEY AUTO_INCREMENT,
    author_id        INT NOT NULL,
    course_id        INT NULL,
    subject_id       INT NOT NULL,
    status           VARCHAR(20) NOT NULL DEFAULT 'rascunho',
    lesson_date      DATE NULL,
    plan_json        JSON NOT NULL,
    source_text      MEDIUMTEXT NULL,
    package_json     JSON NULL,
    published_ova_id INT NULL,
    created_at       DATETIME NULL,
    updated_at       DATETIME NULL,
    FOREIGN KEY (subject_id) REFERENCES course_subjects(subject_id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT uc_ova_draft_published UNIQUE (published_ova_id)
);

-- Lista de rascunhos do professor.
SET @stmt = (SELECT IF(COUNT(*) = 0,
  'CREATE INDEX idx_ova_draft_author ON ova_draft(author_id, status)', 'SELECT 1')
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA='ova_db' AND TABLE_NAME='ova_draft' AND INDEX_NAME='idx_ova_draft_author');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;
