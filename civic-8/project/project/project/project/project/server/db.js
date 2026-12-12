// Single storage module for CivicLadder.
// All SQL lives here so the engine (sql.js / WebAssembly SQLite) can be swapped later.
// The database is persisted to DB_PATH after every write.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import initSqlJs from 'sql.js';

const require = createRequire(import.meta.url);

let SQL = null;
let db = null;
let dbFile = null;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS complaints (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  location_text TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT 'Chennai',
  severity TEXT NOT NULL,
  original_text TEXT NOT NULL,
  lang TEXT NOT NULL DEFAULT 'en',
  summary_en TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN',
  current_level INTEGER NOT NULL DEFAULT 1,
  level_deadline TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  resolved_at TEXT NULL
);
CREATE TABLE IF NOT EXISTS escalations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  complaint_id TEXT NOT NULL,
  from_level INTEGER NOT NULL,
  to_level INTEGER NOT NULL,
  reason TEXT NOT NULL,
  occurred_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

// ---------- low-level helpers ----------

function persist() {
  if (!db || !dbFile) return;
  const data = db.export();
  const tmp = `${dbFile}.tmp`;
  fs.writeFileSync(tmp, Buffer.from(data));
  fs.renameSync(tmp, dbFile); // atomic replace: a crash never leaves a half-written DB
}

function persistSoon() {
  // sql.js export is cheap at this app's scale; write synchronously so a crash never loses a write.
  persist();
}

function run(sql, params = []) {
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    stmt.step();
  } finally {
    stmt.free();
  }
  persistSoon();
}

function all(sql, params = []) {
  const stmt = db.prepare(sql);
  const rows = [];
  try {
    stmt.bind(params);
    while (stmt.step()) rows.push(stmt.getAsObject());
  } finally {
    stmt.free();
  }
  return rows;
}

function get(sql, params = []) {
  const rows = all(sql, params);
  return rows.length ? rows[0] : null;
}

// Force a synchronous write (used by graceful shutdown).
export function flushNow() {
  persist();
}

// ---------- settings ----------

function getSetting(key, fallback = null) {
  const row = get('SELECT value FROM settings WHERE key = ?', [key]);
  return row ? row.value : fallback;
}

function setSetting(key, value) {
  run(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, String(value)]
  );
}

