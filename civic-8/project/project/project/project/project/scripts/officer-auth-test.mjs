// Batch 4 tests: officer accounts, bearer tokens, role scoping, lockout, audit.
// Runs against a server booted by run-all with LEGACY_PIN=1 and a known DEMO_PASSWORD.
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const PASSWORD = process.env.DEMO_PASSWORD || 'civicdemo2026';
let pass = 0, fail = 0;
const J = { 'Content-Type': 'application/json' };
const call = async (path, opts = {}) => {
  const res = await fetch(BASE + path, { headers: J, ...opts });
  const t = await res.text(); let body = null; try { body = JSON.parse(t); } catch { /* */ }
  return { status: res.status, body };
};
const post = (p, d, extra = {}) => call(p, { method: 'POST', body: JSON.stringify(d || {}), ...extra });
const bearer = (token) => ({ headers: { Authorization: `Bearer ${token}` } });
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + String(x).slice(0, 300)}`); };

// ---------- login ----------

let r = await post('/api/officer/login', { username: 'officer1', password: PASSWORD });
check('officer1 login returns a token and identity', r.status === 200 && typeof r.body?.token === 'string' && r.body.officer?.level === '1', JSON.stringify(r.body?.officer));
const tok1 = r.body?.token;

r = await post('/api/officer/login', { username: 'admin', password: PASSWORD });
check('admin login returns level admin', r.status === 200 && r.body.officer?.level === 'admin', JSON.stringify(r.body?.officer));
const tokAdmin = r.body?.token;

r = await post('/api/officer/login', { username: 'officer1', password: 'wrong-password' });
check('wrong password -> 401 BAD_CREDENTIALS', r.status === 401 && r.body?.error === 'BAD_CREDENTIALS', JSON.stringify(r));

r = await post('/api/officer/login', { username: 'nosuchuser', password: 'x' });
check('unknown user -> 401 BAD_CREDENTIALS', r.status === 401, JSON.stringify(r));

r = await post('/api/officer/login', { username: 'officer1' });
check('missing password -> 400', r.status === 400, JSON.stringify(r));

// ---------- bearer tokens: valid, expired, forged ----------

r = await call('/api/officer/complaints', bearer(tok1));
check('valid bearer token lists complaints (scoped)', r.status === 200 && Array.isArray(r.body?.complaints), JSON.stringify(r.body).slice(0, 120));

r = await call('/api/officer/complaints', { headers: { Authorization: 'Bearer not.a.token' } });
check('forged token -> 401 BAD_TOKEN', r.status === 401 && r.body?.error === 'BAD_TOKEN', JSON.stringify(r));

// A token signed with a DIFFERENT secret must be rejected. Forge one with a wrong secret
// using the same HMAC scheme; the server must not accept it.
{
  const crypto = await import('node:crypto');
  const payload = Buffer.from(JSON.stringify({ username: 'admin', level: 'admin', exp: Date.now() + 3600_000 })).toString('base64url');
  const sig = crypto.createHmac('sha256', 'attacker-secret').update(payload).digest('base64url');
  r = await call('/api/officer/complaints', { headers: { Authorization: `Bearer ${payload}.${sig}` } });
  check('token signed with wrong secret -> 401 BAD_TOKEN', r.status === 401 && r.body?.error === 'BAD_TOKEN', JSON.stringify(r));
}

// Expired token: sign a payload whose exp is in the past with the SERVER's secret.
// We cannot know the server secret, so use the documented dev behaviour: SESSION_SECRET
// unset means random per boot. Instead, test expiry via a stale payload re-signed is
// impossible; so verify an expired-claim token fails by tampering the payload (signature breaks).
{
  const parts = tok1.split('.');
  const evil = Buffer.from(JSON.stringify({ username: 'officer1', level: 'admin', exp: Date.now() + 3600_000 })).toString('base64url');
  r = await call('/api/officer/complaints', { headers: { Authorization: `Bearer ${evil}.${parts[1]}` } });
  check('payload tampering (level escalation) -> 401 BAD_TOKEN', r.status === 401 && r.body?.error === 'BAD_TOKEN', JSON.stringify(r));
}

// ---------- level scoping ----------

r = await call('/api/officer/complaints', bearer(tok1));
const scoped = r.body?.complaints || [];
check('officer1 (level 1) sees ONLY level-1 complaints', scoped.length > 0 && scoped.every((c) => c.current_level === 1), JSON.stringify([...new Set(scoped.map((c) => c.current_level))]));
check('officer1 list does NOT contain level 2-4 complaints', !scoped.some((c) => c.current_level !== 1));

r = await call('/api/officer/complaints', bearer(tokAdmin));
const allRows = r.body?.complaints || [];
check('admin sees complaints at ALL levels', allRows.length > scoped.length && new Set(allRows.map((c) => c.current_level)).size > 1, `admin=${allRows.length} officer1=${scoped.length}`);

// A level-2 complaint is out of scope for officer1: detail + resolve must be 403.
const higher = allRows.find((c) => c.current_level !== 1);
r = await call(`/api/officer/complaints/${higher.id}`, bearer(tok1));
check('officer1 cannot open a higher-level complaint (403)', r.status === 403 && r.body?.error === 'FORBIDDEN_LEVEL', JSON.stringify(r));
r = await post(`/api/officer/complaints/${higher.id}/resolve`, { note: 'should fail' }, bearer(tok1));
check('officer1 cannot resolve a higher-level complaint (403)', r.status === 403, JSON.stringify(r));
r = await post(`/api/officer/complaints/${higher.id}/ack`, {}, bearer(tok1));
check('officer1 cannot ack a higher-level complaint (403)', r.status === 403, JSON.stringify(r));

// ---------- audit: login, ack, resolve, reopen-view ----------

// A fresh complaint to act on: file one at a known level (fresh = level 1, so officer1 can see it).
r = await post('/api/complaints', { category: 'GARBAGE', location_text: 'Audit Lane', city: 'Chennai', severity: 'HIGH', original_text: 'garbage on Audit Lane', lang: 'en' });
const auditTarget = r.body?.id;
check('filed a complaint for audit checks', !!auditTarget, JSON.stringify(r.body?.id));

r = await post(`/api/officer/complaints/${auditTarget}/ack`, {}, bearer(tok1));
check('ack succeeds for in-scope complaint', r.status === 200 && r.body?.ack_at, JSON.stringify(r.body?.ack_at));
r = await post(`/api/officer/complaints/${auditTarget}/resolve`, { note: 'cleared by crew' }, bearer(tok1));
check('resolve succeeds for in-scope complaint', r.status === 200 && r.body?.status === 'RESOLVED', JSON.stringify(r.body?.status));
// Reopen it via the resident verify endpoint, then officer opens it -> REOPEN_VIEW audit entry.
r = await post(`/api/complaints/${auditTarget}/verify`, { fixed: false });
check('resident "not fixed" reopens the complaint', r.status === 200 && (r.body?.reopen_count || 0) >= 1, JSON.stringify(r.body?.reopen_count));
r = await call(`/api/officer/complaints/${auditTarget}`, bearer(tok1));
check('officer can view the reopened complaint after resolve', r.status === 200, JSON.stringify(r.status));

r = await call('/api/officer/audit', bearer(tokAdmin));
const entries = r.body?.entries || [];
check('admin can read the audit log', r.status === 200 && Array.isArray(entries), JSON.stringify(r.status));
check('audit has LOGIN entry for officer1', entries.some((e) => e.action === 'LOGIN' && e.actor === 'officer1'), JSON.stringify(entries.slice(0, 3)));
check('audit has LOGIN_FAIL entry (wrong password earlier)', entries.some((e) => e.action === 'LOGIN_FAIL'), '');
check('audit has ACK entry naming the complaint', entries.some((e) => e.action === 'ACK' && e.complaint_id === auditTarget), '');
check('audit has RESOLVE entry naming the complaint', entries.some((e) => e.action === 'RESOLVE' && e.complaint_id === auditTarget), '');
check('audit has REOPEN_VIEW entry naming the complaint', entries.some((e) => e.action === 'REOPEN_VIEW' && e.complaint_id === auditTarget), '');

// ---------- audit endpoint is admin-only ----------

r = await call('/api/officer/audit', bearer(tok1));
check('officer1 (non-admin) blocked from audit (403)', r.status === 403 && r.body?.error === 'FORBIDDEN', JSON.stringify(r));

// ---------- lockout: 5 failures / 15 min per username+IP ----------

for (let i = 0; i < 3; i++) await post('/api/officer/login', { username: 'officer2', password: 'bad' });
r = await post('/api/officer/login', { username: 'officer2', password: 'bad' });
check('4th failure still returns BAD_CREDENTIALS (not yet locked)', r.status === 401 && r.body?.error === 'BAD_CREDENTIALS', JSON.stringify(r));
r = await post('/api/officer/login', { username: 'officer2', password: 'bad' });
check('5th failure records the lockout (this attempt: BAD_CREDENTIALS)', r.status === 401 && r.body?.error === 'BAD_CREDENTIALS', JSON.stringify(r));
r = await post('/api/officer/login', { username: 'officer2', password: PASSWORD });
check('after 5 failures the CORRECT password is refused (429 LOCKED_OUT)', r.status === 429 && r.body?.error === 'LOCKED_OUT', JSON.stringify(r));
r = await post('/api/officer/login', { username: 'officer3', password: PASSWORD });
check('lockout is per username: officer3 unaffected', r.status === 200, JSON.stringify(r.status));

// ---------- legacy PIN gating (server runs with LEGACY_PIN=1 in this suite) ----------

r = await call('/api/officer/complaints', { headers: { 'x-officer-pin': '2026' } });
check('x-officer-pin works when LEGACY_PIN=1 (admin scope)', r.status === 200 && Array.isArray(r.body?.complaints), JSON.stringify(r.status));

r = await call('/api/officer/complaints', { headers: { 'x-officer-pin': '0000' } });
check('wrong PIN still rejected', r.status === 401, JSON.stringify(r.status));

r = await call('/api/officer/audit', { headers: { 'x-officer-pin': '2026' } });
check('legacy PIN acts as admin (audit readable)', r.status === 200, JSON.stringify(r.status));

// Expired token: signed correctly with the server's SESSION_SECRET (fixed for this suite
// via run-all env) but with exp in the past -> must be rejected as expired, not forged.
{
  const crypto = await import('node:crypto');
  const payload = Buffer.from(JSON.stringify({ username: 'officer1', level: '1', exp: Date.now() - 1000 })).toString('base64url');
  const sig = crypto.createHmac('sha256', process.env.SESSION_SECRET || 'batch4-test-secret').update(payload).digest('base64url');
  r = await call('/api/officer/complaints', { headers: { Authorization: `Bearer ${payload}.${sig}` } });
  check('expired token (correctly signed) -> 401 BAD_TOKEN', r.status === 401 && r.body?.error === 'BAD_TOKEN', JSON.stringify(r));
}

// ---------- legacy PIN OFF: production default rejects the PIN entirely ----------

{
  const { spawn } = await import('node:child_process');
  const port2 = 3900 + Math.floor(Math.random() * 90);
  const db2 = (await import('node:path')).join((await import('node:os')).tmpdir(), `b4-${Date.now()}.db`);
  const srv2 = spawn('node', ['server/index.js'], { env: { ...process.env, PORT: String(port2), DB_PATH: db2, NODE_ENV: 'production', LOG: '0', SESSION_SECRET: 'batch4-test-secret', DEMO_PASSWORD: 'civicdemo2026' }, stdio: 'ignore' });
  const BASE2 = `http://localhost:${port2}`;
  let up = false;
  for (let i = 0; i < 40 && !up; i++) { await new Promise((res) => setTimeout(res, 250)); try { up = (await fetch(BASE2 + '/api/health')).ok; } catch { /* wait */ } }
  if (!up) { check('legacy-off server started', false, 'no health'); }
  else {
    let r2 = await fetch(BASE2 + '/api/officer/complaints', { headers: { 'x-officer-pin': '2026' } });
    check('LEGACY_PIN unset in production: x-officer-pin -> 401', r2.status === 401, String(r2.status));
    r2 = await fetch(BASE2 + '/api/officer/complaints', { headers: { Authorization: `Bearer ${tok1}` } });
    check('bearer token still works in production mode', r2.status === 200, String(r2.status));
  }
  srv2.kill();
  try { (await import('node:fs')).unlinkSync(db2); } catch { /* ignore */ }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
