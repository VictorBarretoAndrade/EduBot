-- ===========================================================================
-- MIGRAÇÃO 032 — rastreio por sessão e por trecho, e mídias que têm a ver com a matéria.
--
-- 1. tracking_sessions: total de cada sessão de estudo por alvo (vídeo, leitura, quiz...).
--    O navegador manda o total e o servidor soma só a diferença: reenviar não duplica.
-- 2. Colunas: trechos assistidos em segundos, a mídia em que foram medidos, tempo com a
--    aba escondida, faixas do texto que ficaram na tela, palavras (tempo esperado).
-- 3. Mídias. Dois vídeos do seed eram cronômetros de 20 segundos, os quatro podcasts eram
--    músicas de teste, o 38 repetia o 30 e quase todos os vídeos estavam só em inglês.
--    Só troca o recurso que ainda tem a URL do seed: o que um professor mudou fica.
-- 4. O progresso feito nos cronômetros e nas músicas não vale para o conteúdo novo: vai
--    para resource_progress_antes_032 e sai de resource_progress. O dos outros vídeos
--    trocados fica, marcado com o vídeo em que foi feito.
--
-- APLIQUE ANTES de recriar o Flask: os modelos leem as colunas novas.
-- IDEMPOTENTE. Volume existente:  bash deploy.sh migrar <este arquivo>
-- ===========================================================================
USE ova_db;

CREATE TABLE IF NOT EXISTS tracking_sessions (
    tracking_session_id BIGINT PRIMARY KEY AUTO_INCREMENT,
    student_id INT NOT NULL,
    session_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    kind VARCHAR(20) NOT NULL,
    object_id INT NOT NULL,
    section_id VARCHAR(120) NOT NULL DEFAULT '',
    active_seconds INT NOT NULL DEFAULT 0,
    background_seconds INT NOT NULL DEFAULT 0,
    visits INT NOT NULL DEFAULT 0,
    started_at DATETIME NOT NULL,
    last_at DATETIME NOT NULL,
    CONSTRAINT uc_tracking_session UNIQUE (student_id, session_id, kind, object_id, section_id),
    INDEX idx_tracking_recentes (student_id, last_at),
    FOREIGN KEY (student_id) REFERENCES students(student_id) ON DELETE CASCADE ON UPDATE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

SET @stmt = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE resource_progress ADD COLUMN segments TEXT NULL', 'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = 'ova_db' AND TABLE_NAME = 'resource_progress' AND COLUMN_NAME = 'segments');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;

SET @stmt = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE resource_progress ADD COLUMN media_ref VARCHAR(64) NULL', 'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = 'ova_db' AND TABLE_NAME = 'resource_progress' AND COLUMN_NAME = 'media_ref');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;

SET @stmt = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE resource_progress ADD COLUMN duration_seconds INT NULL', 'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = 'ova_db' AND TABLE_NAME = 'resource_progress' AND COLUMN_NAME = 'duration_seconds');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;

SET @stmt = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE resource_progress ADD COLUMN background_seconds INT NOT NULL DEFAULT 0', 'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = 'ova_db' AND TABLE_NAME = 'resource_progress' AND COLUMN_NAME = 'background_seconds');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;

SET @stmt = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE resource_progress ADD COLUMN other_media MEDIUMTEXT NULL', 'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = 'ova_db' AND TABLE_NAME = 'resource_progress' AND COLUMN_NAME = 'other_media');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;

SET @stmt = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE ova_progress ADD COLUMN scroll_bitmap VARCHAR(100) NULL', 'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = 'ova_db' AND TABLE_NAME = 'ova_progress' AND COLUMN_NAME = 'scroll_bitmap');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;

SET @stmt = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE ova_progress ADD COLUMN words INT NULL', 'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = 'ova_db' AND TABLE_NAME = 'ova_progress' AND COLUMN_NAME = 'words');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;

SET @stmt = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE ova_section_progress ADD COLUMN words INT NULL', 'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = 'ova_db' AND TABLE_NAME = 'ova_section_progress' AND COLUMN_NAME = 'words');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;

SET @stmt = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE learning_events ADD COLUMN client_id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NULL', 'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = 'ova_db' AND TABLE_NAME = 'learning_events' AND COLUMN_NAME = 'client_id');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;

SET @stmt = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE learning_events ADD UNIQUE INDEX uc_learning_event_client (student_id, client_id)', 'SELECT 1')
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = 'ova_db' AND TABLE_NAME = 'learning_events' AND INDEX_NAME = 'uc_learning_event_client');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;

