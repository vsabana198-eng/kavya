// Outcome loop + officer console + duplicates + analytics. All additive.
import { Router } from 'express';
import db from '../db.js';
import { runEscalations } from '../escalation.js';
import { windowFor, deadlineFor, CATEGORIES } from '../config.js';
import { badRequest, isNonEmptyString } from './util.js';
import { simNow, nowFor, shape, complaintView, areaOf, findDuplicates } from '../view.js';
import { actionLimit, deviceKey } from '../rateLimit.js';

const router = Router();
const iso = (ms) => new Date(ms).toISOString();
const id$ = (req) => String(req.params.id || '').toUpperCase();

// ---------- POST /api/duplicates/check (pre-flight "already reported?") ----------

router.post('/duplicates/check', (req, res) => {
  const { category, location_text, lat, lng } = req.body || {};
  if (!CATEGORIES.includes(category)) return badRequest(res, 'BAD_CATEGORY');
  const latOk = lat === undefined || lat === null || lat === '';
  const lngOk = lng === undefined || lng === null || lng === '';
  let latN = null, lngN = null;
  if (!latOk || !lngOk) {
    latN = Number(lat); lngN = Number(lng);
    if (!Number.isFinite(latN) || !Number.isFinite(lngN) || Math.abs(latN) > 180 || Math.abs(lngN) > 180) {
      return badRequest(res, 'BAD_COORDS');
    }
    latN = Math.round(latN * 1e5) / 1e5; lngN = Math.round(lngN * 1e5) / 1e5;
  }
  const text = isNonEmptyString(location_text, 200) ? location_text.trim() : null;
  if (!text && latN === null) return badRequest(res, 'BAD_LOCATION');
  const duplicates = findDuplicates({ category, locationText: text, lat: latN, lng: lngN });
  return res.json({ duplicates });
});

// ---------- resident: "Was it fixed?" ----------

router.post('/complaints/:id/verify', actionLimit('action'), (req, res) => {
  const id = id$(req);
  const c = db.getComplaint(id);
  if (!c) return badRequest(res, 'NOT_FOUND', 404);
  if (c.status !== 'RESOLVED') return badRequest(res, 'NOT_RESOLVED', 409);
  if (typeof req.body?.fixed !== 'boolean') return badRequest(res, 'BAD_FIXED');
  const now = nowFor(c);
  if (req.body.fixed) {
    db.setFields(id, { verified: 1, updated_at: iso(now) });
    db.logEvent(id, { kind: 'VERIFIED', level: c.current_level, reason: 'Resident confirmed the problem is fixed', at: iso(now) });
  } else {
    // Closed but not fixed: reopen, reset the deadline for the current level, keep the ladder position.
    const { ms, reason } = deadlineFor(c.severity, { locationText: c.location_text, originalText: c.original_text, supportCount: c.support_count || 0 });
    db.setFields(id, {
      status: c.current_level > 1 ? 'ESCALATED' : 'OPEN',
      resolved_at: null,
      verified: null,
      reopen_count: (c.reopen_count || 0) + 1,
      level_deadline: iso(now + ms),
      deadline_reason: reason,
      updated_at: iso(now),
    });
    db.logEvent(id, { kind: 'REOPENED', level: c.current_level, reason: 'Resident reported the problem is NOT fixed; complaint reopened', at: iso(now) });
    notifyReopen(db.getComplaint(id), { atIso: iso(now) });
  }
  return res.json(complaintView(id));
});

// ---------- resident: "me too" on a duplicate (no new ID) ----------

router.post('/complaints/:id/support', actionLimit('action'), (req, res) => {
  const id = id$(req);
  const c = db.getComplaint(id);
  if (!c) return badRequest(res, 'NOT_FOUND', 404);
  const clientId = req.body?.clientId;
  if (!isNonEmptyString(clientId, 80)) return badRequest(res, 'BAD_CLIENT');
  const before = c.support_count || 0;
  const n = db.addSupport(id, clientId.trim(), iso(simNow()));
  if (n > before) db.logEvent(id, { kind: 'SUPPORT', level: c.current_level, reason: `A neighbour added their voice (${n} supporting)`, at: iso(simNow()) });
  return res.json({ ...complaintView(id), alreadySupported: n === before });
});

