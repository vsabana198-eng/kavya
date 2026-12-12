// Thin API client: every request carries lang so the backend stays bilingual-ready.
// It NEVER returns null/undefined for a "successful" call: a static host that answers
// /api/* with index.html (HTTP 200) is detected and reported as BACKEND_UNAVAILABLE.

const API_BASE = (import.meta.env && import.meta.env.VITE_API_BASE) || '';
const TIMEOUT_MS = 8000;

// One stable anonymous id per device, sent on EVERY request so the server can rate-limit
// per device and detect the same phone filing the same complaint twice.
export function _clientIdStatic() {
  try {
    let v = localStorage.getItem('civicladder.clientId');
    if (!v) { v = 'c-' + Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('civicladder.clientId', v); }
    return v;
  } catch { return 'c-anon'; }
}

function apiError(code, extra = {}) {
  const e = new Error(code);
  e.code = code; // NETWORK_ERROR | TIMEOUT | BACKEND_UNAVAILABLE | HTTP_ERROR | <server error code>
  Object.assign(e, extra);
  return e;
}

async function request(path, options = {}, lang = 'en', { retryGet = true } = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const attempt = async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    let res;
    try {
      res = await fetch(`${API_BASE}${path}`, {
        ...options,
        signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', 'Accept-Language': lang, 'x-client-id': _clientIdStatic(), ...(options.headers || {}) },
      });
    } catch (e) {
      throw apiError(e && e.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERROR');
    } finally {
      clearTimeout(timer);
    }
    const text = await res.text();
    let body = null;
    try { body = JSON.parse(text); } catch { /* not JSON */ }
    if (body === null || typeof body !== 'object') {
      // e.g. Netlify/static hosting returning index.html for /api/* with status 200
      throw apiError('BACKEND_UNAVAILABLE', { status: res.status });
    }
    if (!res.ok) throw apiError(body.error || 'HTTP_ERROR', { status: res.status });
    return body;
  };
  try {
    return await attempt();
  } catch (e) {
    const transient = e.code === 'NETWORK_ERROR' || e.code === 'TIMEOUT';
    if (method === 'GET' && retryGet && transient) {
      await new Promise((r) => setTimeout(r, 500));
      return attempt();
    }
    if (method === 'POST' && path === '/api/complaints' && transient && (options._retryCount || 0) < 2) {
      // Safe to auto-retry: the request_id makes the server replay instead of duplicating.
      await new Promise((r) => setTimeout(r, 700));
      return request(path, { ...options, _retryCount: (options._retryCount || 0) + 1 }, lang, { retryGet });
    }
    throw e;
  }
}

export function interpret(text, lang, knownIds, alternatives = [], context = undefined) {
  return request('/api/interpret', { method: 'POST', body: JSON.stringify({ text, lang, knownIds, alternatives, ...(context ? { context } : {}) }) }, lang);
}

// One request_id per filing attempt; the same id is reused on every retry of the same
// category|location|severity until the server accepts it, so a retry never duplicates.
export function newRequestId() {
  return 'r-' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
}

export function createComplaint(payload, lang) {
  return request('/api/complaints', { method: 'POST', body: JSON.stringify({ ...payload, lang }) }, lang);
}

export function getComplaint(id, lang) {
  return request(`/api/complaints/${encodeURIComponent(id)}`, {}, lang);
}

export function getComplaints(ids, lang) {
  return request(`/api/complaints?ids=${encodeURIComponent(ids.join(','))}`, {}, lang);
}

export function resolveComplaint(id, lang) {
  return request(`/api/complaints/${encodeURIComponent(id)}/resolve`, { method: 'POST' }, lang);
}

export function demoAdvance(days, lang) {
  return request('/api/demo/advance', { method: 'POST', body: JSON.stringify({ days }) }, lang);
}

export function demoReset(lang) {
  return request('/api/demo/reset', { method: 'POST' }, lang);
}

export function getClock(lang) {
  return request('/api/clock', {}, lang);
}

export async function health() {
  const body = await request('/api/health', {}, 'en', { retryGet: false });
  if (!body.ok) throw apiError('BACKEND_UNAVAILABLE');
  return body;
}

