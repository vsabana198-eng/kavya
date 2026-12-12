// Batch 1 server suite: replay, spam limits, health, coordinates, migrations,
// old-schema upgrade, corrupt-DB quarantine, SIGTERM flush.
// Needs a server with FILE_LIMIT_PER_HOUR=5 (run-all.mjs supplies it; standalone
// runs boot their own on a private port).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + String(x).slice(0, 300)}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- helpers ----------

const post = async (base, p, body, headers = {}) => {
  const res = await fetch(base + p, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body || {}), headers: { 'Content-Type': 'application/json', ...headers } });
  const t = await res.text(); let b = null; try { b = JSON.parse(t); } catch { /* */ }
  return { status: res.status, body: b, headers: res.headers };
};
const get = async (base, p) => {
  const res = await fetch(base + p);
  const t = await res.text(); let b = null; try { b = JSON.parse(t); } catch { /* */ }
  return { status: res.status, body: b, headers: res.headers };
};
const file = (base, loc, extra = {}, clientId = 'p3-main') =>
  post(base, '/api/complaints', { category: 'POTHOLE', location_text: loc, city: 'Chennai', severity: 'MEDIUM', original_text: 'pothole ' + loc, lang: 'en', ...extra }, clientId ? { 'x-client-id': clientId } : {});

function spawnServer(port, dbPath, extraEnv = {}) {
  const srv = spawn('node', ['server/index.js'], {
    env: { ...process.env, PORT: String(port), DB_PATH: dbPath, NODE_ENV: 'production', LOG: '0', SEED: '0', ...extraEnv },
    stdio: 'ignore',
  });
  return srv;
}
async function waitUp(base, tries = 60) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(base + '/api/health'); if (r.ok) return true; } catch { /* booting */ }
    await sleep(250);
  }
  return false;
}
const stopServer = (srv) => new Promise((done) => {
  if (srv.exitCode !== null) return done();
  srv.on('exit', () => done());
  srv.kill(); // SIGTERM: exercises the graceful-flush path
});

// ---------- pick the API server ----------

// Standalone runs boot their own main server on a private port; run-all.mjs passes BASE_URL.
const OWN = !process.env.BASE_URL;
let _own = null;
const BASE = OWN ? '' : process.env.BASE_URL;
const portBase = BASE ? Number(new URL(BASE).port || '3000') : 3450;
if (OWN) {
  const db = path.join(os.tmpdir(), `cl-p3-main-${Date.now()}.db`);
  _own = spawnServer(3450, db, { FILE_LIMIT_PER_HOUR: '5' });
  process.on('exit', () => { try { _own.kill(); } catch { /* */ } try { fs.unlinkSync(db); } catch { /* */ } try { fs.unlinkSync(db + '.bak'); } catch { /* */ } });
}
const MAIN = OWN ? 'http://localhost:3450' : BASE;
if (OWN && !(await waitUp(MAIN))) {
  console.log('FAIL  standalone boot: own server did not come up on :3450');
  process.exit(1);
}

// ---------- 1. replay: same request_id -> same complaint, exactly one row ----------
{
  const rid = 'r-p3-replay-' + Date.now();
  const cid = 'p3-replay';
  const a = await file(MAIN, 'Replay Street', { request_id: rid }, cid);
  const b = await file(MAIN, 'Replay Street', { request_id: rid }, cid);
  check('replay: second POST with the same request_id returns the SAME id', a.status === 201 && b.status === 200 && a.body?.id === b.body?.id, `${a.status}/${b.status} ${a.body?.id} vs ${b.body?.id}`);
  check('replay: second response is flagged replay:true', b.body?.replay === true, JSON.stringify(b.body).slice(0, 120));
  const before = (await get(MAIN, '/api/analytics')).body.totals.real;
  const c = await file(MAIN, 'Replay Street', { request_id: rid }, cid);
  const after = (await get(MAIN, '/api/analytics')).body.totals.real;
  check('replay: a third retry stores no additional row', c.status === 200 && after === before, `real ${before} -> ${after}`);
}

// ---------- 2. ALREADY_FILED needs x-client-id; location compared case-insensitively ----------
{
  const cid = 'p3-dup';
  const loc = 'DupCheck Street ' + Date.now();
  const a = await file(MAIN, loc, {}, cid);
  const b = await file(MAIN, loc.toLowerCase(), {}, cid); // same text, different case
  check('ALREADY_FILED: same device, same category+location (case-insensitive) -> 409', a.status === 201 && b.status === 409 && b.body?.error === 'ALREADY_FILED' && b.body?.existingId === a.body?.id, `${a.status}/${b.status} ${JSON.stringify(b.body)}`);
  const c = await file(MAIN, loc, {}, null); // no x-client-id at all
  check('ALREADY_FILED: without x-client-id no 409 (a new complaint is created)', c.status === 201 && c.body?.id !== a.body?.id, String(c.status));
}