// ---------- officer console ----------
// Batch 4: real accounts. POST /api/officer/login returns an HMAC-signed bearer token
// (8h expiry). Every officer route accepts `Authorization: Bearer <token>`; the old
// x-officer-pin still works only when LEGACY_PIN=1 (default everywhere except production)
// so existing tests and demos keep passing.

import { issueToken, verifyToken, verifyPassword, isLockedOut, recordFailure, clearFailures } from '../auth.js';
import { insertAudit, getAudit, getOfficerByUsername } from '../db.js';
import { notifyAck, notifyResolve, notifyReopen } from '../notify.js';

const LEGACY_PIN = () => (process.env.LEGACY_PIN !== undefined ? process.env.LEGACY_PIN === '1' : process.env.NODE_ENV !== 'production');
const DEMO_PIN = () => process.env.OFFICER_PIN || '2026';

function audit(actor, action, complaintId = null, detail = null) {
  insertAudit({ actor, action, complaintId, detail, atIso: new Date(simNow()).toISOString() });
}

// Resolves the acting officer from a bearer token, or the legacy PIN when enabled.
// Attaches req.officer = { username, level, name } on success.
export function officerAuth(req, res, next) {
  const auth = String(req.get('authorization') || '');
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if (m) {
    const payload = verifyToken(m[1].trim());
    if (payload) {
      const row = getOfficerByUsername(payload.username);
      if (row && row.active) {
        req.officer = { username: row.username, level: row.level, name: row.name };
        return next();
      }
      return badRequest(res, 'ACCOUNT_DISABLED', 401);
    }
    return badRequest(res, 'BAD_TOKEN', 401);
  }
  if (LEGACY_PIN() && String(req.get('x-officer-pin') || '') === DEMO_PIN()) {
    req.officer = { username: 'demo-pin', level: 'admin', name: 'Demo PIN (legacy)' };
    return next();
  }
  return badRequest(res, 'UNAUTHORIZED', 401);
}

// Officers see and act only on complaints currently at their level; admin sees all.
function canSee(officer, complaint) {
  return officer.level === 'admin' || String(complaint.current_level) === String(officer.level);
}

router.post('/officer/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!isNonEmptyString(username, 80) || !isNonEmptyString(password, 200)) return badRequest(res, 'BAD_CREDENTIALS', 400);
  const ip = req.ip || 'anon';
  if (isLockedOut(username, ip)) return badRequest(res, 'LOCKED_OUT', 429);
  const row = getOfficerByUsername(username);
  const ok = row && row.active && verifyPassword(password, row.salt, row.password_hash);
  if (!ok) {
    recordFailure(username, ip);
    audit(String(username).slice(0, 80), 'LOGIN_FAIL');
    return badRequest(res, 'BAD_CREDENTIALS', 401);
  }
  clearFailures(username, ip);
  audit(row.username, 'LOGIN');
  return res.json({
    token: issueToken({ id: row.id, username: row.username, level: row.level, name: row.name }),
    officer: { username: row.username, name: row.name, level: row.level },
    expiresInSeconds: 8 * 3600,
  });
});

router.use('/officer', officerAuth);

router.get('/officer/me', (req, res) => res.json({ simulated: true, officer: req.officer }));

router.get('/officer/complaints', (req, res) => {
  runEscalations(simNow());
  const { level, category, q, status } = req.query;
  let rows = db.getAllComplaints().map(shape).filter((c) => canSee(req.officer, c));
  if (level) rows = rows.filter((c) => c.current_level === Number(level));
  if (category) rows = rows.filter((c) => c.category === String(category).toUpperCase());
  if (status === 'open') rows = rows.filter((c) => c.status !== 'RESOLVED');
  if (status === 'resolved') rows = rows.filter((c) => c.status === 'RESOLVED');
  if (q) { const needle = String(q).toLowerCase(); rows = rows.filter((c) => `${c.location_text} ${c.area}`.toLowerCase().includes(needle)); }
  rows.sort((a, b) => (a.status === 'RESOLVED') - (b.status === 'RESOLVED') || Number(b.overdue) - Number(a.overdue) || b.priority - a.priority);
  res.json({ simulated: true, complaints: rows.slice(0, 200) });
});

