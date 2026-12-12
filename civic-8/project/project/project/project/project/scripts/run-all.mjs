// npm run test:all  -> NLP tests, then each API suite against a fresh temp server + database.
import { spawn, spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

// Per-suite env: a suite may need specific server env (e.g. FILE_LIMIT_PER_HOUR=5).
const SUITES = [
  { file: 'scripts/smoke-test.mjs' },
  { file: 'scripts/p0-test.mjs' },
  { file: 'scripts/p2-test.mjs' },
  { file: 'scripts/p3-test.mjs', env: { FILE_LIMIT_PER_HOUR: '5' } },
  { file: 'scripts/batch3-test.mjs' },
  { file: 'scripts/officer-auth-test.mjs', env: { SESSION_SECRET: 'batch4-test-secret', DEMO_PASSWORD: 'civicdemo2026' } },
  { file: 'scripts/batch5-test.mjs', env: { SESSION_SECRET: 'batch5-test-secret', DEMO_PASSWORD: 'civicdemo2026', NOTIFY_WEBHOOK_URL: '' } },
  { file: 'scripts/queue-test.mjs', noServer: true }, // pure, no server needed
];
const wanted = process.argv.slice(2);
const suites = wanted.length ? SUITES.filter((s) => wanted.some((w) => s.file.includes(w) || w === s.file)) : SUITES;
if (wanted.length && !suites.length) {
  console.error(`No suite matches: ${wanted.join(', ')} (known: ${SUITES.map((s) => s.file).join(', ')})`);
  process.exit(1);
}
const nlpFiles = ['scripts/extractor-test.mjs', 'scripts/offscript-test.mjs', 'scripts/heldout-test.mjs', 'scripts/commands-test.mjs', 'scripts/handsfree-sim.mjs'].filter((f) => fs.existsSync(f));
let failed = 0;
const run = (file, env = {}) => spawnSync('node', [file], { stdio: 'inherit', env: { ...process.env, ...env } }).status;

for (const f of nlpFiles) { console.log(`\n=== ${f} ===`); if (run(f)) failed++; }

let port = 3200 + Math.floor(Math.random() * 500);
for (const s of suites) {
  port++;
  // Pure (non-server) suites run without booting anything.
  if (s.noServer) { console.log(`\n=== ${s.file} ===`); if (run(s.file, s.env)) failed++; continue; }
  const db = path.join(os.tmpdir(), `cl-${Date.now()}-${port}.db`);
  const srv = spawn('node', ['server/index.js'], { env: { ...process.env, PORT: String(port), DB_PATH: db, NODE_ENV: 'production', LOG: '0', LEGACY_PIN: '1', ...(s.env || {}) }, stdio: 'ignore' });
  let up = false;
  for (let i = 0; i < 40 && !up; i++) {
    await new Promise((r) => setTimeout(r, 250));
    try { up = (await fetch(`http://localhost:${port}/api/health`)).ok; } catch { /* waiting */ }
  }
  console.log(`\n=== ${s.file} (server :${port}${s.env ? ' ' + JSON.stringify(s.env) : ''}) ===`);
  if (!up) { console.log('FAIL  server did not start'); failed++; } else if (run(s.file, { BASE_URL: `http://localhost:${port}`, LOG: '0', ...(s.env || {}) })) failed++;
  srv.kill(); try { fs.unlinkSync(db); } catch { /* ignore */ }
}
console.log(failed ? `\n${failed} suite(s) FAILED` : '\nALL SUITES PASSED');
process.exit(failed ? 1 : 0);
