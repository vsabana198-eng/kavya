// Per-device (x-client-id) and per-IP sliding-window limits for filing actions.
// Separate from the global rate limiter in index.js: this one is about spam, not load.

const FILE_LIMIT_PER_HOUR = parseInt(process.env.FILE_LIMIT_PER_HOUR || '20', 10);
const ACTION_LIMIT_PER_HOUR = parseInt(process.env.ACTION_LIMIT_PER_HOUR || '30', 10);
const HOUR = 60 * 60 * 1000;

// key -> array of timestamps
const buckets = new Map();

function prune(key, now) {
  const arr = (buckets.get(key) || []).filter((t) => t > now - HOUR);
  if (arr.length) buckets.set(key, arr); else buckets.delete(key);
  return arr;
}

function hit(key, now) {
  const arr = prune(key, now);
  arr.push(now);
  buckets.set(key, arr);
  return arr.length;
}

function count(key, now) {
  return prune(key, now).length;
}

setInterval(() => {
  const cutoff = Date.now() - HOUR;
  for (const [k, arr] of buckets) {
    const keep = arr.filter((t) => t > cutoff);
    if (keep.length) buckets.set(k, keep); else buckets.delete(k);
  }
}, 5 * 60_000).unref();

export function deviceKey(req) {
  const v = String(req.get('x-client-id') || '').trim();
  return v && v.length <= 80 ? `d:${v}` : null;
}

export function ipKey(req) {
  return `i:${req.ip || 'anon'}`;
}

export const limits = { FILE_LIMIT_PER_HOUR, ACTION_LIMIT_PER_HOUR };

// Sliding-window limiter middleware factory. kind: 'file' | 'action'.
// Device limit is the primary one; the IP limit is 10x looser as a backstop
// (a whole venue may share one Wi-Fi IP).
export function actionLimit(kind) {
  const base = kind === 'file' ? FILE_LIMIT_PER_HOUR : ACTION_LIMIT_PER_HOUR;
  return (req, res, next) => {
    const now = Date.now();
    const dk = deviceKey(req);
    const dLimit = base;
    const iLimit = base * 10;

    if (dk && count(dk, now) >= dLimit) {
      return res.status(429).json({ error: 'FILING_LIMIT', limit: dLimit, windowHours: 1 });
    }
    if (count(ipKey(req), now) >= iLimit) {
      return res.status(429).json({ error: 'FILING_LIMIT', limit: iLimit, windowHours: 1 });
    }
    if (dk) hit(dk, now);
    hit(ipKey(req), now);
    next();
  };
}

export function _resetLimits() {
  buckets.clear();
}