// ---------- 3. device filing limit (FILE_LIMIT_PER_HOUR=5), other device unaffected ----------
{
  const cid = 'p3-flood';
  const statuses = [];
  for (let i = 0; i < 6; i++) statuses.push((await file(MAIN, 'Flood Lane ' + i, {}, cid)).status);
  check('filing limit: 5 filings OK, the 6th is 429 FILING_LIMIT', statuses.slice(0, 5).every((s) => s === 201) && statuses[5] === 429, statuses.join(','));
  const limited = await post(MAIN, '/api/complaints', { category: 'POTHOLE', location_text: 'Flood Lane X', city: 'Chennai', severity: 'MEDIUM', original_text: 'x', lang: 'en' }, { 'x-client-id': cid });
  check('filing limit: 429 body names FILING_LIMIT and the window', limited.status === 429 && limited.body?.error === 'FILING_LIMIT' && limited.body?.windowHours === 1, JSON.stringify(limited.body));
  const other = await file(MAIN, 'Other Device Street', {}, 'p3-other');
  check('filing limit: a different device is NOT affected', other.status === 201, String(other.status));
}

// ---------- 4. support limited to 30/hour/device ----------
{
  const made = await file(MAIN, 'Support Street', {}, 'p3-supfile');
  const cid = 'p3-support';
  const headers = { 'x-client-id': cid };
  let last = null;
  for (let i = 0; i < 31; i++) last = await post(MAIN, `/api/complaints/${made.body.id}/support`, { clientId: 'sup-dev-1' }, headers);
  check('support limit: 30 supports fine, the 31st from the same device is 429', last.status === 429 && last.body?.error === 'FILING_LIMIT', `last=${last.status} ${JSON.stringify(last.body)}`);
  const otherDev = await post(MAIN, `/api/complaints/${made.body.id}/support`, { clientId: 'sup-dev-2' }, { 'x-client-id': 'p3-support-2' });
  check('support limit: another device can still support', otherDev.status === 200, String(otherDev.status));
}

// ---------- 5. BAD_JSON ----------
{
  const r = await post(MAIN, '/api/complaints', '{not json at all', { 'x-client-id': 'p3-badjson' });
  check('BAD_JSON: malformed body -> 400 BAD_JSON (never a 500)', r.status === 400 && r.body?.error === 'BAD_JSON', `${r.status} ${JSON.stringify(r.body)}`);
}

// ---------- 6. x-request-id on normal responses ----------
{
  const h = (await get(MAIN, '/api/health')).headers.get('x-request-id');
  const echoed = await post(MAIN, '/api/interpret', { text: 'pothole in Adyar', lang: 'en', knownIds: [] }, { 'x-request-id': 'p3-echo-123' });
  check('x-request-id: present on GET responses', typeof h === 'string' && h.length > 8, String(h));
  check('x-request-id: a client-supplied id is echoed back', echoed.headers.get('x-request-id') === 'p3-echo-123', String(echoed.headers.get('x-request-id')));
}

// ---------- 7. deep health fields ----------
{
  const r = await get(MAIN, '/api/health');
  const b = r.body || {};
  check('health: ok, service, version, uptimeSec, time present',
    b.ok === true && b.service === 'civicladder' && typeof b.version === 'string' && typeof b.uptimeSec === 'number' && !Number.isNaN(Date.parse(b.time)), JSON.stringify(b));
  check('health: db sub-object with ok + complaints count', b.db && b.db.ok === true && typeof b.db.complaints === 'number', JSON.stringify(b.db));
}

// ---------- 8. lat/lng stored (rounded to 5 decimals) ----------
{
  const r = await file(MAIN, 'Geo Street', { lat: 13.087842999, lng: 80.270721499 }, 'p3-geo');
  check('lat/lng: valid coordinates are stored rounded to 5 decimals', r.status === 201 && r.body?.lat === 13.08784 && r.body?.lng === 80.27072, `${r.status} lat=${r.body?.lat} lng=${r.body?.lng}`);
  const bad = await file(MAIN, 'Geo Street Bad', { lat: 999, lng: 'x' }, 'p3-geo2');
  check('lat/lng: out-of-range coordinates -> 400 BAD_COORDS', bad.status === 400 && bad.body?.error === 'BAD_COORDS', `${bad.status} ${JSON.stringify(bad.body)}`);
}

