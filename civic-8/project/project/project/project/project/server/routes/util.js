// Shared helpers for the API routes.

export function badRequest(res, message, code = 400) {
  return res.status(code).json({ error: message });
}

export function isNonEmptyString(v, maxLen = 2000) {
  return typeof v === 'string' && v.trim().length > 0 && v.length <= maxLen;
}

export function isLang(v) {
  return v === 'en' || v === 'ta';
}
