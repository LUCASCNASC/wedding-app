-- Execute com a aplicação parada, antes de iniciar a nova versão.
-- Preserva confirmações existentes e mantém os demais convidados pendentes.
BEGIN;

ALTER TABLE guests ADD COLUMN IF NOT EXISTS presence_responded boolean NOT NULL DEFAULT false;

UPDATE guests SET presence_responded = true
WHERE confirmed_presence = true AND presence_responded = false;

COMMIT;
