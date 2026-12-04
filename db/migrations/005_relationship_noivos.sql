-- Para bancos com IDs inteiros. Execute no banco local e, separadamente, no Neon.
BEGIN;

INSERT INTO relationship (id, name) OVERRIDING SYSTEM VALUE VALUES (8, 'Noivos');

DO $$
DECLARE
  seq text := pg_get_serial_sequence('relationship', 'id');
BEGIN
  IF seq IS NOT NULL THEN
    PERFORM setval(seq, GREATEST((SELECT MAX(id) FROM relationship), nextval(seq)));
  END IF;
END $$;

COMMIT;
