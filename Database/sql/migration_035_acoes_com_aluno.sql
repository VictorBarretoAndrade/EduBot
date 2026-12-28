-- ===========================================================================
-- MIGRAÇÃO 035 — registro do que a equipe fez com cada aluno.
--
-- student_actions: mensagem mandada, conversa registrada, alerta tratado, recado da
-- Learnia aprovado ou recusado, senha redefinida. Guarda quem fez e quando.
-- author_id sem FK: se a conta do professor sair, o registro do aluno continua.
--
-- APLIQUE ANTES de recriar o Flask.
-- IDEMPOTENTE. Volume existente:  bash deploy.sh migrar <este arquivo>
-- ===========================================================================
USE ova_db;

CREATE TABLE IF NOT EXISTS student_actions (
    action_id INT PRIMARY KEY AUTO_INCREMENT,
    student_id INT NOT NULL,
    author_id INT NULL,
    kind VARCHAR(30) NOT NULL,
    note TEXT NULL,
    outcome VARCHAR(20) NULL,
    intervention_id INT NULL,
    alert_id INT NULL,
    created_at DATETIME NOT NULL,
    INDEX idx_student_actions (student_id, created_at),
    FOREIGN KEY (student_id) REFERENCES students(student_id) ON DELETE CASCADE ON UPDATE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
