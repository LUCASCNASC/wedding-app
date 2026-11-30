-- Relações possíveis entre o noivo/noiva e os convidados (tabela relationship).
-- Execute depois de db/schema.sql. Os UUIDs são fixos para que a migração e os mocks usem os mesmos ids.

INSERT INTO relationship (id, name) VALUES
  ('c0000000-0000-4000-8000-000000000001', 'Família'),
  ('c0000000-0000-4000-8000-000000000002', 'Amigos'),
  ('c0000000-0000-4000-8000-000000000003', 'Trabalho'),
  ('c0000000-0000-4000-8000-000000000004', 'Faculdade'),
  ('c0000000-0000-4000-8000-000000000005', 'Vizinhos'),
  ('c0000000-0000-4000-8000-000000000006', 'Padrinhos e madrinhas'),
  ('c0000000-0000-4000-8000-000000000007', 'Outros')
ON CONFLICT (id) DO NOTHING;
