# Confirmação de presença do casamento

Aplicação de confirmação de presença com frontend em Vue 3, API Node.js + Express e PostgreSQL.

- Cada convidado recebe um link individual e vê apenas o nome associado ao seu convite.
- A pessoa responde ao convite em um modal, confirmando ou não a presença.
- A primeira resposta é definitiva; respostas repetidas iguais não alteram o registro.
- Qualquer pessoa com o link individual pode visualizar e responder ao respectivo convite.
- Área administrativa em `/admin` (SPA), com login individual, dashboard, cadastro de usuários e de convidados.

## Modelo de dados

- `users`: `id`, `nome`, `username`, `email`, `phone` (opcional), `password`, `is_active`, `created_at`, `updated_at`, `deleted_at`
- `relationship`: `id`, `name`, `created_at`, `deleted_at` (relações válidas para convidados, ver `db/seed/relationship.sql`)
- `guests`: `id`, `name`, `social_name` (opcional), `phone` (opcional), `relationship` (FK para `relationship.id`), `confirmed_presence`, `presence_responded`, `created_at`, `updated_at`, `deleted_at`

Uma resposta pendente tem `presence_responded = false`; após a resposta, esse campo é `true` e `confirmed_presence` indica se a presença foi confirmada.

A exclusão é lógica (`deleted_at`). Todas as consultas ignoram registros com `deleted_at` preenchido. `db/schema.sql` é a fonte da verdade do modelo.

Nos bancos novos, os IDs de usuários, convidados e relações são inteiros gerados automaticamente; `guests.relationship` também é inteiro. A API continua aceitando bancos existentes com IDs UUID, inclusive com relações inteiras.

## API administrativa (`/api`)

Exige sessão (cookie `wc_session`), exceto login. Usuários inativos não conseguem entrar (login retorna 403 com `code: "inactive"`).

- `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- `GET|POST /api/users`, `GET|PUT|DELETE /api/users/:id` (listagem paginada, 15 por página; não é possível desativar ou excluir o próprio usuário)
- `GET /api/relationships`
- `GET|POST /api/guests`, `POST /api/guests/batch` (cadastro em lote, atômico), `GET|PUT|DELETE /api/guests/:id`
- `GET /api/guests/:id/invite`: retorna o caminho do convite individual, apenas para administradores autenticados.

## API pública

- `GET /api/public/invites/:ref`: consulta um convite por referência assinada.
- `POST /api/public/invites/:ref/confirm`: confirma a presença. A confirmação é idempotente.
- `POST /api/public/invites/:ref/decline`: registra uma resposta negativa. A repetição da mesma resposta é idempotente.

As respostas têm limite de tentativas. Uma tentativa de trocar a resposta retorna 409. A busca pública de convidados não está disponível.

## Estrutura

```
server.js              sobe o servidor local
api/index.js           entrada para a Vercel
src/app.js             API pública, arquivos Vue e rotas dos convites
src/api.js             API administrativa (/api): usuários, convidados e login
src/auth.js            hash de senha (scrypt) e sessão assinada
src/db.js              pool de conexão PostgreSQL e transações
frontend/src/          interfaces Vue do convite e do painel
frontend/index.html    entrada do frontend
dist/                  frontend compilado pelo Vite (gerado, não versionado)
vite.config.js         configuração do build do frontend
scripts/create-user.js cria usuários administrativos
scripts/mock-db.js     banco PGlite para testes locais (ver seção abaixo)
db/schema.sql          schema do banco (local e Neon)
db/seed/relationship.sql  relações iniciais
db/migrations/001_spec_v2.sql  migração do modelo antigo para o novo
db/migrations/003_guest_presence_response.sql  adiciona o registro de resposta ao convite
db/migrations/004_empty_database_integer_ids.sql  converte um banco UUID vazio para IDs inteiros
db/migrations/005_relationship_noivos.sql  adiciona a relação Noivos em bancos com IDs inteiros
db/local/setup_local.sql  setup manual do banco local (banco, tabelas e relações)
db/local/create_database.sql  cria o banco e o usuário da aplicação (usado pelo setup)
test/api.test.js       testes da API (node:test, banco PGlite em memória)
```

## Configuração

1. Copie `.env.example` para `.env` e preencha:
   - `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` e, opcionalmente, `DB_PORT` (padrão: 5432): dados de conexão do banco.
   - Como alternativa, use `DATABASE_URL` sem definir variáveis `DB_*`. Se ambas estiverem definidas, `DB_*` tem prioridade e precisa estar completo.
   - `SESSION_SECRET`: texto longo e aleatório, com pelo menos 32 caracteres. Ele é necessário para autenticação e convites.
   - `PGSSL=false` somente para banco local sem SSL.
2. Instale as dependências: `npm.cmd install` (no PowerShell, use `npm.cmd` se `npm` estiver bloqueado).

## Banco local (executar na máquina de banco)

Rode o script único de setup (cria banco, role, tabelas e relações):

```
psql -U postgres -h <host> -f db/local/setup_local.sql
```

Antes, defina a senha do role `wedding_app`: o `psql` vai pedir essa senha durante a execução (não fica gravada em arquivo).
O script usa `\ir`, `\prompt` e `\gexec`, então precisa ser executado pelo `psql`.

Para um banco que já existe (ex.: Neon), rode a migração `db/migrations/002_security_hardening.sql` para adicionar `users.session_version` e a tabela `rate_limits`.

Para um banco existente, pare a aplicação e execute `db/migrations/003_guest_presence_response.sql` antes de iniciar a nova versão. Ela preserva as confirmações existentes e mantém como pendentes os demais convidados; o formato dos IDs de relação não é alterado. O script pode ser executado novamente.

Se o schema UUID já foi executado em um banco novo e vazio, execute `db/migrations/004_empty_database_integer_ids.sql` antes do seed de relações. O script recusa bancos que já contenham usuários, convidados ou relações. Não o use para converter bancos com dados; eles continuam compatíveis.

## Mock do banco (PGlite, sem PostgreSQL instalado)

Para testes sem banco local, `scripts/mock-db.js` usa PGlite (PostgreSQL em WASM). Ele executa o próprio `db/schema.sql` e `db/seed/relationship.sql`, então o mock não diverge do schema de produção.

- `npm.cmd run mock-db`: cria o banco em memória e mostra as contagens.
- `npm.cmd run mock-db:serve`: sobe um servidor compatível com `pg` na porta `5433` (ou `MOCK_DB_PORT`). Para usar com a aplicação, configure `DB_HOST=127.0.0.1`, `DB_PORT=5433`, `DB_NAME=postgres`, `DB_USER=postgres`, `DB_PASSWORD=` e `PGSSL=false`, e defina `PGPOOL_MAX=1`. Alternativamente, remova as variáveis `DB_*` e use `DATABASE_URL=postgresql://postgres@127.0.0.1:5433/postgres`. O socket do PGlite aceita uma conexão por vez, então o pool precisa ter tamanho 1.
- `npm.cmd test`: roda os testes da API contra um PGlite em memória com IDs inteiros. Para testar usuários e convidados UUID com relações inteiras, use `$env:TEST_UUID_IDS='1'; npm.cmd test; Remove-Item Env:TEST_UUID_IDS`. Para testar todos os IDs UUID, defina também `$env:TEST_UUID_RELATIONSHIPS='1'` antes do teste e remova as duas variáveis depois.

