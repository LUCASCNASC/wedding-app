-- Migração de segurança: revogação de sessão e limite de tentativas.
-- Idempotente. Rodar uma vez no banco existente (Neon) antes de publicar esta versão.

ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS rate_limits (
  key           text PRIMARY KEY,
  hits          integer NOT NULL DEFAULT 0,
  window_start  timestamptz NOT NULL DEFAULT now()
);
