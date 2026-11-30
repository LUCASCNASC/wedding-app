-- Migra um banco criado com o schema anterior (password_hash, guests.relationship como texto,
-- guests.confirmed_at) para o schema de informations.md.
-- Execute uma vez, em um banco que já tenha o schema anterior. Depois rode db/seed/relationship.sql.
-- ATENÇÃO: confirmed_at é removida. Quem já confirmou continua com confirmed_presence = true.

BEGIN;

ALTER TABLE users RENAME COLUMN password_hash TO password;
ALTER TABLE users ADD COLUMN IF NOT EXISTS nome text;
UPDATE users SET nome = username WHERE nome IS NULL;
ALTER TABLE users ALTER COLUMN nome SET NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS relationship (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS relationship_name_active_uidx
  ON relationship (name) WHERE deleted_at IS NULL;

INSERT INTO relationship (id, name) VALUES
  ('c0000000-0000-4000-8000-000000000001', 'Família'),
  ('c0000000-0000-4000-8000-000000000002', 'Amigos'),
  ('c0000000-0000-4000-8000-000000000003', 'Trabalho'),
  ('c0000000-0000-4000-8000-000000000004', 'Faculdade'),
  ('c0000000-0000-4000-8000-000000000005', 'Vizinhos'),
  ('c0000000-0000-4000-8000-000000000006', 'Padrinhos e madrinhas'),
  ('c0000000-0000-4000-8000-000000000007', 'Outros')
ON CONFLICT (id) DO NOTHING;

ALTER TABLE guests ADD COLUMN IF NOT EXISTS relationship_id uuid REFERENCES relationship (id);

UPDATE guests SET relationship_id = CASE relationship
  WHEN 'family'  THEN 'c0000000-0000-4000-8000-000000000001'::uuid
  WHEN 'friends' THEN 'c0000000-0000-4000-8000-000000000002'::uuid
  WHEN 'work'    THEN 'c0000000-0000-4000-8000-000000000003'::uuid
  WHEN 'other'   THEN 'c0000000-0000-4000-8000-000000000007'::uuid
END;

ALTER TABLE guests DROP CONSTRAINT IF EXISTS guests_confirmation_consistent;
ALTER TABLE guests DROP COLUMN relationship;
ALTER TABLE guests DROP COLUMN IF EXISTS confirmed_at;
ALTER TABLE guests RENAME COLUMN relationship_id TO relationship;

COMMIT;