// ---------- versioned migrations ----------
// Each step is idempotent (checks existence first) so already-upgraded DBs skip it safely.
// schema_migrations records applied version numbers; a fresh boot replays all steps on an
// empty schema, an old DB upgrades in place, and nothing ever drops or renames a column.
const MIGRATIONS = [
  { version: 1, up: () => {
      const have = new Set(all('PRAGMA table_info(complaints)').map((r) => r.name));
      const cols = [
        ['sim_offset_ms', 'INTEGER NOT NULL DEFAULT 0'],
        ['input_mode', 'TEXT NULL'],
        ['time_to_file_ms', 'INTEGER NULL'],
        ['support_count', 'INTEGER NOT NULL DEFAULT 0'],
        ['verified', 'INTEGER NULL'],
        ['is_demo', 'INTEGER NOT NULL DEFAULT 0'],
        ['resolution_note', 'TEXT NULL'],
        ['reopen_count', 'INTEGER NOT NULL DEFAULT 0'],
        ['ack_at', 'TEXT NULL'],
      ];
      let changed = false;
      for (const [name, def] of cols) {
        if (!have.has(name)) { db.run(`ALTER TABLE complaints ADD COLUMN ${name} ${def}`); changed = true; }
      }
      const evCols = new Set(all('PRAGMA table_info(escalations)').map((r) => r.name));
      if (!evCols.has('kind')) { db.run("ALTER TABLE escalations ADD COLUMN kind TEXT NOT NULL DEFAULT 'ESCALATION'"); changed = true; }
      db.run('CREATE TABLE IF NOT EXISTS supports (complaint_id TEXT NOT NULL, client_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (complaint_id, client_id))');
      return changed;
    } },
  { version: 2, up: () => {
      const have = new Set(all('PRAGMA table_info(complaints)').map((r) => r.name));
      let changed = false;
      for (const [name, def] of [['lat', 'REAL NULL'], ['lng', 'REAL NULL'], ['client_id', 'TEXT NULL'], ['request_id', 'TEXT NULL']]) {
        if (!have.has(name)) { db.run(`ALTER TABLE complaints ADD COLUMN ${name} ${def}`); changed = true; }
      }
      const idx = all("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_complaints_request_id'");
      if (!idx.length) { db.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_complaints_request_id ON complaints(request_id) WHERE request_id IS NOT NULL'); changed = true; }
      const idx2 = all("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_complaints_client'");
      if (!idx2.length) { db.run('CREATE INDEX IF NOT EXISTS idx_complaints_client ON complaints(client_id, category)'); changed = true; }
      return changed;
    } },
  { version: 3, up: () => {
      // Usage telemetry: one row per client event (draft shown/corrected/confirmed/cancelled,
      // voice errors, fallbacks). Powers "Field accuracy (real users)" in analytics.
      const have = all("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'usage_events'");
      if (!have.length) {
        db.run(`CREATE TABLE usage_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          client_id TEXT NOT NULL,
          event TEXT NOT NULL,
          mode TEXT NULL,
          meta TEXT NULL,
          created_at TEXT NOT NULL
        )`);
        db.run('CREATE INDEX IF NOT EXISTS idx_usage_events_event ON usage_events(event, created_at)');
        return true;
      }
      return false;
    } },
  { version: 4, up: () => {
      // Real officer accounts (Batch 4) + audit trail. Existing complaint tables untouched.
      const haveOff = all("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'officers'");
      if (!haveOff.length) {
        db.run(`CREATE TABLE officers (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          level TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          salt TEXT NOT NULL,
          active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL
        )`);
      }
      const haveAudit = all("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'audit_log'");
      if (!haveAudit.length) {
        db.run(`CREATE TABLE audit_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          actor TEXT NOT NULL,
          action TEXT NOT NULL,
          complaint_id TEXT NULL,
          detail TEXT NULL,
          at TEXT NOT NULL
        )`);
        db.run('CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(at)');
      }
      return true;
    } },
  { version: 5, up: () => {
      // Batch 5: risk-based deadlines + notifications outbox. Existing tables untouched.
      let changed = false;
      const cCols = new Set(all('PRAGMA table_info(complaints)').map((r) => r.name));
      if (!cCols.has('deadline_reason')) { db.run("ALTER TABLE complaints ADD COLUMN deadline_reason TEXT NULL"); changed = true; }
      const haveNotif = all("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'notifications'");
      if (!haveNotif.length) {
        db.run(`CREATE TABLE notifications (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          complaint_id TEXT NULL,
          recipient_role TEXT NOT NULL,
          channel TEXT NOT NULL DEFAULT 'sms',
          message TEXT NOT NULL,
          simulated INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL
        )`);
        db.run('CREATE INDEX IF NOT EXISTS idx_notifications_at ON notifications(created_at)');
        changed = true;
      }
      return changed;
    } },
];

function migrate() {
  db.run('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY)');
  const applied = new Set(all('SELECT version FROM schema_migrations').map((r) => r.version));
  let changed = false;
  for (const m of MIGRATIONS) {
    if (applied.has(m.version)) continue;
    const did = m.up();
    run('INSERT OR IGNORE INTO schema_migrations (version) VALUES (?)', [m.version]);
    if (did) changed = true;
  }
  if (changed) persist();
}

// True when an old-schema fixture (pre-migrations) upgrades cleanly without data loss.
export function migrationVersions() {
  return all('SELECT version FROM schema_migrations ORDER BY version').map((r) => r.version);
}

// ---------- init ----------

export async function initDb(dbPath = process.env.DB_PATH || './data/civicladder.db') {
  if (db) return api;
  const distDir = path.dirname(require.resolve('sql.js'));
  SQL = await initSqlJs({
    locateFile: (file) => path.join(distDir, file),
  });

  dbFile = path.isAbsolute(dbPath) ? dbPath : path.resolve(process.cwd(), dbPath);
  fs.mkdirSync(path.dirname(dbFile), { recursive: true });

  if (fs.existsSync(dbFile)) {
    // Rotate: bak3 -> bak2 -> bak -> current, keeping the last 3 backups.
    for (let i = 3; i >= 1; i--) {
      const from = i === 1 ? dbFile : `${dbFile}.bak${i - 1}`;
      const to = `${dbFile}.bak${i}`;
      try { if (fs.existsSync(from)) fs.copyFileSync(from, to); } catch { /* best effort */ }
    }
    try { fs.copyFileSync(dbFile, `${dbFile}.bak`); } catch { /* best effort */ }

    // Load, verifying with PRAGMA quick_check; a corrupt file is quarantined, never crashing the boot.
    try {
      db = new SQL.Database(fs.readFileSync(dbFile));
      const qc = all('PRAGMA quick_check');
      if (qc.length && qc[0].quick_check !== 'ok') throw new Error(`quick_check: ${JSON.stringify(qc[0])}`);
      db.run(SCHEMA); // idempotent, keeps older files compatible
    } catch (e) {
      const quarantine = `${dbFile}.corrupt-${Date.now()}`;
      try { fs.renameSync(dbFile, quarantine); } catch { /* ignore */ }
      console.error(`[civicladder] database failed to load (${e.message}); quarantined to ${quarantine}; starting fresh`);
      db = new SQL.Database();
      db.run(SCHEMA);
      persist();
    }
  } else {
    db = new SQL.Database();
    db.run(SCHEMA);
    persist();
  }

  migrate();

  // Seed the sequential complaint-id counter (CL-1001 onwards).
  if (!getSetting('next_id')) {
    const row = get(
      `SELECT MAX(CAST(SUBSTR(id, 4) AS INTEGER)) AS maxId FROM complaints WHERE id LIKE 'CL-%'`
    );
    const max = row && row.maxId ? row.maxId : 1000;
    setSetting('next_id', max + 1);
  }
  if (getSetting('clock_offset_ms') === null) {
    setSetting('clock_offset_ms', '0');
  }
  return api;
}

// ---------- complaints ----------

function nextComplaintId() {
  const next = parseInt(getSetting('next_id', '1001'), 10);
  setSetting('next_id', next + 1);
  return `CL-${next}`;
}

export function insertComplaint({ category, location_text, city, severity, original_text, lang, summary_en, createdAtIso, levelDeadlineIso, inputMode = null, timeToFileMs = null, isDemo = 0, lat = null, lng = null, clientId = null, requestId = null, deadlineReason = null }) {
  const id = nextComplaintId();
  run(
    `INSERT INTO complaints
       (id, category, location_text, city, severity, original_text, lang, summary_en, status, current_level, level_deadline, created_at, updated_at, resolved_at, input_mode, time_to_file_ms, is_demo, lat, lng, client_id, request_id, deadline_reason)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', 1, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, category, location_text, city, severity, original_text, lang, summary_en, levelDeadlineIso || createdAtIso, createdAtIso, createdAtIso, inputMode, timeToFileMs, isDemo ? 1 : 0, lat, lng, clientId, requestId, deadlineReason]
  );
  return getComplaint(id);
}

export function getComplaintByRequestId(requestId) {
  if (!requestId) return null;
  return get('SELECT * FROM complaints WHERE request_id = ?', [requestId]);
}

export function getComplaint(id) {
  return get('SELECT * FROM complaints WHERE id = ?', [id]);
}

export function getComplaintsByIds(ids) {
  if (!ids.length) return [];
  const placeholders = ids.map(() => '?').join(',');
  return all(`SELECT * FROM complaints WHERE id IN (${placeholders}) ORDER BY created_at DESC`, ids);
}

export function getOpenComplaints() {
  return all(`SELECT * FROM complaints WHERE status != 'RESOLVED'`);
}

export function escalateComplaint(id, { fromLevel, toLevel, reason, occurredAt, newDeadline }) {
  run(
    `INSERT INTO escalations (complaint_id, from_level, to_level, reason, occurred_at) VALUES (?, ?, ?, ?, ?)`,
    [id, fromLevel, toLevel, reason, occurredAt]
  );
  run(
    `UPDATE complaints SET current_level = ?, level_deadline = ?, status = 'ESCALATED', updated_at = ? WHERE id = ?`,
    [toLevel, newDeadline, occurredAt, id]
  );
}

export function resolveComplaint(id, atIso) {
  run(
    `UPDATE complaints SET status = 'RESOLVED', resolved_at = ?, updated_at = ?, verified = NULL WHERE id = ?`,
    [atIso, atIso, id]
  );
  return getComplaint(id);
}

export function getEscalations(complaintId) {
  return all(
    `SELECT * FROM escalations WHERE complaint_id = ? AND kind = 'ESCALATION' ORDER BY occurred_at ASC, id ASC`,
    [complaintId]
  );
}

// Full timeline: escalations plus officer / resident events (ack, resolve, reopen).
export function getEvents(complaintId) {
  return all(`SELECT * FROM escalations WHERE complaint_id = ? ORDER BY occurred_at ASC, id ASC`, [complaintId]);
}

export function logEvent(id, { kind, level, reason, at }) {
  run(`INSERT INTO escalations (complaint_id, from_level, to_level, reason, occurred_at, kind) VALUES (?, ?, ?, ?, ?, ?)`, [id, level, level, reason, at, kind]);
}

const EDITABLE = new Set(['status', 'current_level', 'level_deadline', 'updated_at', 'resolved_at', 'verified', 'resolution_note', 'reopen_count', 'ack_at', 'support_count', 'deadline_reason']);
export function setFields(id, fields) {
  const keys = Object.keys(fields).filter((k) => EDITABLE.has(k));
  if (!keys.length) return getComplaint(id);
  run(`UPDATE complaints SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => fields[k]), id]);
  return getComplaint(id);
}

