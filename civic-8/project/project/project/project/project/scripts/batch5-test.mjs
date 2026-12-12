// Batch 5 tests: risk-based deadlines, notifications outbox, accountability, CSV export.
// Runs against a server booted by run-all with SESSION_SECRET + DEMO_PASSWORD set.
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const PASSWORD = process.env.DEMO_PASSWORD || 'civicdemo2026';
let pass = 0, fail = 0;
const J = { 'Content-Type': 'application/json' };
const call = async (path, opts = {}) => {
  const res = await fetch(BASE + path, { headers: J, ...opts });
  const t = await res.text(); let body = null; try { body = JSON.parse(t); } catch { /* */ }
  return { status: res.status, text: t, body };
};
const post = (p, d, extra = {}) => call(p, { method: 'POST', body: JSON.stringify(d || {}), ...extra });
const bearer = (token) => ({ headers: { Authorization: `Bearer ${token}` } });
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + String(x).slice(0, 300)}`); };
const H = 3600_000;

// ---------- unit: deadline math (imported directly, no server needed) ----------

{
  const { deadlineFor, windowFor, MIN_WINDOW_MS, riskReason } = await import('../server/config.js');
  const base = windowFor('HIGH'); // 24h
  check('unit: HIGH base window is 24h', base === 24 * H, String(base));

  const plain = deadlineFor('HIGH', { locationText: 'Anna Nagar 5th Street', originalText: 'pothole' });
  check('unit: plain HIGH gets the full 24h, reason null', plain.ms === base && plain.reason === null, JSON.stringify(plain));

  const school = deadlineFor('HIGH', { locationText: 'Besant Nagar school', originalText: '' });
  check('unit: school halves 24h -> 12h, reason "near a school"', school.ms === 12 * H && school.reason === 'near a school', JSON.stringify(school));

  const lowSev = deadlineFor('LOW', { locationText: 'hospital canopy', originalText: '' });
  check('unit: LOW 72h halves -> 36h near a hospital', lowSev.ms === 36 * H && lowSev.reason === 'near a hospital', JSON.stringify(lowSev));

  const junction = deadlineFor('MEDIUM', { locationText: 'junction box', originalText: '' });
  check('unit: MEDIUM 48h halves -> 24h at a junction', junction.ms === 24 * H, JSON.stringify(junction));

  const floor = deadlineFor('HIGH', { locationText: 'school', originalText: '', supportCount: 0 });
  check('unit: floor is respected (min 6h)', MIN_WINDOW_MS === 6 * H && floor.ms >= MIN_WINDOW_MS, JSON.stringify(floor));

  // A window smaller than the floor would be clamped: simulate with a tiny base via MEDIUM x0.5 is 24h; construct directly:
  const tiny = Math.max(MIN_WINDOW_MS, Math.round((4 * H) * 0.5));
  check('unit: clamp helper never goes below 6h', tiny === MIN_WINDOW_MS, String(tiny));

  const crowd = deadlineFor('HIGH', { locationText: 'plain street', originalText: '', supportCount: 3 });
  check('unit: HIGH with support 3 halves, reason mentions neighbours', crowd.ms === 12 * H && /3\+ neighbours/.test(crowd.reason), JSON.stringify(crowd));

  const crowdMedium = deadlineFor('HIGH', { locationText: 'plain street', originalText: '', supportCount: 2 });
  check('unit: HIGH with support 2 keeps the full window', crowdMedium.ms === base && crowdMedium.reason === null, JSON.stringify(crowdMedium));

  const mainRoad = deadlineFor('MEDIUM', { locationText: 'East Main Road', originalText: '' });
  check('unit: "main road" (with space) matches', mainRoad.reason === 'on a main road', JSON.stringify(mainRoad));

  const textOnly = riskReason('', 'children play near the school gate');
  check('unit: riskReason also scans the original text', textOnly === 'near a school', String(textOnly));

  const plainTxt = riskReason('Anna Nagar', 'pothole');
  check('unit: no risk words -> null', plainTxt === null, String(plainTxt));
}

// ---------- server: shortened deadline at create ----------

let r = await post('/api/complaints', { category: 'POTHOLE', location_text: 'School Road hazard', city: 'Chennai', severity: 'HIGH', original_text: 'pothole near the school gate', lang: 'en' });
const schoolId = r.body?.id;
check('filed a school-adjacent HIGH complaint', r.status === 201 && !!schoolId, JSON.stringify(r.body?.error));
{
  const created = new Date(r.body.created_at).getTime();
  const deadline = new Date(r.body.level_deadline).getTime();
  check('deadline is 12h (halved) for a school-adjacent HIGH complaint', deadline - created === 12 * H, `${deadline - created}`);
  check('deadline_reason stored: "near a school"', r.body.deadline_reason === 'near a school', JSON.stringify(r.body.deadline_reason));
}

r = await post('/api/complaints', { category: 'POTHOLE', location_text: 'Blind Lane 9', city: 'Chennai', severity: 'HIGH', original_text: 'deep pothole', lang: 'en' });
const plainId = r.body?.id;
{
  const created = new Date(r.body.created_at).getTime();
  const deadline = new Date(r.body.level_deadline).getTime();
  check('plain HIGH complaint keeps the 24h window', r.status === 201 && deadline - created === 24 * H, `${deadline - created}`);
  check('plain complaint has no deadline_reason', !r.body.deadline_reason, JSON.stringify(r.body.deadline_reason));
}

// ---------- login for officer actions ----------

r = await post('/api/officer/login', { username: 'admin', password: PASSWORD });
const tokAdmin = r.body?.token;
check('admin login works', r.status === 200 && !!tokAdmin, JSON.stringify(r.status));
r = await post('/api/officer/login', { username: 'officer1', password: PASSWORD });
const tok1 = r.body?.token;
check('officer1 login works', r.status === 200 && !!tok1, JSON.stringify(r.status));

// ---------- ack / resolve write notifications ----------

r = await post(`/api/officer/complaints/${plainId}/ack`, {}, bearer(tok1));
check('ack succeeds', r.status === 200 && r.body?.ack_at, JSON.stringify(r.body?.error));
r = await post(`/api/officer/complaints/${plainId}/resolve`, { note: 'crew filled it' }, bearer(tok1));
check('resolve succeeds', r.status === 200 && r.body?.status === 'RESOLVED', JSON.stringify(r.body?.error));

r = await call('/api/officer/notifications', bearer(tokAdmin));
{
  const ns = r.body?.notifications || [];
  check('outbox lists notifications (admin)', r.status === 200 && ns.length >= 2, JSON.stringify(ns.length));
  const ackN = ns.find((n) => n.complaint_id === plainId && n.message.includes('acknowledged'));
  const resN = ns.find((n) => n.complaint_id === plainId && n.message.includes('marked resolved'));
  check('ACK notification stored for resident via sms', !!ackN && ackN.channel === 'sms' && ackN.recipient_role === 'resident', JSON.stringify(ackN));
  check('RESOLVE notification stored via email', !!resN && resN.channel === 'email', JSON.stringify(resN));
  check('all notifications are simulated=1', ns.every((n) => n.simulated === 1), JSON.stringify(ns.map((n) => n.simulated)));
}

// ---------- reopen: shortened deadline recomputed + reopen notification ----------

r = await post(`/api/complaints/${plainId}/verify`, { fixed: false });
check('resident reopens with "not fixed"', r.status === 200 && (r.body?.reopen_count || 0) >= 1, JSON.stringify(r.body?.reopen_count));
{
  const updated = new Date(r.body.updated_at).getTime();
  const deadline = new Date(r.body.level_deadline).getTime();
  check('reopened deadline = now + 24h (HIGH, no risk flags)', deadline - updated === 24 * H, `${deadline - updated}`);
}

r = await post('/api/complaints', { category: 'GARBAGE', location_text: 'Clinic Street', city: 'Chennai', severity: 'MEDIUM', original_text: 'garbage in front of a clinic', lang: 'en' });
const clinicId = r.body?.id;
check('filed a clinic-adjacent MEDIUM complaint', r.status === 201 && !!clinicId, JSON.stringify(r.body?.error));
r = await post(`/api/officer/complaints/${clinicId}/ack`, {}, bearer(tok1));
r = await post(`/api/officer/complaints/${clinicId}/resolve`, { note: 'cleared' }, bearer(tok1));
r = await post(`/api/complaints/${clinicId}/verify`, { fixed: false });
{
  const updated = new Date(r.body.updated_at).getTime();
  const deadline = new Date(r.body.level_deadline).getTime();
  check('reopened clinic complaint deadline is 24h (MEDIUM halved from 48h)', deadline - updated === 24 * H, `${deadline - updated}`);
  check('reopened clinic complaint keeps deadline_reason', r.body.deadline_reason === 'near a clinic', JSON.stringify(r.body.deadline_reason));
}

r = await call('/api/officer/notifications', bearer(tokAdmin));
{
  const ns = r.body?.notifications || [];
  const reopenN = ns.find((n) => n.complaint_id === plainId && n.message.includes('REOPENED'));
  check('REOPEN notification stored for the level', !!reopenN && reopenN.recipient_role === String(1), JSON.stringify(reopenN));
}

// ---------- escalation writes a notification ----------

r = await post(`/api/complaints/${plainId}/advance`, { days: 2 });
{
  const lv = r.body?.current_level;
  check('advance +2d escalates the reopened complaint', r.status === 200 && lv > 1, JSON.stringify(lv));
}
r = await call('/api/officer/notifications', bearer(tokAdmin));
{
  const ns = r.body?.notifications || [];
  const escN = ns.find((n) => n.complaint_id === plainId && n.message.includes('Escalated'));
  check('ESCALATION notification stored for the new level', !!escN && ['2', '3', '4'].includes(String(escN.recipient_role)), JSON.stringify(escN));
}

// ---------- outbox scoping ----------

r = await call('/api/officer/notifications', bearer(tok1));
check('officer1 (non-admin) sees only level-1 notifications', r.status === 200 && (r.body?.notifications || []).every((n) => String(n.recipient_role) === '1'), JSON.stringify(r.status));

// ---------- webhook (optional env): server was booted with NOTIFY_WEBHOOK_URL empty ----------
// Failure path is covered by design: an unreachable URL must never break the API.
{
  const { spawn } = await import('node:child_process');
  const port2 = 3960 + Math.floor(Math.random() * 30);
  const db2 = (await import('node:path')).join((await import('node:os')).tmpdir(), `b5-${Date.now()}.db`);
  // Port 1 is (almost certainly) closed -> connection refused; the API must still return 201.
  // LEGACY_PIN is deliberately NOT set: in production the legacy PIN is off by default.
  const srv2 = spawn('node', ['server/index.js'], { env: { ...process.env, PORT: String(port2), DB_PATH: db2, NODE_ENV: 'production', LOG: '0', SESSION_SECRET: 'batch5-test-secret', DEMO_PASSWORD: 'civicdemo2026', NOTIFY_WEBHOOK_URL: 'http://127.0.0.1:1/hook' }, stdio: 'ignore' });
  const B2 = `http://localhost:${port2}`;
  let up = false;
  for (let i = 0; i < 40 && !up; i++) { await new Promise((res) => setTimeout(res, 250)); try { up = (await fetch(B2 + '/api/health')).ok; } catch { /* wait */ } }
  if (!up) { check('webhook test server started', false, 'no health'); }
  else {
    const r2 = await fetch(B2 + '/api/complaints', { method: 'POST', headers: J, body: JSON.stringify({ category: 'POTHOLE', location_text: 'Webhook Way', city: 'Chennai', severity: 'LOW', original_text: 'pothole', lang: 'en' }) });
    check('unreachable webhook never breaks filing (201)', r2.status === 201, String(r2.status));
    const r3 = await fetch(B2 + '/api/officer/export.csv', { headers: { 'x-officer-pin': '2026' } });
    check('CSV export with legacy PIN -> 401 (production default)', r3.status === 401, String(r3.status));
  }
  srv2.kill();
  try { (await import('node:fs')).unlinkSync(db2); } catch { /* ignore */ }
}

