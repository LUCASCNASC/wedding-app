const path = require('path');
const express = require('express');
const { query } = require('./db');
const api = require('./api');
const { getSessionSecret, parseGuestRef, isRecordId } = require('./auth');
const { isBlocked, registerHit } = require('./rate-limit');

const app = express();
// Um único salto (proxy da Vercel): evita que o cliente forje X-Forwarded-For para burlar o limite por IP.
app.set('trust proxy', 1);
app.use(express.urlencoded({ extended: false }));

app.use((req, res, next) => {
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "object-src 'none'",
  ].join('; '));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

const FRONTEND_DIR = path.join(__dirname, '..', 'dist');
const CONFIRM_RATE = { max: 20, windowMinutes: 10 };

function sendNotFound(res) {
  res.status(404).send(page('Não encontrado', '<p>Convite não encontrado.</p>'));
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function page(title, body) {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 720px; margin: 2rem auto; padding: 0 1rem; color: #333; }
  .guest { display: flex; justify-content: space-between; align-items: center; gap: 1rem; padding: .75rem 0; border-bottom: 1px solid #eee; }
  button { padding: .5rem 1rem; border: 0; border-radius: 6px; background: #7a4e6d; color: #fff; cursor: pointer; font-size: 1rem; }
  button.secondary { background: #ddd; color: #333; }
  input, select { padding: .5rem; font-size: 1rem; box-sizing: border-box; }
  input[type=text], input[type=search], input[type=password], input[type=email], input[type=tel] { width: 100%; }
  .ok { color: #2e7d32; font-weight: 600; }
  .error { color: #b00020; }
  .muted { color: #777; font-size: .9rem; }
  dialog { border: 0; border-radius: 10px; padding: 1.5rem; max-width: 90vw; }
  dialog::backdrop { background: rgba(0, 0, 0, .4); }
  .actions { display: flex; gap: .5rem; justify-content: flex-end; margin-top: 1rem; }
  table { width: 100%; border-collapse: collapse; font-size: .95rem; }
  th, td { text-align: left; padding: .4rem; border-bottom: 1px solid #eee; }
  .box { background: #f7f4f6; padding: 1rem; border-radius: 8px; margin: 1rem 0; }
  form.inline { display: flex; gap: .5rem; flex-wrap: wrap; align-items: center; }
</style>
</head>
<body>
${body}
</body>
</html>`;
}

async function getGuest(id) {
  if (!isRecordId(id)) return null;
  const { rows } = await query(
    `SELECT id, name, confirmed_presence, presence_responded
     FROM guests
     WHERE id::text = $1 AND deleted_at IS NULL`,
    [String(id).toLowerCase()],
  );
  return rows[0] ?? null;
}

function publicGuest(guest, ref) {
  return {
    name: guest.name,
    confirmed_presence: guest.confirmed_presence,
    presence_responded: guest.presence_responded,
    ref,
  };
}

async function recordGuestResponse(guestId, confirmed) {
  const { rows } = await query(
    `UPDATE guests SET confirmed_presence = $2, presence_responded = true, updated_at = now()
     WHERE id::text = $1 AND deleted_at IS NULL AND presence_responded = false
     RETURNING name, confirmed_presence, presence_responded`,
    [String(guestId).toLowerCase(), confirmed],
  );
  return rows[0] ?? await getGuest(guestId);
}

const publicApi = express.Router();

publicApi.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

publicApi.get('/invites/:ref', async (req, res) => {
  const guest = await getGuest(parseGuestRef(req.params.ref, getSessionSecret()) ?? '');
  if (!guest) return res.status(404).json({ error: 'Convite não encontrado.' });
  res.json(publicGuest(guest, req.params.ref));
});

async function respondToInvite(req, res, confirmed) {
  const guestId = parseGuestRef(req.params.ref, getSessionSecret());
  if (!guestId) return res.status(404).json({ error: 'Convite não encontrado.' });
  const confirmKey = `public-confirm:${req.ip}`;
  if (await isBlocked(confirmKey, CONFIRM_RATE.max, CONFIRM_RATE.windowMinutes)) {
    return res.status(429).json({ error: 'Muitas tentativas em pouco tempo. Aguarde alguns minutos.' });
  }
  await registerHit(confirmKey, CONFIRM_RATE.windowMinutes);
  const guest = await recordGuestResponse(guestId, confirmed);
  if (!guest) return res.status(404).json({ error: 'Convite não encontrado.' });
  if (guest.confirmed_presence !== confirmed) {
    return res.status(409).json({
      error: 'Este convite já recebeu uma resposta e não pode ser alterado.',
      guest: publicGuest(guest, req.params.ref),
    });
  }
  res.json(publicGuest(guest, req.params.ref));
}

publicApi.post('/invites/:ref/confirm', (req, res) => respondToInvite(req, res, true));
publicApi.post('/invites/:ref/decline', (req, res) => respondToInvite(req, res, false));

publicApi.use((req, res) => {
  res.status(404).json({ error: 'Rota não encontrada.' });
});

publicApi.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Erro interno. Tente novamente.' });
});

app.use('/api/public', publicApi);
app.use('/api', api);
app.use(express.static(FRONTEND_DIR, { index: false }));

function sendFrontend(res) {
  res.sendFile(path.join(FRONTEND_DIR, 'index.html'));
}

app.get(['/', '/admin', '/admin/'], (req, res) => sendFrontend(res));

app.get('/convite/:ref', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  const guest = await getGuest(parseGuestRef(req.params.ref, getSessionSecret()) ?? '');
  if (!guest) return sendNotFound(res);
  sendFrontend(res);
});

app.post('/convite/confirmar', async (req, res) => {
  const guestId = parseGuestRef(req.body?.ref, getSessionSecret());
  if (!guestId) return sendNotFound(res);

  const confirmKey = `public-confirm:${req.ip}`;
  if (await isBlocked(confirmKey, CONFIRM_RATE.max, CONFIRM_RATE.windowMinutes)) {
    return res.status(429).send(page('Aguarde', '<p>Muitas tentativas em pouco tempo. Aguarde alguns minutos.</p>'));
  }
  await registerHit(confirmKey, CONFIRM_RATE.windowMinutes);

  const guest = await recordGuestResponse(guestId, true);
  if (!guest) return sendNotFound(res);
  if (!guest.confirmed_presence) {
    return res.status(409).send(page('Resposta já registrada', '<p>Este convite já recebeu uma resposta e não pode ser alterado.</p>'));
  }

  res.redirect(`/convite/${encodeURIComponent(req.body.ref)}`);
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).send(page('Erro', '<p>Algo deu errado. Tente novamente.</p>'));
});

module.exports = app;
