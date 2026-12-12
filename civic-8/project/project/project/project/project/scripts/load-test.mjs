// Zero-dependency load test: 30 virtual users mixing interpret / create / get / list
// for 20s against BASE_URL. Prints p50/p95/p99 + errors; exit 1 if error rate >1%
// or p95 >1500ms. NOT part of test:all. Run: npm run test:load
//   BASE_URL=http://localhost:3000 npm run test:load
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const DURATION_MS = parseInt(process.env.LOAD_DURATION_MS || '20000', 10);
const USERS = parseInt(process.env.LOAD_USERS || '30', 10);

const latencies = [];
let errors = 0;
let total = 0;
let stop = false;

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const SAMPLES = ['pothole in Anna Nagar', 'garbage piling up in Velachery', 'street light not working in Adyar', 'no trash collection in Mylapore'];
const PLACES = ['Load Test Lane 1', 'Load Test Lane 2', 'Load Test Lane 3'];

async function call(path, opts = {}, headers = {}) {
  const t0 = Date.now();
  try {
    const res = await fetch(BASE + path, { headers: { 'Content-Type': 'application/json', ...headers }, ...opts });
    await res.arrayBuffer();
    const ms = Date.now() - t0;
    total++; latencies.push(ms);
    if (res.status >= 500) errors++; // 4xx from limits is client behaviour, not a server failure
    return res;
  } catch (e) {
    total++; errors++;
    return null;
  }
}

async function user(userId) {
  const clientId = `load-${userId}`;
  while (!stop) {
    const roll = Math.random();
    if (roll < 0.5) {
      await call('/api/interpret', { method: 'POST', body: JSON.stringify({ text: pick(SAMPLES), lang: 'en', knownIds: [] }) }, { 'x-client-id': clientId });
    } else if (roll < 0.75) {
      const rid = `r-load-${userId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const res = await call('/api/complaints', {
        method: 'POST',
        body: JSON.stringify({ category: 'POTHOLE', location_text: pick(PLACES), city: 'Chennai', severity: 'LOW', original_text: 'load test pothole', lang: 'en', request_id: rid }),
      }, { 'x-client-id': clientId });
      let id = null;
      try { id = res && res.status === 201 ? (await res.json()).id : null; } catch { /* non-JSON */ }
      if (id) await call(`/api/complaints/${id}`);
    } else if (roll < 0.9) {
      await call('/api/complaints?ids=CL-1001,CL-1002');
    } else {
      await call('/api/health');
    }
    await new Promise((r) => setTimeout(r, 20 + Math.random() * 60)); // think time
  }
}

function pct(arr, p) {
  if (!arr.length) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

console.log(`Load test: ${USERS} users, ${DURATION_MS / 1000}s against ${BASE}`);
const started = Date.now();
const workers = Array.from({ length: USERS }, (_, i) => user(i));
await new Promise((r) => setTimeout(r, DURATION_MS));
stop = true;
await Promise.allSettled(workers);

const errPct = total ? (errors / total) * 100 : 0;
const p50 = pct(latencies, 50), p95 = pct(latencies, 95), p99 = pct(latencies, 99);
console.log(`\nRequests: ${total}  Errors: ${errors} (${errPct.toFixed(2)}%)`);
console.log(`Latency ms: p50=${p50}  p95=${p95}  p99=${p99}  max=${latencies.length ? Math.max(...latencies) : 0}`);
console.log(`Throughput: ${(total / ((Date.now() - started) / 1000)).toFixed(1)} req/s`);

const failed = errPct > 1 || p95 > 1500;
console.log(failed ? `\nFAILED (error rate >1% or p95 >1500ms)` : '\nPASS');
process.exit(failed ? 1 : 0);
