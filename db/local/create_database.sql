-- Banco local (PostgreSQL). Execute como superusuário (ex.: postgres) UMA vez.
-- Para o setup completo (banco + schema + relações), use db/local/setup_local.sql.
--
--   psql -U postgres -h <host-da-maquina-de-dev> -f db/local/setup_local.sql

SELECT 'CREATE DATABASE wedding_confirmation'
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'wedding_confirmation')\gexec

-- Usuário dedicado para a aplicação. O psql pede a senha (não fica gravada no arquivo).
\prompt 'Senha do role wedding_app (minimo 10 caracteres): ' app_password
SELECT format('CREATE ROLE wedding_app LOGIN PASSWORD %L', :'app_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'wedding_app')\gexec

GRANT CONNECT ON DATABASE wedding_confirmation TO wedding_app;

-- Permissões para as tabelas criadas depois por schema.sql (rodado pelo mesmo superusuário).
\c wedding_confirmation
GRANT USAGE ON SCHEMA public TO wedding_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE ON TABLES TO wedding_app;
