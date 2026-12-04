const express = require('express');
const { query, withTransaction } = require('./db');
const {
  hashPassword,
  verifyPassword,
  verifyAgainstDummy,
  getSessionSecret,
  createSessionToken,
  parseSessionToken,
  createGuestRef,
  SESSION_TTL_MS,
  isRecordId,
} = require('./auth');
const { isBlocked, registerHit, clearHits } = require('./rate-limit');

const SESSION_COOKIE = 'wc_session';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PAGE_SIZE = 15;
const MIN_PASSWORD_LENGTH = 10;
const MAX_BATCH_SIZE = 200;
const INACTIVE_MESSAGE = 'Seu usuário está inativo. Peça ao administrador para reativar seu acesso.';
const LOGIN_WINDOW_MINUTES = 15;
const LOGIN_MAX_PER_USER = 5;
const LOGIN_MAX_PER_IP = 30;
const TOO_MANY_ATTEMPTS = 'Muitas tentativas de login. Aguarde alguns minutos e tente novamente.';

class ApiError extends Error {
  constructor(status, message, details = {}) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const router = express.Router();
router.use(express.json({ limit: '200kb' }));

function clean(value) {
  const text = String(value ?? '').trim();
  return text === '' ? null : text;
}

function isUuid(value) {
  return UUID_RE.test(String(value));
}

function readCookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return null;
}

