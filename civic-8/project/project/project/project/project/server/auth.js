// Officer authentication (Batch 4). Passwords: crypto.scrypt + per-officer salt.
// Tokens: HMAC-signed "payload.signature" (payload = base64url JSON), SESSION_SECRET env,
// random per-boot when unset. 8h expiry. Login lockout: 5 failures / 15 min per username+IP.

import crypto from 'node:crypto';

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const LOCKOUT_LIMIT = 5;
const LOCKOUT_WINDOW_MS = 15 * 60_000;

let secret = null;
export function sessionSecret() {
  if (!secret) secret = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
  return secret;
}

// ---------- passwords ----------

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password, salt, expectedHash) {
  try {
    const { hash } = hashPassword(password, salt);
    return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(expectedHash, 'hex'));
  } catch {
    return false;
  }
}

// ---------- tokens ----------

const b64url = (buf) => Buffer.from(buf).toString('base64url');

function sign(payload) {
  return crypto.createHmac('sha256', sessionSecret()).update(payload).digest('base64url');
}

export function issueToken({ id, username, level, name, nowMs = Date.now() }) {
  const payload = b64url(JSON.stringify({ id, username, level, name, exp: nowMs + SESSION_TTL_MS }));
  return `${payload}.${sign(payload)}`;
}

// Returns the payload object, or null for a forged, malformed, or expired token.
export function verifyToken(token, nowMs = Date.now()) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = sign(payload);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data || typeof data.username !== 'string' || typeof data.exp !== 'number') return null;
    if (data.exp <= nowMs) return null;
    return data;
  } catch {
    return null;
  }
}

// ---------- login lockout ----------

// key -> array of failure timestamps (in-memory; a restart clears attempts, which is
// acceptable for a demo-scale deployment and keeps the schema untouched).
const failures = new Map();
setInterval(() => {
  const cutoff = Date.now() - LOCKOUT_WINDOW_MS;
  for (const [k, arr] of failures) { const keep = arr.filter((t) => t > cutoff); keep.length ? failures.set(k, keep) : failures.delete(k); }
}, 60_000).unref();

export function isLockedOut(username, ip, now = Date.now()) {
  const arr = failures.get(`${String(username).toLowerCase()}|${ip}`) || [];
  return arr.filter((t) => t > now - LOCKOUT_WINDOW_MS).length >= LOCKOUT_LIMIT;
}

export function recordFailure(username, ip, now = Date.now()) {
  const key = `${String(username).toLowerCase()}|${ip}`;
  const arr = (failures.get(key) || []).filter((t) => t > now - LOCKOUT_WINDOW_MS);
  arr.push(now);
  failures.set(key, arr);
}

export function clearFailures(username, ip) {
  failures.delete(`${String(username).toLowerCase()}|${ip}`);
}

export function _resetAuthState() {
  failures.clear();
}

export const AUTH_TTL_MS = SESSION_TTL_MS;
export const LOCKOUT = { LIMIT: LOCKOUT_LIMIT, WINDOW_MS: LOCKOUT_WINDOW_MS };
