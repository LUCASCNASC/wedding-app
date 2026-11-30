-- Setup manual do banco local (PostgreSQL 13+).
-- Rode UMA vez como superusuário (ex.: postgres). Pode ser executado de qualquer pasta:
--
--   psql -U postgres -h <host-da-maquina-de-dev> -f db/local/setup_local.sql
--
-- O psql vai pedir a senha do role wedding_app durante a execução.
-- Idempotente: pode ser executado de novo sem erro.

-- Cria o banco e o usuário da aplicação (e conecta em wedding_confirmation).
\ir create_database.sql

-- Tabelas users, relationship e guests.
\ir ../schema.sql

-- Relações iniciais (Família, Amigos, Trabalho, ...).
\ir ../seed/relationship.sql
