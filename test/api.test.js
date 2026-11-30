const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const DB_PORT = 5544;

process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = String(DB_PORT);
process.env.DB_NAME = 'postgres';
process.env.DB_USER = 'postgres';
process.env.DB_PASSWORD = '';
delete process.env.DATABASE_URL;
process.env.PGSSL = 'false';
process.env.PGPOOL_MAX = '1';
process.env.SESSION_SECRET = 'test-secret-test-secret-test-secret-123';

const { PGlite } = require('@electric-sql/pglite');
const { PGLiteSocketServer } = require('@electric-sql/pglite-socket');
const { hashPassword } = require('../src/auth');

let db;
let dbServer;
let server;
let base;
let adminCookie;

const RELATIONSHIP_FAMILY = 'c0000000-0000-4000-8000-000000000001';

async function call(method, url, { body, cookie } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(`${base}${url}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
}

function userPayload(overrides = {}) {
  return {
    nome: 'Usuário Teste',
    username: 'usuario-teste',
    email: 'usuario@exemplo.com',
    phone: '',
    password: 'senha123456',
    confirmPassword: 'senha123456',
    is_active: true,
    ...overrides,
  };
}

test('configuração do banco prioriza DB_* e preserva DATABASE_URL como alternativa', () => {
  const env = { ...process.env };
  for (const name of ['DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD', 'DATABASE_URL']) {
    delete env[name];
  }
  const script = `
    const Module = require('module');
    const load = Module._load;
    Module._load = function (name, ...args) {
      if (name === 'pg') return { Pool: class {
        constructor(options) { console.log(JSON.stringify(options)); }
        on() {}
      } };
      return load.call(this, name, ...args);
    };
    require(${JSON.stringify(path.join(ROOT, 'src', 'db.js'))});
  `;
  const run = (values) => spawnSync(process.execPath, ['-e', script], {
    env: { ...env, ...values },
    encoding: 'utf8',
  });

  const url = 'postgresql://test:test@localhost/example';
  const fromUrl = run({ DATABASE_URL: url });
  assert.equal(fromUrl.status, 0, fromUrl.stderr);
  assert.equal(JSON.parse(fromUrl.stdout).connectionString, url);

  const fromFields = run({
    DATABASE_URL: url,
    DB_HOST: 'localhost',
    DB_NAME: 'wedding',
    DB_USER: 'app',
    DB_PASSWORD: 'pass@word:#',
  });
  assert.equal(fromFields.status, 0, fromFields.stderr);
  const options = JSON.parse(fromFields.stdout);
  assert.equal(options.host, 'localhost');
  assert.equal(options.port, 5432);
  assert.equal(options.database, 'wedding');
  assert.equal(options.user, 'app');
  assert.equal(options.password, 'pass@word:#');
  assert.equal(options.connectionString, undefined);

  const incomplete = run({ DATABASE_URL: url, DB_HOST: 'localhost' });
  assert.notEqual(incomplete.status, 0);
  assert.match(incomplete.stderr, /Configuração do banco incompleta/);

  const invalidPort = run({
    DB_HOST: 'localhost', DB_PORT: 'abc', DB_NAME: 'wedding', DB_USER: 'app', DB_PASSWORD: '',
  });
  assert.notEqual(invalidPort.status, 0);
  assert.match(invalidPort.stderr, /DB_PORT deve ser uma porta válida/);
});

before(async () => {
  db = await PGlite.create();
  for (const file of [
    path.join(ROOT, 'db', 'schema.sql'),
    path.join(ROOT, 'db', 'seed', 'relationship.sql'),
  ]) {
    await db.exec(fs.readFileSync(file, 'utf8'));
  }
  dbServer = new PGLiteSocketServer({ db, port: DB_PORT, host: '127.0.0.1' });
  await dbServer.start();

  server = require('../src/app').listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;

  await db.query(
    `INSERT INTO users (nome, username, email, password, is_active)
     VALUES ('Admin', 'admin', 'admin@exemplo.com', $1, true)`,
    [hashPassword('senha123456')],
  );
  const login = await call('POST', '/auth/login', {
    body: { username: 'admin', password: 'senha123456' },
  });
  assert.equal(login.status, 200);
  adminCookie = login.headers.get('set-cookie').split(';')[0];
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await dbServer.stop();
  await db.close();
});

test('login de usuário inativo informa o motivo', async () => {
  await call('POST', '/users', {
    body: userPayload({ username: 'inativo', email: 'inativo@exemplo.com', is_active: false }),
    cookie: adminCookie,
  });

  const res = await call('POST', '/auth/login', {
    body: { username: 'inativo', password: 'senha123456' },
  });

  assert.equal(res.status, 403);
  assert.equal(res.body.code, 'inactive');
  assert.match(res.body.error, /inativo/);
});

test('username duplicado retorna 409 com mensagem', async () => {
  const res = await call('POST', '/users', {
    body: userPayload({ username: 'admin', email: 'outro@exemplo.com' }),
    cookie: adminCookie,
  });

  assert.equal(res.status, 409);
  assert.match(res.body.error, /username/);
});

test('usuário não pode desativar a própria conta', async () => {
  const { rows } = await db.query(`SELECT id FROM users WHERE username = 'admin'`);
  const res = await call('PUT', `/users/${rows[0].id}`, {
    body: userPayload({ username: 'admin', email: 'admin@exemplo.com', is_active: false, password: '', confirmPassword: '' }),
    cookie: adminCookie,
  });

  assert.equal(res.status, 400);
  assert.match(res.body.error, /logado/);
});

test('lote com relação inválida não grava nenhum convidado', async () => {
  const res = await call('POST', '/guests/batch', {
    body: {
      guests: [
        { name: 'Válido', social_name: '', relationship: RELATIONSHIP_FAMILY, phone: '' },
        { name: 'Inválido', social_name: '', relationship: '00000000-0000-4000-8000-000000000000', phone: '' },
      ],
    },
    cookie: adminCookie,
  });

  assert.equal(res.status, 400);
  assert.equal(res.body.errors[0].index, 1);

  const { rows } = await db.query(`SELECT count(*)::int AS total FROM guests`);
  assert.equal(rows[0].total, 0);
});

test('trocar senha de outro usuário exige a senha atual', async () => {
  const created = await call('POST', '/users', {
    body: userPayload({ username: 'troca-senha', email: 'troca@exemplo.com' }),
    cookie: adminCookie,
  });
  assert.equal(created.status, 201);

  const res = await call('PUT', `/users/${created.body.id}`, {
    body: userPayload({ username: 'troca-senha', email: 'troca@exemplo.com', password: 'nova-senha-123', confirmPassword: 'nova-senha-123', currentPassword: 'senha-errada-123' }),
    cookie: adminCookie,
  });

  assert.equal(res.status, 400);
  assert.equal(res.body.fields.currentPassword, 'Senha atual incorreta.');
});

test('trocar senha com a senha atual revoga as sessões antigas do usuário', async () => {
  await call('POST', '/users', {
    body: userPayload({ username: 'sessao-antiga', email: 'sessao@exemplo.com' }),
    cookie: adminCookie,
  });
  const login = await call('POST', '/auth/login', {
    body: { username: 'sessao-antiga', password: 'senha123456' },
  });
  const oldCookie = login.headers.get('set-cookie').split(';')[0];
  const { rows } = await db.query(`SELECT id FROM users WHERE username = 'sessao-antiga'`);

  const res = await call('PUT', `/users/${rows[0].id}`, {
    body: userPayload({
      username: 'sessao-antiga',
      email: 'sessao@exemplo.com',
      password: 'nova-senha-123',
      confirmPassword: 'nova-senha-123',
      currentPassword: 'senha123456',
    }),
    cookie: adminCookie,
  });
  assert.equal(res.status, 200);

  const me = await call('GET', '/auth/me', { cookie: oldCookie });
  assert.equal(me.status, 401);
});

test('logout invalida o token da sessão', async () => {
  await call('POST', '/users', {
    body: userPayload({ username: 'saida', email: 'saida@exemplo.com' }),
    cookie: adminCookie,
  });
  const login = await call('POST', '/auth/login', {
    body: { username: 'saida', password: 'senha123456' },
  });
  const cookie = login.headers.get('set-cookie').split(';')[0];

  const out = await call('POST', '/auth/logout', { cookie });
  assert.equal(out.status, 204);

  const me = await call('GET', '/auth/me', { cookie });
  assert.equal(me.status, 401);
});

test('muitas tentativas de login bloqueiam o usuário mesmo com a senha certa', async () => {
  await call('POST', '/users', {
    body: userPayload({ username: 'bloqueio', email: 'bloqueio@exemplo.com' }),
    cookie: adminCookie,
  });

  for (let i = 0; i < 5; i += 1) {
    const res = await call('POST', '/auth/login', { body: { username: 'bloqueio', password: 'errada-123456' } });
    assert.equal(res.status, 401);
  }

  const blocked = await call('POST', '/auth/login', { body: { username: 'bloqueio', password: 'senha123456' } });
  assert.equal(blocked.status, 429);
});

test('convite não aceita o id bruto do convidado', async () => {
  const created = await call('POST', '/guests', {
    body: { name: 'João', social_name: '', relationship: RELATIONSHIP_FAMILY, phone: '' },
    cookie: adminCookie,
  });
  const root = base.replace(/\/api$/, '');

  const res = await fetch(`${root}/convite/${created.body.id}`);
  assert.equal(res.status, 404);
});

test('busca pública e confirmação preservam a presença sem expor o id', async () => {
  const created = await call('POST', '/guests', {
    body: { name: 'Convidada Busca Publica', relationship: RELATIONSHIP_FAMILY },
    cookie: adminCookie,
  });
  assert.equal(created.status, 201);

  const shortSearch = await call('GET', '/public/guests?q=Co');
  assert.equal(shortSearch.status, 400);

  const search = await call('GET', '/public/guests?q=Busca%20Publica');
  assert.equal(search.status, 200);
  assert.equal(search.body.items.length, 1);
  assert.equal(search.body.items[0].name, 'Convidada Busca Publica');
  assert.equal(search.body.items[0].id, undefined);
  const ref = search.body.items[0].ref;

  const invalid = await call('POST', `/public/invites/${created.body.id}/confirm`);
  assert.equal(invalid.status, 404);
  const malformedRef = `${ref.split('.')[0]}.${'é'.repeat(64)}`;
  const malformed = await call('GET', `/public/invites/${encodeURIComponent(malformedRef)}`);
  assert.equal(malformed.status, 404);
  const confirmation = await call('POST', `/public/invites/${encodeURIComponent(ref)}/confirm`);
  assert.equal(confirmation.status, 200);
  assert.equal(confirmation.body.confirmed_presence, true);

  const again = await call('POST', `/public/invites/${encodeURIComponent(ref)}/confirm`);
  assert.equal(again.body.confirmed_presence, true);
  const persisted = await call('GET', `/guests/${created.body.id}`, { cookie: adminCookie });
  assert.equal(persisted.body.confirmed_presence, true);
});

test('editar convidado não altera a confirmação de presença', async () => {

  const created = await call('POST', '/guests', {
    body: { name: 'Maria', social_name: '', relationship: RELATIONSHIP_FAMILY, phone: '' },
    cookie: adminCookie,
  });
  assert.equal(created.status, 201);
  await db.query(`UPDATE guests SET confirmed_presence = true WHERE id = $1`, [created.body.id]);

  const res = await call('PUT', `/guests/${created.body.id}`, {
    body: { name: 'Maria Silva', social_name: 'Mari', relationship: RELATIONSHIP_FAMILY, phone: '' },
    cookie: adminCookie,
  });

  assert.equal(res.status, 200);
  assert.equal(res.body.name, 'Maria Silva');
  assert.equal(res.body.confirmed_presence, true);
});