router.get('/officer/complaints/:id', (req, res) => {
  const id = id$(req);
  const v = complaintView(id);
  if (!v) return badRequest(res, 'NOT_FOUND', 404);
  if (!canSee(req.officer, v)) return badRequest(res, 'FORBIDDEN_LEVEL', 403);
  if (v.reopen_count > 0) audit(req.officer.username, 'REOPEN_VIEW', id, `reopened x${v.reopen_count}`);
  return res.json({ simulated: true, ...v });
});

router.post('/officer/complaints/:id/ack', (req, res) => {
  const id = id$(req);
  const c = db.getComplaint(id);
  if (!c) return badRequest(res, 'NOT_FOUND', 404);
  if (!canSee(req.officer, c)) return badRequest(res, 'FORBIDDEN_LEVEL', 403);
  if (c.status === 'RESOLVED') return badRequest(res, 'ALREADY_RESOLVED', 409);
  if (!c.ack_at) {
    db.setFields(id, { ack_at: iso(nowFor(c)) });
    db.logEvent(id, { kind: 'ACK', level: c.current_level, reason: 'Acknowledged by officer (simulated). Deadline is unchanged.', at: iso(nowFor(c)) });
    audit(req.officer.username, 'ACK', id, `level ${c.current_level}`);
    notifyAck(c, { officerName: req.officer.name, atIso: iso(nowFor(c)) });
  }
  res.json(complaintView(id));
});

router.post('/officer/complaints/:id/resolve', (req, res) => {
  const id = id$(req);
  const c = db.getComplaint(id);
  if (!c) return badRequest(res, 'NOT_FOUND', 404);
  if (!canSee(req.officer, c)) return badRequest(res, 'FORBIDDEN_LEVEL', 403);
  if (c.status === 'RESOLVED') return badRequest(res, 'ALREADY_RESOLVED', 409);
  const note = isNonEmptyString(req.body?.note, 300) ? req.body.note.trim() : 'Marked resolved by officer';
  db.resolveComplaint(id, iso(nowFor(c)));
  db.setFields(id, { resolution_note: note });
  db.logEvent(id, { kind: 'RESOLVED', level: c.current_level, reason: `Resolved by officer (simulated): ${note}`, at: iso(nowFor(c)) });
  audit(req.officer.username, 'RESOLVE', id, note);
  notifyResolve(c, { note, atIso: iso(nowFor(c)) });
  res.json(complaintView(id));
});

// Admin only: the audit trail (logins, acks, resolves, reopen views).
router.get('/officer/audit', (req, res) => {
  if (req.officer.level !== 'admin') return badRequest(res, 'FORBIDDEN', 403);
  const limit = Math.min(parseInt(String(req.query.limit || '200'), 10) || 200, 500);
  return res.json({ simulated: true, entries: getAudit(limit) });
});

// ---------- notifications outbox (Batch 5) ----------

// Officers see the outbox; non-admins only messages for their level.
router.get('/officer/notifications', (req, res) => {
  const limit = Math.min(parseInt(String(req.query.limit || '200'), 10) || 200, 500);
  let rows = db.getNotifications(limit);
  if (req.officer.level !== 'admin') rows = rows.filter((n) => n.complaint_id && String(n.recipient_role) === String(req.officer.level));
  return res.json({ simulated: true, notifications: rows });
});

// ---------- accountability (Batch 5, public): per level and per area ----------
// Every metric carries n so the UI can show how much data backs it.

const avgMs = (xs) => (xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length / 60000) : null); // minutes
const rate = (num, den) => (den ? Math.round((num / den) * 1000) / 10 : null);