function sessionCookie(req, value, maxAgeSeconds) {
  const secure = req.secure ? '; Secure' : '';
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure}`;
}

async function currentUser(req) {
  const session = parseSessionToken(readCookie(req, SESSION_COOKIE), getSessionSecret());
  if (!session || !isRecordId(session.userId)) return null;
  const { rows } = await query(
    `SELECT id, nome, username FROM users
     WHERE id::text = $1 AND deleted_at IS NULL AND is_active = true AND session_version = $2`,
    [session.userId.toLowerCase(), session.sessionVersion],
  );
  return rows[0] ?? null;
}

async function requireAuth(req, res, next) {
  const user = await currentUser(req);
  if (!user) return next(new ApiError(401, 'Sessão expirada. Faça login novamente.'));
  req.user = user;
  next();
}

// Auth

router.post('/auth/login', async (req, res) => {
  const secret = getSessionSecret();

  const username = clean(req.body?.username);
  const password = String(req.body?.password ?? '');
  if (!username || !password) throw new ApiError(400, 'Informe usuário e senha.');

  const userKey = `login-user:${username.toLowerCase()}`;
  const ipKey = `login-ip:${req.ip}`;
  if (
    await isBlocked(userKey, LOGIN_MAX_PER_USER, LOGIN_WINDOW_MINUTES)
    || await isBlocked(ipKey, LOGIN_MAX_PER_IP, LOGIN_WINDOW_MINUTES)
  ) {
    throw new ApiError(429, TOO_MANY_ATTEMPTS);
  }

  const { rows } = await query(
    `SELECT id, nome, username, password, is_active, session_version
     FROM users WHERE username = $1 AND deleted_at IS NULL`,
    [username],
  );
  const user = rows[0];
  // Sem usuário, ainda assim gasta o tempo de um hash para não revelar se o username existe.
  if (!user) verifyAgainstDummy(password);
  const passwordOk = user !== undefined && verifyPassword(password, user.password);
  if (!passwordOk) {
    await registerHit(userKey, LOGIN_WINDOW_MINUTES);
    await registerHit(ipKey, LOGIN_WINDOW_MINUTES);
    throw new ApiError(401, 'Usuário ou senha inválidos.');
  }
  if (!user.is_active) {
    throw new ApiError(403, INACTIVE_MESSAGE, { code: 'inactive' });
  }

  await clearHits(userKey);
  res.setHeader(
    'Set-Cookie',
    sessionCookie(req, createSessionToken(user.id, user.session_version, secret), SESSION_TTL_MS / 1000),
  );
  res.json({ user: { id: user.id, nome: user.nome, username: user.username } });
});

// Sair invalida o token atual (e os de outros dispositivos do mesmo usuário), não só o cookie deste navegador.
router.post('/auth/logout', async (req, res) => {
  const session = parseSessionToken(readCookie(req, SESSION_COOKIE), getSessionSecret());
  if (session && isRecordId(session.userId)) {
    await query(
      `UPDATE users SET session_version = session_version + 1 WHERE id::text = $1 AND session_version = $2`,
      [session.userId.toLowerCase(), session.sessionVersion],
    );
  }
  res.setHeader('Set-Cookie', sessionCookie(req, '', 0));
  res.status(204).end();
});

router.get('/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

router.use(requireAuth);

// Users

const USER_COLUMNS = 'id, nome, username, email, phone, is_active';

function parseUserInput(body, { requirePassword }) {
  const input = {
    nome: clean(body?.nome),
    username: clean(body?.username),
    email: clean(body?.email),
    phone: clean(body?.phone),
    is_active: typeof body?.is_active === 'boolean' ? body.is_active : true,
    password: null,
  };
  const fields = {};
  if (!input.nome) fields.nome = 'Nome é obrigatório.';
  if (!input.username) fields.username = 'Username é obrigatório.';
  if (!input.email) fields.email = 'E-mail é obrigatório.';
  else if (!EMAIL_RE.test(input.email)) fields.email = 'E-mail inválido.';

  const password = String(body?.password ?? '');
  if (requirePassword || password !== '') {
    if (password.length < MIN_PASSWORD_LENGTH) {
      fields.password = `A senha deve ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`;
    } else if (password !== String(body?.confirmPassword ?? '')) {
      fields.confirmPassword = 'As senhas não conferem.';
    }
  }
  if (!requirePassword && password !== '' && !String(body?.currentPassword ?? '')) {
    fields.currentPassword = 'Informe a senha atual do usuário para alterar a senha.';
  }

  if (Object.keys(fields).length) throw new ApiError(400, 'Revise os campos destacados.', { fields });
  if (password) input.password = hashPassword(password);
  return input;
}

async function findUser(id) {
  if (!isRecordId(id)) return null;
  const { rows } = await query(
    `SELECT ${USER_COLUMNS} FROM users WHERE id::text = $1 AND deleted_at IS NULL`,
    [String(id).toLowerCase()],
  );
  return rows[0] ?? null;
}

function requireFound(item, label) {
  if (!item) throw new ApiError(404, `${label} não encontrado.`);
  return item;
}

router.get('/users', async (req, res) => {
  const requestedPage = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const { rows: [{ total }] } = await query(
    `SELECT count(*)::int AS total FROM users WHERE deleted_at IS NULL`,
  );
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(requestedPage, totalPages);
  const { rows } = await query(
    `SELECT ${USER_COLUMNS} FROM users
     WHERE deleted_at IS NULL
     ORDER BY nome, id
     LIMIT $1 OFFSET $2`,
    [PAGE_SIZE, (page - 1) * PAGE_SIZE],
  );
  res.json({ items: rows, page, pageSize: PAGE_SIZE, total, totalPages });
});

router.get('/users/:id', async (req, res) => {
  res.json(requireFound(await findUser(req.params.id), 'Usuário'));
});

router.post('/users', async (req, res) => {
  const input = parseUserInput(req.body, { requirePassword: true });
  const { rows } = await query(
    `INSERT INTO users (nome, username, email, phone, password, is_active)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING ${USER_COLUMNS}`,
    [input.nome, input.username, input.email, input.phone, input.password, input.is_active],
  );
  res.status(201).json(rows[0]);
});

router.put('/users/:id', async (req, res) => {
  const current = requireFound(await findUser(req.params.id), 'Usuário');
  const input = parseUserInput(req.body, { requirePassword: false });
  if (current.id === req.user.id && !input.is_active) {
    throw new ApiError(400, 'Você não pode desativar o usuário com o qual está logado.');
  }
  if (input.password) {
    // Qualquer usuário logado pode trocar a senha de outro, mas só informando a senha atual dessa conta.
    const { rows: [stored] } = await query(`SELECT password FROM users WHERE id = $1`, [current.id]);
    const currentPassword = String(req.body?.currentPassword ?? '');
    if (!verifyPassword(currentPassword, stored.password)) {
      throw new ApiError(400, 'Revise os campos destacados.', {
        fields: { currentPassword: 'Senha atual incorreta.' },
      });
    }
  }
  const { rows } = await query(
    `UPDATE users
     SET nome = $2, username = $3, email = $4, phone = $5, is_active = $6,
         password = COALESCE($7, password),
         session_version = session_version + CASE WHEN $7::text IS NULL THEN 0 ELSE 1 END,
         updated_at = now()
     WHERE id = $1 AND deleted_at IS NULL
     RETURNING ${USER_COLUMNS}`,
    [current.id, input.nome, input.username, input.email, input.phone, input.is_active, input.password],
  );
  res.json(rows[0]);
});

router.delete('/users/:id', async (req, res) => {
  const current = requireFound(await findUser(req.params.id), 'Usuário');
  if (current.id === req.user.id) {
    throw new ApiError(400, 'Você não pode excluir o usuário com o qual está logado.');
  }
  await query(`UPDATE users SET deleted_at = now(), updated_at = now() WHERE id = $1`, [current.id]);
  res.status(204).end();
});

// Relationships

router.get('/relationships', async (req, res) => {
  const { rows } = await query(
    `SELECT id, name FROM relationship WHERE deleted_at IS NULL ORDER BY name`,
  );
  res.json({ items: rows });
});

// Guests

const GUEST_SELECT = `
  SELECT g.id, g.name, g.social_name, g.phone,
         g.relationship AS relationship_id, r.name AS relationship_name,
         g.confirmed_presence, g.presence_responded
  FROM guests g
  LEFT JOIN relationship r ON r.id = g.relationship AND r.deleted_at IS NULL
  WHERE g.deleted_at IS NULL`;

function parseGuestInput(body) {
  const relationship = clean(body?.relationship);
  const value = {
    name: clean(body?.name),
    social_name: clean(body?.social_name),
    phone: clean(body?.phone),
    relationship: relationship?.toLowerCase() ?? null,
  };
  const fields = {};
  if (!value.name) fields.name = 'Nome é obrigatório.';
  if (!value.relationship) fields.relationship = 'Relação é obrigatória.';
  else if (!isUuid(value.relationship)) {
    const number = Number(value.relationship);
    if (!/^-?\d+$/.test(value.relationship) || !Number.isInteger(number) || number < -2147483648 || number > 2147483647) {
      fields.relationship = 'Relação inválida.';
    } else {
      value.relationship = String(number);
    }
  }
  return { value, fields };
}

async function missingRelationships(ids) {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return [];
  const { rows } = await query(
    `SELECT id::text AS id FROM relationship WHERE deleted_at IS NULL AND id::text = ANY($1::text[])`,
    [unique],
  );
  const found = new Set(rows.map((row) => row.id));
  return unique.filter((id) => !found.has(id));
}

const RELATIONSHIP_NOT_FOUND = 'Relação não encontrada.';

async function findGuest(id) {
  if (!isRecordId(id)) return null;
  const { rows } = await query(`${GUEST_SELECT} AND g.id::text = $1`, [String(id).toLowerCase()]);
  return rows[0] ?? null;
}

router.get('/guests', async (req, res) => {
  const { rows } = await query(`${GUEST_SELECT} ORDER BY lower(g.name), g.id`);
  res.json({ items: rows });
});

router.get('/guests/:id', async (req, res) => {
  res.json(requireFound(await findGuest(req.params.id), 'Convidado'));
});

router.get('/guests/:id/invite', async (req, res) => {
  const guest = requireFound(await findGuest(req.params.id), 'Convidado');
  if (guest.presence_responded) {
    return res.status(409).json({ error: 'Este convidado já respondeu. O link não está mais disponível.' });
  }
  const ref = createGuestRef(guest.id, getSessionSecret());
  res.setHeader('Cache-Control', 'no-store');
  res.json({ path: `/convite/${encodeURIComponent(ref)}` });
});

router.post('/guests', async (req, res) => {
  const { value, fields } = parseGuestInput(req.body);
  if (Object.keys(fields).length) throw new ApiError(400, 'Revise os campos destacados.', { fields });
  if ((await missingRelationships([value.relationship])).length) {
    throw new ApiError(400, RELATIONSHIP_NOT_FOUND, { fields: { relationship: RELATIONSHIP_NOT_FOUND } });
  }
  const { rows } = await query(
    `INSERT INTO guests (name, social_name, phone, relationship)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [value.name, value.social_name, value.phone, value.relationship],
  );
  res.status(201).json(await findGuest(rows[0].id));
});

