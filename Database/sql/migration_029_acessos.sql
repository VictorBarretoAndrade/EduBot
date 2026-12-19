-- ===========================================================================
-- MIGRAÇÃO 029 — registro de acessos ("quem está usando a aplicação").
--
-- access_log: uma linha por entrada (Google, RA + senha ou demo sem login) e, para
-- quem segue com a sessão aberta (o token vale 7 dias), uma linha por dia de uso.
-- O e-mail é copiado no momento do acesso, já verificado pelo Google.
--
-- Dado pessoal (LGPD): ON DELETE CASCADE, então excluir a conta apaga os acessos.
-- Horários em UTC. Quem lê: só os e-mails de EDUBOT_OWNER_EMAILS (GET /auth/accesses).
--
-- IDEMPOTENTE. Volume existente:
--   docker exec -i ova_db mysql -ueduardo -pPassword-1 ova_db \
--     < Database/sql/migration_029_acessos.sql
-- ===========================================================================
USE ova_db;

CREATE TABLE IF NOT EXISTS access_log (
    access_id BIGINT PRIMARY KEY AUTO_INCREMENT,
    student_id INT NOT NULL,
    method VARCHAR(10) NOT NULL,
    email VARCHAR(254) NULL,
    accessed_at DATETIME NOT NULL,
    INDEX idx_access_student (student_id, accessed_at),
    FOREIGN KEY (student_id) REFERENCES students(student_id) ON DELETE CASCADE ON UPDATE CASCADE
) CHARACTER SET utf8mb4;