export function accountabilityFor(rows, nowMs) {
  const bucket = (key) => {
    const out = {};
    for (const c of rows) {
      const k = key(c);
      (out[k] ||= []).push(c);
    }
    return out;
  };

  const metrics = (list) => {
    const open = list.filter((c) => c.status !== 'RESOLVED');
    const acked = list.filter((c) => c.ack_at);
    const resolved = list.filter((c) => c.resolved_at);
    const confirmed = list.filter((c) => c.verified === 1);
    const reopened = list.filter((c) => (c.reopen_count || 0) > 0);
    const overdue = open.filter((c) => new Date(c.level_deadline).getTime() < nowFor(c));
    const hrs = (a, b) => new Date(b).getTime() - new Date(a).getTime();
    return {
      handled: list.length,
      avgAckHours: acked.length ? Math.round(acked.reduce((s, c) => s + hrs(c.created_at, c.ack_at), 0) / acked.length / 3600000 * 10) / 10 : null,
      avgResolveHours: resolved.length ? Math.round(resolved.reduce((s, c) => s + hrs(c.created_at, c.resolved_at), 0) / resolved.length / 3600000 * 10) / 10 : null,
      overdueRate: rate(overdue.length, open.length),
      reopenRate: rate(reopened.length, list.length),
      confirmedFixedRate: rate(confirmed.length, resolved.length),
      n: { handled: list.length, ack: acked.length, resolve: resolved.length, overdue: open.length, confirmedFixed: confirmed.length },
    };
  };

  const byLevel = {};
  for (const [level, list] of Object.entries(bucket((c) => String(c.current_level)))) byLevel[level] = metrics(list);
  const byAreaRaw = bucket((c) => areaOf(c.location_text));
  const byArea = Object.entries(byAreaRaw).map(([area, list]) => ({ area, ...metrics(list) }))
    .sort((a, b) => b.handled - a.handled || a.area.localeCompare(b.area));
  return { byLevel, byArea };
}

router.get('/accountability', (_req, res) => {
  runEscalations(simNow());
  const rows = db.getAllComplaints();
  const out = accountabilityFor(rows, simNow());
  return res.json({ simulated: true, note: 'Sample data is included and is not real performance. Every metric carries n; treat small n as directional only.', ...out });
});

// ---------- CSV export (Batch 5, officers only) ----------
// Formula-injection-safe: a leading = + - @ is prefixed with ' so spreadsheet
// apps treat the cell as text, not a formula.

export function csvCell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