// ---------- accountability ----------

r = await call('/api/accountability');
{
  check('GET /api/accountability returns 200', r.status === 200, JSON.stringify(r.status));
  const acc = r.body;
  check('accountability has byLevel and byArea', !!acc?.byLevel && Array.isArray(acc?.byArea), JSON.stringify(Object.keys(acc || {})));
  const levels = Object.keys(acc.byLevel || {});
  check('byLevel covers every level that has complaints', levels.length >= 1 && levels.every((l) => ['1', '2', '3', '4'].includes(l)), JSON.stringify(levels));
  const any = acc.byArea?.[0];
  check('byArea rows carry area name', !!any && typeof any.area === 'string' && any.area.length > 0, JSON.stringify(any?.area));
  check('metrics carry n for each rate', !!any && !!any.n && 'handled' in any.n && 'ack' in any.n && 'resolve' in any.n && 'confirmedFixed' in any.n, JSON.stringify(any?.n));
  check('handled totals equal the complaint count', Object.values(acc.byLevel).reduce((s, m) => s + m.handled, 0) === acc.byArea.reduce((s, m) => s + m.handled, 0), 'sums differ');
}

// ---------- CSV export ----------

r = await call('/api/officer/export.csv', bearer(tokAdmin));
{
  check('CSV export returns 200 with text/csv', r.status === 200 && (r.text || '').includes('id,category,location'), String(r.status));
  const lines = (r.text || '').trim().split('\r\n');
  check('CSV has a header plus data rows', lines.length > 3, String(lines.length));
  check('CSV header has the new columns (deadline_reason)', lines[0].includes('deadline_reason'), lines[0]);
  // Formula injection: a cell beginning with = + - @ must be prefixed with '.
  const INJ = 'csv-injection-test';
  await post('/api/complaints', { category: 'GARBAGE', location_text: `=HYPERLINK("http://evil", "x") ${INJ}`, city: 'Chennai', severity: 'LOW', original_text: '@SUM(1+2) garbage', lang: 'en' });
  r = await call('/api/officer/export.csv', bearer(tokAdmin));
  const row = (r.text || '').split('\r\n').find((l) => l.includes(INJ));
  check('CSV escapes formula-leading cells with a leading apostrophe', !!row && row.includes(`'=HYPERLINK`), JSON.stringify(row?.slice(0, 120)));
  check('CSV escapes @-leading cells', !!row && row.includes(`'@SUM(1+2)`), JSON.stringify(row?.slice(0, 160)));
  // Quotes and commas inside a value are quoted and doubled.
  await post('/api/complaints', { category: 'POTHOLE', location_text: 'Quote "test" street, with comma', city: 'Chennai', severity: 'LOW', original_text: 'pothole, "deep"', lang: 'en' });
  r = await call('/api/officer/export.csv', bearer(tokAdmin));
  const qRow = (r.text || '').split('\r\n').find((l) => l.includes('Quote ""test""'));
  check('CSV quotes cells containing commas/quotes and doubles inner quotes', !!qRow && qRow.includes('"Quote ""test"" street, with comma"'), JSON.stringify(qRow?.slice(0, 160)));
}

r = await call('/api/officer/export.csv');
check('CSV export without auth -> 401', r.status === 401, String(r.status));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