-- ---------------------------------------------------------------------------
-- Mídias novas. Podcasts: o endereço é o do feed público de cada programa.
-- ---------------------------------------------------------------------------
DROP TEMPORARY TABLE IF EXISTS midia_032;
CREATE TEMPORARY TABLE midia_032 (
    resource_id INT PRIMARY KEY,
    antiga VARCHAR(255), nova VARCHAR(255), nova_en VARCHAR(255),
    duracao INT,
    de_teste BOOLEAN,           -- cronômetro ou música: o progresso não vale
    titulo VARCHAR(255), titulo_en VARCHAR(255)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

INSERT INTO midia_032 VALUES
(2, 'https://www.youtube.com/watch?v=7NWN3wivxhA', 'https://www.youtube.com/watch?v=SUTKLyJ-5bo', 'https://www.youtube.com/watch?v=QuR969uMICM', 827, 1, 'Vídeo: Introdução à Computação Quântica', 'Video: Introduction to Quantum Computing'),
(3, 'https://www.youtube.com/watch?v=hp4wXxE4fxg', 'https://www.youtube.com/watch?v=Nc-xoGjkqPw', 'https://www.youtube.com/watch?v=90za6mazNps', 305, 1, 'Vídeo: O qubit, o bit quântico (IF-USP)', 'Video: What is a qubit?'),
(4, 'https://www.soundhelix.com/examples/audio/SoundHelix-Song-1.mp3', 'https://anchor.fm/s/65c4e568/podcast/play/68283462/https%3A%2F%2Fd3ctxlq1ktw2nl.cloudfront.net%2Fstaging%2F2023-3-9%2F7a041434-a0f9-3300-8a55-0f54572ba5cf.mp3', NULL, 2705, 1, 'Podcast: Computação quântica, desafios e aplicações (PodCIn/UFPE)', 'Podcast: Quantum computing, challenges and applications (PodCIn/UFPE, in Portuguese)'),
(8, 'https://www.youtube.com/watch?v=WUvTyaaNkzM', 'https://www.youtube.com/watch?v=WUvTyaaNkzM&cc_load_policy=1', 'https://www.youtube.com/watch?v=WUvTyaaNkzM', 1024, 0, 'Vídeo: A essência do Cálculo (legendas em português)', 'Video: The essence of Calculus'),
(9, 'https://www.soundhelix.com/examples/audio/SoundHelix-Song-2.mp3', 'https://anchor.fm/s/40780f74/podcast/play/107134591/https%3A%2F%2Fd3ctxlq1ktw2nl.cloudfront.net%2Fstaging%2F2025-7-20%2F92778869-be21-a5e6-2718-ec7e1bbc7a7f.mp3', NULL, 6461, 1, 'Podcast: Cauchy, Weierstrass e a definição de limite (JMcast)', 'Podcast: Cauchy, Weierstrass, and the definition of a limit (JMcast, in Portuguese)'),
(13, 'https://www.youtube.com/watch?v=rfG8ce4nNh0', 'https://www.youtube.com/watch?v=FUDzXCvh2Ec', 'https://www.youtube.com/watch?v=rfG8ce4nNh0', 594, 0, 'Vídeo: Integração e o teorema fundamental do Cálculo', 'Video: Integration, the core idea'),
(14, 'https://www.soundhelix.com/examples/audio/SoundHelix-Song-3.mp3', 'https://anchor.fm/s/40780f74/podcast/play/106532256/https%3A%2F%2Fd3ctxlq1ktw2nl.cloudfront.net%2Fstaging%2F2025-7-6%2F3a5efea5-1a0e-902b-b63f-946a1f6dc3eb.mp3', NULL, 5269, 1, 'Podcast: Newton, Leibniz e a invenção do Cálculo (JMcast)', 'Podcast: Newton, Leibniz, and the invention of Calculus (JMcast, in Portuguese)'),
(17, 'https://www.youtube.com/watch?v=jHoEjvuPoB8', 'https://www.youtube.com/watch?v=yLvetNt6StY', 'https://www.youtube.com/watch?v=jHoEjvuPoB8', 508, 0, 'Reforço: Princípios da Computação Quântica em 10 min', 'Reinforcement: Quantum Computing principles in 10 min'),
(19, 'https://www.youtube.com/watch?v=e3fz3dqhN44', 'https://www.youtube.com/watch?v=PdFP5X0s-Rc', 'https://www.youtube.com/watch?v=e3fz3dqhN44', 712, 0, 'Reforço: O que o computador quântico faz de verdade', 'Reinforcement: Real applications of Quantum Computing'),
(21, 'https://www.youtube.com/watch?v=g_IaVepNDT4', 'https://www.youtube.com/watch?v=i3CPDbby2n0', 'https://www.youtube.com/watch?v=VUjS4qrDwRg', 932, 0, 'Reforço: Decoerência, por que é difícil construir um computador quântico', 'Reinforcement: Why building a quantum computer is hard'),
(23, 'https://www.youtube.com/watch?v=9vKqVkMQHKk', 'https://www.youtube.com/watch?v=BtsDNUzUUZU', 'https://www.youtube.com/watch?v=9vKqVkMQHKk', 912, 0, 'Reforço: O que é uma derivada', 'Reinforcement: Derivatives from scratch (3Blue1Brown)'),
(25, 'https://www.youtube.com/watch?v=kfF40MiS7zA', 'https://www.youtube.com/watch?v=8jaLYCGG7io', 'https://www.youtube.com/watch?v=riXcZT2ICjA', 763, 0, 'Reforço: Entendendo limites de forma intuitiva', 'Reinforcement: Understanding limits intuitively'),
(27, 'https://www.youtube.com/watch?v=pInFesXIfg8', 'https://www.youtube.com/watch?v=SYHZ-7muWk0', 'https://www.youtube.com/watch?v=V239IIoGVT8', 738, 0, 'Reforço: Máximos e mínimos com derivadas', 'Reinforcement: Maxima and minima with derivatives'),
(30, 'https://www.youtube.com/watch?v=97l0Ahu2efE', 'https://www.youtube.com/watch?v=97l0Ahu2efE', 'https://www.youtube.com/watch?v=_a6us8kaq0g', 667, 0, 'Vídeo: Computação em nuvem explicada', 'Video: Cloud computing explained'),
(31, 'https://www.soundhelix.com/examples/audio/SoundHelix-Song-4.mp3', 'https://anchor.fm/s/4e3184c4/podcast/play/86728415/https%3A%2F%2Fd3ctxlq1ktw2nl.cloudfront.net%2Fstaging%2F2024-4-14%2Fab6d80dd-ca17-1ae5-fed4-0bd5da26e440.mp3', NULL, 666, 1, 'Podcast: SaaS, IaaS, PaaS e os tipos de nuvem', 'Podcast: SaaS, IaaS, PaaS, and types of cloud (in Portuguese)'),
(34, 'https://www.youtube.com/watch?v=N0SYCyS2xZA', 'https://www.youtube.com/watch?v=5czsMlRc7Wk', 'https://www.youtube.com/watch?v=9CVBohl6w0Q', 581, 0, 'Reforço: IaaS, PaaS e SaaS em 10 minutos', 'Reinforcement: IaaS, PaaS, and SaaS in 8 minutes'),
(36, 'https://www.youtube.com/watch?v=ymZo-ZwXFw8', 'https://www.youtube.com/watch?v=MeM27E2GlCc', 'https://www.youtube.com/watch?v=XlNR7myQydI', 492, 0, 'Reforço: Nuvem pública, privada e híbrida', 'Reinforcement: Public, private, and hybrid cloud'),
(38, 'https://www.youtube.com/watch?v=97l0Ahu2efE', 'https://www.youtube.com/watch?v=HghMQgK6LnQ', 'https://www.youtube.com/watch?v=W0tEKKkWKKM', 534, 0, 'Reforço: Segurança e responsabilidade compartilhada', 'Reinforcement: Security and shared responsibility');

-- Fica só o que ainda está como no seed.
DELETE m FROM midia_032 m
LEFT JOIN resources r ON r.resource_id = m.resource_id AND CAST(r.resource_url AS BINARY) = CAST(m.antiga AS BINARY)
-- O 30 mantém o vídeo em português; o que o distingue do seed é ainda não ter o em inglês.
WHERE r.resource_id IS NULL OR (m.antiga = m.nova AND r.resource_url_en IS NOT NULL);

CREATE TABLE IF NOT EXISTS resource_progress_antes_032 (
    resource_progress_id INT PRIMARY KEY,
    student_id INT NOT NULL,
    resource_id INT NOT NULL,
    resource_url TEXT,
    perc_consumed INT, seconds_consumed INT, completed BOOLEAN, last_access DATETIME,
    watched_seconds INT, coverage_bitmap VARCHAR(100), coverage_perc INT,
    FOREIGN KEY (student_id) REFERENCES students(student_id) ON DELETE CASCADE ON UPDATE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

START TRANSACTION;

INSERT IGNORE INTO resource_progress_antes_032
SELECT p.resource_progress_id, p.student_id, p.resource_id, m.antiga, p.perc_consumed, p.seconds_consumed,
       p.completed, p.last_access, p.watched_seconds, p.coverage_bitmap, p.coverage_perc
FROM resource_progress p JOIN midia_032 m ON m.resource_id = p.resource_id
WHERE m.de_teste;

DELETE p FROM resource_progress p JOIN midia_032 m ON m.resource_id = p.resource_id WHERE m.de_teste;

-- O bitmap antigo é do vídeo antigo: com a marca, o player não o mistura com o novo, e quem
-- usa a versão em inglês (que em vários casos é o mesmo vídeo) continua de onde parou.
UPDATE resource_progress p JOIN midia_032 m ON m.resource_id = p.resource_id
SET p.media_ref = CONCAT('yt:', SUBSTRING(m.antiga, LOCATE('v=', m.antiga) + 2, 11))
WHERE NOT m.de_teste AND p.media_ref IS NULL;

UPDATE resources r JOIN midia_032 m ON m.resource_id = r.resource_id
SET r.resource_url = m.nova, r.resource_url_en = m.nova_en, r.duration_seconds = m.duracao,
    r.resource_title = m.titulo, r.resource_title_en = m.titulo_en;

-- O podcast do módulo 3 fala da invenção do Cálculo (derivadas e integrais, competência 4),
-- não de máximos e mínimos (6), que continua com vídeo, texto e quiz.
UPDATE resources r JOIN midia_032 m ON m.resource_id = r.resource_id
SET r.competency_id = 4 WHERE r.resource_id = 14 AND r.competency_id = 6;

COMMIT;
DROP TEMPORARY TABLE midia_032;