router.get('/officer/export.csv', officerAuth, (req, res) => {
  runEscalations(simNow());
  const rows = db.getAllComplaints().map(shape).filter((c) => canSee(req.officer, c));
  const header = ['id', 'category', 'location', 'city', 'severity', 'status', 'level', 'deadline', 'created_at', 'resolved_at', 'support_count', 'reopen_count', 'verified', 'deadline_reason', 'resolution_note', 'original_text'];
  const lines = [header.join(',')];
  for (const c of rows) {
    lines.push([
      c.id, c.category, c.location_text, c.city, c.severity, c.status, c.current_level,
      c.level_deadline, c.created_at, c.resolved_at, c.support_count || 0, c.reopen_count || 0,
      c.verified === 1 ? 'yes' : c.verified === 0 ? 'no' : '', c.deadline_reason || '', c.resolution_note || '', c.original_text || '',
    ].map(csvCell).join(','));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="civicladder-complaints-${new Date(simNow()).toISOString().slice(0, 10)}.csv"`);
  return res.send(`\uFEFF${lines.join('\r\n')}\r\n`);
});


// Whitelist: only these event names are accepted. meta is validated as a small flat object.
const EVENT_WHITELIST = new Set(['draft_shown', 'draft_corrected', 'confirmed', 'cancelled', 'voice_error', 'fallback_to_typed']);
const EVENT_MODES = new Set(['voice', 'handsfree', 'typed', null]);

function validMeta(meta) {
  if (meta === undefined || meta === null) return null;
  if (typeof meta !== 'object' || Array.isArray(meta)) return undefined;
  const entries = Object.entries(meta);
  if (entries.length > 10) return undefined;
  const out = {};
  for (const [k, v] of entries) {
    if (!/^[a-zA-Z_]{1,40}$/.test(k)) return undefined;
    if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) {
      if (typeof v === 'string' && v.length > 100) return undefined;
      out[k] = v;
    } else return undefined;
  }
  return out;
}

router.post('/events', actionLimit('action'), (req, res) => {
  const { event, mode, meta } = req.body || {};
  if (!EVENT_WHITELIST.has(event)) return badRequest(res, 'BAD_EVENT');
  if (!EVENT_MODES.has(mode)) return badRequest(res, 'BAD_MODE');
  const cleanMeta = validMeta(meta);
  if (cleanMeta === undefined) return badRequest(res, 'BAD_META');
  const dk = deviceKey(req);
  db.insertUsageEvent({
    clientId: dk ? String(req.get('x-client-id')).trim() : 'anon',
    event,
    mode: mode || null,
    meta: cleanMeta ? JSON.stringify(cleanMeta) : null,
    createdAtIso: iso(simNow()),
  });
  return res.status(201).json({ ok: true });
});

// Aggregation for real-user field accuracy. Exported for tests.
export function computeFieldAccuracy(events) {
  const shown = events.filter((e) => e.event === 'draft_shown');
  const confirmed = events.filter((e) => e.event === 'confirmed');
  const cancelled = events.filter((e) => e.event === 'cancelled');
  const corrected = events.filter((e) => e.event === 'draft_corrected');
  const voiceErrors = events.filter((e) => e.event === 'voice_error');
  const fallbacks = events.filter((e) => e.event === 'fallback_to_typed');

  const byField = {};
  for (const e of corrected) {
    const field = (() => { try { return JSON.parse(e.meta || '{}').field; } catch { return null; } })();
    if (field) byField[field] = (byField[field] || 0) + 1;
  }
  const n = shown.length;
  const rate = (num, den) => (den ? Math.round((num / den) * 1000) / 10 : null);
  // Funnel: shown -> confirmed (a cancel or correction is still engagement; drop-off = never confirmed).
  const smallSample = n < 20;
  return {
    n,
    smallSample,
    correctionRate: {
      location: rate(byField.location || 0, n), category: rate(byField.category || 0, n),
      severity: rate(byField.severity || 0, n), byField,
    },
    funnel: {
      shown: n,
      confirmed: confirmed.length,
      cancelled: cancelled.length,
      dropOffRate: rate(Math.max(0, n - confirmed.length - cancelled.length), n),
    },
    voice: {
      errorRate: rate(voiceErrors.length, n || (voiceErrors.length + confirmed.length)),
      fallbackRate: rate(fallbacks.length, n || (fallbacks.length + confirmed.length)),
      voiceErrors: voiceErrors.length,
      fallbacks: fallbacks.length,
    },
    warning: smallSample ? 'Small sample (n < 20): treat these numbers as directional only.' : null,
  };
}

router.get('/analytics', (_req, res) => {
  runEscalations(simNow());
  const rows = db.getAllComplaints().map(shape);
  const count = (arr, f) => arr.reduce((m, x) => { const k = f(x); m[k] = (m[k] || 0) + 1; return m; }, {});
  const byArea = {};
  for (const c of rows) {
    const a = (byArea[c.area] ||= { area: c.area, total: 0, overdue: 0, POTHOLE: 0, GARBAGE: 0, STREETLIGHT: 0 });
    a.total++; a[c.category]++; if (c.overdue) a.overdue++;
  }
  const real = rows.filter((c) => !c.is_demo);
  const avg = (mode) => {
    const xs = real.filter((c) => (mode === 'typed' ? c.input_mode === 'typed' : c.input_mode === 'voice' || c.input_mode === 'handsfree') && c.time_to_file_ms);
    return { n: xs.length, avgSeconds: xs.length ? Math.round(xs.reduce((s, c) => s + c.time_to_file_ms, 0) / xs.length / 100) / 10 : null };
  };
  const open = rows.filter((c) => c.status !== 'RESOLVED');
  const escalated = rows.filter((c) => c.current_level > 1);
  const resolved = rows.filter((c) => c.status === 'RESOLVED' || c.verified === 1);
  res.json({
    totals: {
      all: rows.length, sample: rows.length - real.length, real: real.length,
      open: open.length, overdue: open.filter((c) => c.overdue).length,
      escalated: escalated.length,
      escalationRate: rows.length ? Math.round((escalated.length / rows.length) * 100) : 0,
      resolved: resolved.length,
      verifiedFixed: rows.filter((c) => c.verified === 1).length,
      reopened: rows.filter((c) => c.reopen_count > 0).length,
      supports: rows.reduce((s, c) => s + (c.support_count || 0), 0),
    },
    byCategory: count(rows, (c) => c.category),
    byLevel: count(open, (c) => c.current_level),
    hotspots: Object.values(byArea).sort((a, b) => b.total - a.total || b.overdue - a.overdue).slice(0, 8),
    timeToFile: { voice: avg('voice'), typed: avg('typed'), note: 'Real (non-sample) complaints only; sample size shown as n.' },
    fieldAccuracy: computeFieldAccuracy(db.getUsageEvents()),
    accountability: accountabilityFor(rows, simNow()),
  });
});

export default router;