export function getAllComplaints() {
  return all('SELECT * FROM complaints ORDER BY created_at DESC');
}

// One support per client per complaint; returns the new count.
export function addSupport(id, clientId, atIso) {
  run('INSERT OR IGNORE INTO supports (complaint_id, client_id, created_at) VALUES (?, ?, ?)', [id, clientId, atIso]);
  const n = get('SELECT COUNT(*) AS n FROM supports WHERE complaint_id = ?', [id]).n;
  setFields(id, { support_count: n });
  return n;
}

// ---------- usage telemetry ----------

const EVENT_NAMES = ['draft_shown', 'draft_corrected', 'confirmed', 'cancelled', 'voice_error', 'fallback_to_typed'];

export function insertUsageEvent({ clientId, event, mode, meta, createdAtIso }) {
  run('INSERT INTO usage_events (client_id, event, mode, meta, created_at) VALUES (?, ?, ?, ?, ?)',
    [clientId, event, mode, meta, createdAtIso]);
}

export function getUsageEvents() {
  return all('SELECT * FROM usage_events ORDER BY created_at ASC');
}

// ---------- notifications outbox (Batch 5) ----------
// Every message is stored (simulated=1). If NOTIFY_WEBHOOK_URL is set, the same JSON is
// POSTed to it; a webhook failure is logged and never affects the request.
export function insertNotification({ complaintId = null, recipientRole, channel = 'sms', message, createdAtIso }) {
  run('INSERT INTO notifications (complaint_id, recipient_role, channel, message, simulated, created_at) VALUES (?, ?, ?, ?, 1, ?)',
    [complaintId, recipientRole, channel, message, createdAtIso]);
}

