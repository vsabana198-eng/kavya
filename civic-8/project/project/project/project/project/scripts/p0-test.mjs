// P0 reliability tests: per-complaint demo time, shared-Wi-Fi rate limit, seed data.
const BASE = process.env.BASE_URL || 'http://localhost:3000';
let pass = 0, fail = 0;
const J = { 'Content-Type': 'application/json' };
const call = async (path, opts = {}) => {
  const res = await fetch(BASE + path, { headers: J, ...opts });
  const t = await res.text(); let body = null; try { body = JSON.parse(t); } catch { /* */ }
  return { status: res.status, body };
};
const post = (p, d) => call(p, { method: 'POST', body: JSON.stringify(d || {}) });
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + x}`); };
const mk = (loc) => post('/api/complaints', { category: 'POTHOLE', location_text: loc, city: 'Chennai', severity: 'HIGH', original_text: 'pothole ' + loc, lang: 'en' });

// seed
let r = await call('/api/complaints?ids=CL-1001,CL-1002,CL-1003');
check('fresh database is seeded with sample complaints', (r.body?.complaints || []).length === 3, JSON.stringify(r.body));
check('sample complaints are flagged is_demo', (r.body?.complaints || []).every((c) => c.is_demo === 1));
check('sample data already shows real escalation history', (r.body?.complaints || []).some((c) => c.current_level > 1));

// per-complaint time
const a = (await mk('Test Street A')).body, b = (await mk('Test Street B')).body;
r = await post(`/api/complaints/${a.id}/advance`, { days: 3 });
check('advance one complaint escalates it', r.status === 200 && r.body.current_level >= 3, JSON.stringify(r.body));
r = await call(`/api/complaints/${b.id}`);
check('advancing A leaves B unchanged (level 1, no escalations)', r.body.current_level === 1 && r.body.escalations.length === 0, JSON.stringify(r.body));
r = await post(`/api/complaints/${a.id}/advance`, { days: 0 });
check('advance rejects days <= 0', r.status === 400);
r = await post('/api/complaints/CL-9999/advance', { days: 1 });
check('advance unknown id -> 404', r.status === 404);
r = await post(`/api/complaints/${a.id}/resolve`);
check('resolve still works after advance', r.body?.status === 'RESOLVED');
// legacy global demo clock still works
await post('/api/demo/reset');
const c = (await mk('Test Street C')).body;
r = await post('/api/demo/advance', { days: 1.1 });
r = await call(`/api/complaints/${c.id}`);
check('legacy /api/demo/advance still escalates', r.body.current_level >= 2, JSON.stringify(r.body));
await post('/api/demo/reset');

// rate limit: 300 requests from one IP succeed, health never counted
let ok = 0;
for (let i = 0; i < 300; i++) { const x = await call('/api/clock'); if (x.status === 200) ok++; }
check('300 requests from one IP all succeed', ok === 300, `ok=${ok}`);
let hok = 0;
for (let i = 0; i < 800; i++) { const x = await call('/api/health'); if (x.status === 200) hok++; }
check('800 health pings never rate-limited', hok === 800, `ok=${hok}`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