Os dados do mock ficam só em memória e somem ao reiniciar. Para criar um usuário de teste, use `npm.cmd run create-user` apontando para o mock.

## Neon

1. Em um banco novo, execute `db/schema.sql` no SQL Editor do Neon (ou via `psql` com a `DATABASE_URL`) e depois `db/seed/relationship.sql`.
2. Em um banco que já tem o modelo antigo, execute `db/migrations/001_spec_v2.sql` (revise antes; ele altera a estrutura existente).
3. Crie o primeiro usuário admin:

```
npm.cmd run create-user -- <nome> <username> <email> <senha-com-10-ou-mais-caracteres> [telefone]
```

4. Cadastre as relações e os convidados pelo dashboard `/admin` (menu lateral: Usuários e Convidados).

## Rodar localmente

```
npm.cmd run dev
```

Acesse `http://localhost:3000`. O admin fica em `http://localhost:3000/admin`.

O comando `dev` compila o frontend antes de iniciar o servidor. Após editar arquivos em `frontend/`, reinicie o comando para gerar o frontend novamente. Para produção, execute `npm.cmd run build` antes de `npm.cmd start`.

## Deploy (Vercel)

- Configure as variáveis `DB_*` ou `DATABASE_URL` e `SESSION_SECRET` nas variáveis de ambiente do projeto. Para usar `DATABASE_URL`, não defina variáveis `DB_*`.
- `vercel.json` usa o preset Other, executa `npm run build`, publica os arquivos estáticos em `dist` e inclui `dist/**` no bundle da função. Rotas não encontradas nos arquivos estáticos são encaminhadas para `api/index.js`.

## Fluxo do link individual

1. No painel `/admin`, abra **Convidados** e selecione **Link** na linha da pessoa.
2. Copie e envie o link somente para o respectivo convidado.
3. Ao abrir o link, a pessoa vê apenas seu convite e pode confirmar ou não a presença. A primeira resposta é definitiva.

O link é gerado usando o domínio acessado no painel. Publique a aplicação em um endereço acessível aos convidados antes de enviá-lo: `localhost` só funciona na própria máquina.

## Limitações conhecidas

- Quem receber ou tiver acesso a um link individual pode visualizar e responder ao convite correspondente; não há autenticação adicional do convidado.
- Trocar `SESSION_SECRET` invalida os links já enviados. Excluir um convidado também invalida seu link.
- A resposta de presença só acontece pelo link público; o dashboard não altera a resposta.