export function getNotifications(limit = 200) {
  return all('SELECT * FROM notifications ORDER BY created_at DESC, id DESC LIMIT ?', [Math.min(Math.max(1, limit), 500)]);
}

export function countNotifications() {
  const row = get('SELECT COUNT(*) AS n FROM notifications');
  return row ? row.n : 0;
}

// ---------- officers + audit (Batch 4) ----------

export function getOfficerByUsername(username) {
  return get('SELECT * FROM officers WHERE username = ?', [String(username || '').toLowerCase()]);
}

export function insertOfficer({ username, name, level, passwordHash, salt, createdAtIso }) {
  run('INSERT INTO officers (username, name, level, password_hash, salt, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)',
    [String(username).toLowerCase(), name, level, passwordHash, salt, createdAtIso]);
  return getOfficerByUsername(username);
}

export function countOfficers() {
  const row = get('SELECT COUNT(*) AS n FROM officers');
  return row ? row.n : 0;
}

export function insertAudit({ actor, action, complaintId = null, detail = null, atIso }) {
  run('INSERT INTO audit_log (actor, action, complaint_id, detail, at) VALUES (?, ?, ?, ?, ?)',
    [actor, action, complaintId, detail, atIso]);
}

export function getAudit(limit = 200) {
  return all('SELECT * FROM audit_log ORDER BY at DESC, id DESC LIMIT ?', [Math.min(Math.max(1, limit), 500)]);
}

export function countComplaints() {
  const row = get('SELECT COUNT(*) AS n FROM complaints');
  return row ? row.n : 0;
}

// Per-complaint demo time: shifts only this complaint's clock.
export function addComplaintOffset(id, ms) {
  run('UPDATE complaints SET sim_offset_ms = sim_offset_ms + ? WHERE id = ?', [ms, id]);
  return getComplaint(id);
}

// ---------- clock ----------

export function getClockOffset() {
  return parseInt(getSetting('clock_offset_ms', '0'), 10) || 0;
}

export function setClockOffset(ms) {
  setSetting('clock_offset_ms', String(ms));
}

// ---------- exports ----------

const api = {
  run,
  all,
  get,
  getSetting,
  setSetting,
  insertComplaint,
  getComplaintByRequestId,
  getComplaint,
  getComplaintsByIds,
  getOpenComplaints,
  escalateComplaint,
  resolveComplaint,
  getEscalations,
  getClockOffset,
  setClockOffset,
  countComplaints,
  addComplaintOffset,
  getEvents,
  logEvent,
  setFields,
  getAllComplaints,
  addSupport,
  insertUsageEvent,
  getUsageEvents,
  getOfficerByUsername,
  insertOfficer,
  countOfficers,
  insertAudit,
  getAudit,
  insertNotification,
  getNotifications,
  countNotifications,
};

export default api;