// ---- finale additions ----
export const advanceComplaint = (id, days) => request(`/api/complaints/${encodeURIComponent(id)}/advance`, { method: 'POST', body: JSON.stringify({ days }) });
export const verifyComplaint = (id, fixed) => request(`/api/complaints/${encodeURIComponent(id)}/verify`, { method: 'POST', body: JSON.stringify({ fixed }) });
export const supportComplaint = (id, clientId) => request(`/api/complaints/${encodeURIComponent(id)}/support`, { method: 'POST', body: JSON.stringify({ clientId }) });
export const getAccountability = () => request('/api/accountability');
export const getAnalytics = () => request('/api/analytics');
const officer = (pin) => ({ headers: { 'x-officer-pin': pin } });
export const officerList = (pin, params = {}) => request(`/api/officer/complaints?${new URLSearchParams(Object.entries(params).filter(([, v]) => v))}`, officer(pin));
export const officerAck = (pin, id) => request(`/api/officer/complaints/${encodeURIComponent(id)}/ack`, { method: 'POST', body: '{}', ...officer(pin) });
export const officerResolve = (pin, id, note) => request(`/api/officer/complaints/${encodeURIComponent(id)}/resolve`, { method: 'POST', body: JSON.stringify({ note }), ...officer(pin) });

// Fire-and-forget usage telemetry. Never blocks or breaks the UI; errors are swallowed.
export function logEvent(event, mode = null, meta = null) {
  try {
    request('/api/events', { method: 'POST', body: JSON.stringify({ event, mode, meta }) }, 'en', { retryGet: false }).catch(() => {});
  } catch { /* telemetry must never break the app */ }
}

// ---- geo: GPS -> area, and pre-flight duplicate check ----
export const geoNearest = (lat, lng) => request('/api/geo/nearest', { method: 'POST', body: JSON.stringify({ lat, lng }) });
export const checkDuplicates = (category, location_text, lat, lng) => request('/api/duplicates/check', { method: 'POST', body: JSON.stringify({ category, location_text, lat, lng }) });

// Batch 4: real officer accounts. Login -> bearer token (8h), stored in sessionStorage.
export function officerLogin(username, password) {
  return request('/api/officer/login', { method: 'POST', body: JSON.stringify({ username, password }) }, 'en', { retryGet: false });
}
const bearer = (token) => ({ headers: { Authorization: `Bearer ${token}` } });
export const officerMe = (token) => request('/api/officer/me', {}, 'en', { retryGet: false });
export const officerListToken = (token, params = {}) => request(`/api/officer/complaints?${new URLSearchParams(Object.entries(params).filter(([, v]) => v))}`, bearer(token));
export const officerAckToken = (token, id) => request(`/api/officer/complaints/${encodeURIComponent(id)}/ack`, { method: 'POST', body: '{}', ...bearer(token) });
export const officerResolveToken = (token, id, note) => request(`/api/officer/complaints/${encodeURIComponent(id)}/resolve`, { method: 'POST', body: JSON.stringify({ note }), ...bearer(token) });
export const officerAudit = (token, limit = 200) => request(`/api/officer/audit?limit=${limit}`, {}, 'en', { retryGet: false });
export const officerNotifications = (token, limit = 200) => request(`/api/officer/notifications?limit=${limit}`, {}, 'en', { retryGet: false });
export const officerExportCsv = (token) => request('/api/officer/export.csv', bearer(token));
export const advanceComplaintToken = (token, id, days) => request(`/api/complaints/${encodeURIComponent(id)}/advance`, { method: 'POST', body: JSON.stringify({ days }), ...bearer(token) });

// A stable anonymous id so one phone can add its voice to a complaint only once.
export function clientId() {
  return _clientIdStatic();
}

const api = { advanceComplaint, verifyComplaint, supportComplaint, getAnalytics, getAccountability, officerList, officerAck, officerResolve, clientId, logEvent, interpret, createComplaint, newRequestId, getComplaint, getComplaints, resolveComplaint, demoAdvance, demoReset, getClock, health, officerLogin, officerMe, officerListToken, officerAckToken, officerResolveToken, officerAudit, officerNotifications, officerExportCsv, advanceComplaintToken, geoNearest, checkDuplicates };
export default api;
