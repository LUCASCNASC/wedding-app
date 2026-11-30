-- Schema do casamento (PostgreSQL 13+). Idempotente: pode rodar mais de uma vez.
-- Para bancos criados com o schema anterior, use db/migrations/001_spec_v2.sql.

CREATE TABLE IF NOT EXISTS users (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome        text NOT NULL,
  username    text NOT NULL,
  email       text NOT NULL,
  phone       text,
  password    text NOT NULL,
  is_active   boolean NOT NULL DEFAULT true,
  session_version integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz
);

-- Unicidade apenas entre registros ativos (exclusão lógica libera o username/email).
CREATE UNIQUE INDEX IF NOT EXISTS users_username_active_uidx
  ON users (username) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS users_email_active_uidx
  ON users (email) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS relationship (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS relationship_name_active_uidx
  ON relationship (name) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS guests (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name               text NOT NULL,
  social_name        text,
  phone              text,
  relationship       uuid REFERENCES relationship (id),
  confirmed_presence boolean NOT NULL DEFAULT false,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  deleted_at         timestamptz
);

CREATE INDEX IF NOT EXISTS guests_name_active_idx
  ON guests (name) WHERE deleted_at IS NULL;

-- Contadores de tentativas (login e páginas públicas). Compartilhado pelo banco para funcionar em serverless.
CREATE TABLE IF NOT EXISTS rate_limits (
  key           text PRIMARY KEY,
  hits          integer NOT NULL DEFAULT 0,
  window_start  timestamptz NOT NULL DEFAULT now()
);
