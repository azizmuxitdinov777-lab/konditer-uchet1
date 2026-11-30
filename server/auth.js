import crypto from 'node:crypto';
import { q, one } from './db.js';

// Секрет сессий: из SESSION_SECRET, иначе генерируется один раз и хранится в БД,
// чтобы перезапуски сервера (на бесплатном Render — частые) не разлогинивали пользователей.
let SECRET = process.env.SESSION_SECRET || '';
export async function initSecret() {
  if (SECRET) return;
  const row = await one("SELECT value FROM settings WHERE key='session_secret'");
  if (row?.value) { SECRET = row.value; return; }
  SECRET = crypto.randomBytes(32).toString('hex');
  await q("INSERT INTO settings(key,value) VALUES ('session_secret',$1) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value", [SECRET]);
}
const COOKIE = 'sid';
const TTL_MS = 30 * 24 * 3600 * 1000; // 30 дней

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(pw, stored) {
  const [, salt, hash] = String(stored).split('$');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(pw, salt, 64);
  const ref = Buffer.from(hash, 'hex');
  return ref.length === test.length && crypto.timingSafeEqual(ref, test);
}

const sign = data => crypto.createHmac('sha256', SECRET).update(data).digest('base64url');

export function setSession(res, userId) {
  const payload = Buffer.from(JSON.stringify({ u: userId, e: Date.now() + TTL_MS })).toString('base64url');
  res.cookie(COOKIE, `${payload}.${sign(payload)}`, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: TTL_MS,
    path: '/',
  });
}

export function clearSession(res) {
  res.clearCookie(COOKIE, { path: '/' });
}

function readCookie(req) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return decodeURIComponent(v.join('='));
  }
  return null;
}

export async function loadUser(req, _res, next) {
  req.user = null;
  const token = readCookie(req);
  if (token) {
    const [payload, sig] = token.split('.');
    if (payload && sig) {
      const expected = sign(payload);
      if (expected.length === sig.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) {
        try {
          const { u, e } = JSON.parse(Buffer.from(payload, 'base64url').toString());
          if (e > Date.now()) {
            req.user = await one('SELECT id, login, name, role FROM users WHERE id=$1 AND active', [u]);
          }
        } catch { /* битый токен — просто не авторизован */ }
      }
    }
  }
  next();
}

export function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход' });
  next();
}

export function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход' });
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Доступно только администратору' });
  next();
}

// Простая защита от подбора пароля: 10 попыток за 15 минут с одного IP.
const attempts = new Map();
export function loginLimiter(req, res, next) {
  const key = req.ip;
  const now = Date.now();
  const rec = attempts.get(key) || { n: 0, t: now };
  if (now - rec.t > 15 * 60 * 1000) { rec.n = 0; rec.t = now; }
  rec.n += 1;
  attempts.set(key, rec);
  if (rec.n > 10) return res.status(429).json({ error: 'Слишком много попыток. Попробуйте через 15 минут.' });
  next();
}
export const resetLimiter = req => attempts.delete(req.ip);

export async function ensureAdmin() {
  const row = await one('SELECT COUNT(*)::int AS n FROM users');
  if (row.n > 0) return;
  const login = process.env.ADMIN_LOGIN || 'admin';
  let password = process.env.ADMIN_PASSWORD;
  if (!password) {
    password = crypto.randomBytes(6).toString('base64url');
    console.log(`\n  Создан администратор: логин "${login}", пароль "${password}" (задайте ADMIN_PASSWORD, чтобы выбрать свой)\n`);
  }
  await q('INSERT INTO users(login, name, role, pass_hash) VALUES ($1,$2,$3,$4)', [login, 'Администратор', 'admin', hashPassword(password)]);
}
