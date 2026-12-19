-- ===========================================================================
-- MIGRAÇÃO 030 — registro do gasto com IA (teto TOTAL, EDUBOT_AI_TOTAL_BUDGET_USD).
--
-- ai_usage: uma linha por chamada PAGA à LLM, gravada em llm.messages_create (o único
-- ponto por onde todas passam). Não usa agent_decisions porque lá a linha some com a
-- conta do aluno (ON DELETE CASCADE) e nem toda chamada paga vira uma decisão.
-- Sem dado pessoal: só modelo, tokens e custo. Horários em UTC.
--
-- IDEMPOTENTE. Volume existente:
--   docker exec -i ova_db mysql -ueduardo -pPassword-1 ova_db \
--     < Database/sql/migration_030_gasto_ia.sql
-- ===========================================================================
USE ova_db;

CREATE TABLE IF NOT EXISTS ai_usage (
    usage_id BIGINT PRIMARY KEY AUTO_INCREMENT,
    created_at DATETIME NOT NULL,
    model_id VARCHAR(120) NULL,
    input_tokens INT NOT NULL DEFAULT 0,
    output_tokens INT NOT NULL DEFAULT 0,
    cost_usd DOUBLE NOT NULL DEFAULT 0,
    INDEX idx_ai_usage_created (created_at)
) CHARACTER SET utf8mb4;