// Cadastro em lote: todos os convidados são gravados em uma única transação, cada um com seu id.
router.post('/guests/batch', async (req, res) => {
  const list = req.body?.guests;
  if (!Array.isArray(list) || list.length === 0) throw new ApiError(400, 'Informe ao menos um convidado.');
  if (list.length > MAX_BATCH_SIZE) {
    throw new ApiError(400, `Envie no máximo ${MAX_BATCH_SIZE} convidados por vez.`);
  }

  const errors = [];
  const parsed = [];
  list.forEach((item, index) => {
    const { value, fields } = parseGuestInput(item);
    if (Object.keys(fields).length) errors.push({ index, fields });
    else parsed.push({ index, value });
  });

  const missing = new Set(await missingRelationships(parsed.map((p) => p.value.relationship)));
  for (const { index, value } of parsed) {
    if (missing.has(value.relationship)) {
      errors.push({ index, fields: { relationship: RELATIONSHIP_NOT_FOUND } });
    }
  }
  if (errors.length) {
    errors.sort((a, b) => a.index - b.index);
    throw new ApiError(400, 'Revise os convidados destacados.', { errors });
  }

  const ids = await withTransaction(async (run) => {
    const inserted = [];
    for (const { value } of parsed) {
      const { rows } = await run(
        `INSERT INTO guests (name, social_name, phone, relationship)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [value.name, value.social_name, value.phone, value.relationship],
      );
      inserted.push(rows[0].id);
    }
    return inserted;
  });

  const { rows } = await query(`${GUEST_SELECT} AND g.id::text = ANY($1::text[]) ORDER BY g.name, g.id`, [ids.map(String)]);
  res.status(201).json({ items: rows });
});

// Presença não é editável aqui: ela só muda pela resposta do convidado.
router.put('/guests/:id', async (req, res) => {
  const current = requireFound(await findGuest(req.params.id), 'Convidado');
  const { value, fields } = parseGuestInput(req.body);
  if (Object.keys(fields).length) throw new ApiError(400, 'Revise os campos destacados.', { fields });
  if ((await missingRelationships([value.relationship])).length) {
    throw new ApiError(400, RELATIONSHIP_NOT_FOUND, { fields: { relationship: RELATIONSHIP_NOT_FOUND } });
  }
  await query(
    `UPDATE guests
     SET name = $2, social_name = $3, phone = $4, relationship = $5, updated_at = now()
     WHERE id = $1 AND deleted_at IS NULL`,
    [current.id, value.name, value.social_name, value.phone, value.relationship],
  );
  res.json(await findGuest(current.id));
});

router.post('/guests/:id/presence', async (req, res) => {
  const current = requireFound(await findGuest(req.params.id), 'Convidado');
  if (typeof req.body?.confirmed !== 'boolean') {
    throw new ApiError(400, 'Informe se a presença foi confirmada ou não.');
  }
  const { rowCount } = await query(
    `UPDATE guests SET confirmed_presence = $2, presence_responded = true, updated_at = now()
     WHERE id = $1 AND deleted_at IS NULL AND presence_responded = false`,
    [current.id, req.body.confirmed],
  );
  if (!rowCount) {
    throw new ApiError(409, 'Este convidado já respondeu e a resposta não pode ser alterada.');
  }
  res.json(await findGuest(current.id));
});

router.delete('/guests/:id', async (req, res) => {
  const current = requireFound(await findGuest(req.params.id), 'Convidado');
  await query(`UPDATE guests SET deleted_at = now(), updated_at = now() WHERE id = $1`, [current.id]);
  res.status(204).end();
});

// Erros

function duplicateMessage(constraint = '') {
  if (constraint.includes('email')) return 'Este e-mail já está cadastrado.';
  if (constraint.includes('username')) return 'Este username já está em uso.';
  if (constraint.includes('relationship')) return 'Esta relação já existe.';
  return 'Registro duplicado.';
}

router.use((req, res) => {
  res.status(404).json({ error: 'Rota não encontrada.' });
});

router.use((err, req, res, next) => {
  if (err instanceof ApiError) {
    return res.status(err.status).json({ error: err.message, ...err.details });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Corpo da requisição inválido.' });
  }
  if (err.code === '23505') {
    return res.status(409).json({ error: duplicateMessage(err.constraint) });
  }
  console.error(err);
  res.status(500).json({ error: 'Erro interno. Tente novamente.' });
});

module.exports = router;