// ---------- 9+10. restart on the same DB: SIGTERM flush, idempotent migrations, IDs continue ----------
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-p3-'));
  const dbPath = path.join(dir, 'restart.db');
  const port = portBase + 21;
  const base = `http://localhost:${port}`;
  const s1 = spawnServer(port, dbPath);
  check('restart: first boot is healthy', await waitUp(base), base);
  const made = await file(base, 'Restart Street', {}, 'p3-restart');
  check('restart: complaint filed on the first boot', made.status === 201 && /^CL-\d+$/.test(made.body?.id || ''), JSON.stringify(made.body).slice(0, 120));
  await stopServer(s1);

  const s2 = spawnServer(port, dbPath);
  check('restart: second boot on the SAME db file is healthy (migrations idempotent)', await waitUp(base), base);
  const again = await get(base, `/api/complaints/${made.body.id}`);
  check('restart: the complaint survived the SIGTERM restart', again.status === 200 && again.body?.id === made.body.id && again.body?.location_text === 'Restart Street', JSON.stringify(again.body).slice(0, 120));
  const next = await file(base, 'Restart Street Two', {}, 'p3-restart');
  check('restart: id numbering continues after the restart (no duplicate/collision)', next.status === 201 && Number(next.body.id.slice(3)) === Number(made.body.id.slice(3)) + 1, `${made.body.id} -> ${next.body?.id}`);
  await stopServer(s2);
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* tmp */ }
}

// ---------- 11. old-schema fixture DB upgrades without data loss ----------
{
  const require = createRequire(import.meta.url);
  const initSqlJs = require('sql.js');
  const distDir = path.dirname(require.resolve('sql.js'));
  const SQL = await initSqlJs({ locateFile: (f) => path.join(distDir, f) });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-p3-'));
  const dbPath = path.join(dir, 'legacy.db');
  const legacy = new SQL.Database();
  // Pre-migration schema: the base tables WITHOUT any Batch-0/1 columns.
  legacy.run(`
    CREATE TABLE complaints (id TEXT PRIMARY KEY, category TEXT NOT NULL, location_text TEXT NOT NULL, city TEXT NOT NULL DEFAULT 'Chennai', severity TEXT NOT NULL, original_text TEXT NOT NULL, lang TEXT NOT NULL DEFAULT 'en', summary_en TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'OPEN', current_level INTEGER NOT NULL DEFAULT 1, level_deadline TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, resolved_at TEXT NULL);
    CREATE TABLE escalations (id INTEGER PRIMARY KEY AUTOINCREMENT, complaint_id TEXT NOT NULL, from_level INTEGER NOT NULL, to_level INTEGER NOT NULL, reason TEXT NOT NULL, occurred_at TEXT NOT NULL);
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    INSERT INTO complaints (id, category, location_text, city, severity, original_text, lang, summary_en, status, current_level, level_deadline, created_at, updated_at, resolved_at)
      VALUES ('CL-1042', 'POTHOLE', 'Legacy Lane', 'Chennai', 'HIGH', 'old pothole row', 'en', 'Pothole reported at Legacy Lane', 'OPEN', 1, '2020-01-01T00:00:00.000Z', '2020-01-01T00:00:00.000Z', '2020-01-01T00:00:00.000Z', NULL);
  `);
  fs.writeFileSync(dbPath, Buffer.from(legacy.export()));

  const port = portBase + 22;
  const base = `http://localhost:${port}`;
  const srv = spawnServer(port, dbPath);
  check('legacy db: old-schema file boots cleanly (upgrade in place)', await waitUp(base), base);
  const old = await get(base, '/api/complaints/CL-1042');
  check('legacy db: the pre-migration row survives with its data',
    old.status === 200 && old.body?.category === 'POTHOLE' && old.body?.location_text === 'Legacy Lane' && old.body?.original_text === 'old pothole row', JSON.stringify(old.body).slice(0, 200));
  check('legacy db: new columns default safely on the old row (no crash, no NULL spam)', old.body?.support_count === 0 && old.body?.verified === null && old.body?.lat === null, `support_count=${old.body?.support_count} verified=${old.body?.verified}`);
  const fresh = await file(base, 'New Build Street', {}, 'p3-legacy');
  check('legacy db: ID numbering continues from the old max (CL-1043)', fresh.status === 201 && fresh.body?.id === 'CL-1043', String(fresh.body?.id));
  await stopServer(srv);
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* tmp */ }
}

// ---------- 12. corrupt DB file is quarantined, boot stays fresh ----------
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-p3-'));
  const dbPath = path.join(dir, 'broken.db');
  fs.writeFileSync(dbPath, Buffer.from('this is definitely not a sqlite database file'));
  const port = portBase + 23;
  const base = `http://localhost:${port}`;
  const srv = spawnServer(port, dbPath);
  check('corrupt db: server boots instead of crashing', await waitUp(base), base);
  const h = (await get(base, '/api/health')).body;
  check('corrupt db: starts fresh (empty db, healthy)', h?.ok === true && h?.db?.complaints === 0, JSON.stringify(h));
  const quarantined = fs.readdirSync(dir).filter((f) => f.startsWith('broken.db.corrupt-'));
  check('corrupt db: the bad file was quarantined, not deleted', quarantined.length === 1 && fs.statSync(path.join(dir, quarantined[0])).size > 0, quarantined.join(','));
  await stopServer(srv);
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* tmp */ }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
