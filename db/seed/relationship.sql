-- Relações possíveis entre o noivo/noiva e os convidados (tabela relationship).
-- Execute depois de db/schema.sql. Os IDs são fixos para os bancos novos.

INSERT INTO relationship (id, name) VALUES
  (1, 'Família'),
  (2, 'Amigos'),
  (3, 'Trabalho'),
  (4, 'Faculdade'),
  (5, 'Vizinhos'),
  (6, 'Padrinhos e madrinhas'),
  (7, 'Outros'),
  (8, 'Noivos')
ON CONFLICT (id) DO NOTHING;

SELECT setval(pg_get_serial_sequence('relationship', 'id'),
              GREATEST(COALESCE((SELECT MAX(id) FROM relationship), 0),
                       nextval(pg_get_serial_sequence('relationship', 'id'))));
