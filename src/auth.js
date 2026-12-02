const crypto = require('crypto');

const KEY_LENGTH = 64;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const MIN_SECRET_LENGTH = 32;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRecordId(value) {
  const id = String(value);
  return UUID_RE.test(id) || (/^[1-9]\d*$/.test(id) && Number(id) <= 2147483647);
}

// Hash usado quando o usuário não existe, para o login levar o mesmo tempo nos dois casos.
let DUMMY_HASH = null;

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, KEY_LENGTH).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifyPassword(password, stored) {
  const [scheme, salt, hashHex] = String(stored ?? '').split('$');
  if (scheme !== 'scrypt' || !salt || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, salt, expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

function verifyAgainstDummy(password) {
  return verifyPassword(password, dummyHash());
}

function dummyHash() {
  if (!DUMMY_HASH) {
    DUMMY_HASH = hashPassword(crypto.randomBytes(16).toString('hex'));
  }
  return DUMMY_HASH;
}

function getSessionSecret() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`SESSION_SECRET ausente ou com menos de ${MIN_SECRET_LENGTH} caracteres.`);
  }
  return secret;
}

function sign(payload, secret) {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

function safeEqual(a, b) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

// O token carrega a versão da sessão: ao sair ou trocar a senha, a versão no banco muda e o token deixa de valer.
function createSessionToken(userId, sessionVersion, secret, now = Date.now()) {
  const payload = `${userId}.${now + SESSION_TTL_MS}.${sessionVersion}`;
  return `${payload}.${sign(payload, secret)}`;
}

function parseSessionToken(token, secret, now = Date.now()) {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 4) return null;
  const [userId, expiresAt, sessionVersion, mac] = parts;
  if (!safeEqual(mac, sign(`${userId}.${expiresAt}.${sessionVersion}`, secret))) return null;
  if (Number(expiresAt) <= now) return null;
  return { userId, sessionVersion: Number(sessionVersion) };
}

// Referência assinada: a codificação do ID é reversível, mas a assinatura impede sua alteração.
function createGuestRef(guestId, secret) {
  const encoded = Buffer.from(String(guestId)).toString('base64url');
  return `${encoded}.${sign(`guest-ref:${guestId}`, secret)}`;
}

function parseGuestRef(ref, secret) {
  const [encoded, mac] = String(ref ?? '').split('.');
  if (!encoded || !mac) return null;
  const guestId = Buffer.from(encoded, 'base64url').toString();
  if (!safeEqual(mac, sign(`guest-ref:${guestId}`, secret))) return null;
  return guestId;
}

module.exports = {
  hashPassword,
  verifyPassword,
  verifyAgainstDummy,
  getSessionSecret,
  createSessionToken,
  parseSessionToken,
  createGuestRef,
  parseGuestRef,
  SESSION_TTL_MS,
  isRecordId,
};
