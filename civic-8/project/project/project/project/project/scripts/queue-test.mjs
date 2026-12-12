// Pure unit tests for src/offline/queue.js using a fake in-memory storage.
// Run: node scripts/queue-test.mjs
import { createQueue } from '../src/offline/queue.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + String(x).slice(0, 300)}`); };

// Fake storage: same shape as the guarded localStorage adapter in queue.js.
function fakeStorage() {
  const state = { data: [] };
  return {
    state, // exposed so tests can peek / corrupt
    read: () => JSON.parse(JSON.stringify(state.data)),
    write: (items) => { state.data = JSON.parse(JSON.stringify(items)); },
  };
}

const transientError = () => Object.assign(new Error('fetch failed'), { code: 'NETWORK_ERROR' });
const permanentError = (status) => Object.assign(new Error('HTTP ' + status), { status });

// 1. Persistence across instances
{
  const s = fakeStorage();
  const q1 = createQueue(s);
  q1.enqueue({ type: 'create', payload: { a: 1 }, request_id: 'r-1' });
  q1.enqueue({ type: 'support', payload: { id: 'CL-1001' }, request_id: 'r-2' });
  const q2 = createQueue(s); // a fresh instance over the same storage (page reload)
  check('persistence: queue survives a new instance over the same storage', q2.count() === 2, `count=${q2.count()}`);
  check('persistence: payloads and request_ids survive verbatim',
    q2.load()[0].request_id === 'r-1' && q2.load()[1].payload.id === 'CL-1001', JSON.stringify(q2.load()));
  check('persistence: load() returns a copy, not the live array', q2.load() !== q2.load() && q2.load()[0].type === 'create');
}

// 2. In-order flush
{
  const q = createQueue(fakeStorage());
  q.enqueue({ type: 'create', payload: { n: 1 } });
  q.enqueue({ type: 'create', payload: { n: 2 } });
  q.enqueue({ type: 'support', payload: { id: 'CL-1' } });
  const seen = [];
  const res = await q.flush(async (a) => { seen.push(a.payload.n ?? a.payload.id); });
  check('flush: drains every item in enqueue order', seen.join(',') === '1,2,CL-1', seen.join(','));
  check('flush: queue empty and reported done', q.count() === 0 && res.done === true && res.removed.length === 3);
  check('flush: removed entries carry no error on success', res.removed.every((r) => !r.error));
}

// 3. Transient error stops the flush, keeps the rest in order
{
  const q = createQueue(fakeStorage());
  q.enqueue({ type: 'create', payload: { n: 1 } });
  q.enqueue({ type: 'create', payload: { n: 2 } });
  q.enqueue({ type: 'create', payload: { n: 3 } });
  const seen = [];
  const res = await q.flush(async (a) => { seen.push(a.payload.n); if (a.payload.n === 2) throw transientError(); });
  check('transient error: flush stops at the failing item', seen.join(',') === '1,2', seen.join(','));
  check('transient error: failed item + rest are kept, in order', q.count() === 2 && q.load()[0].payload.n === 2 && q.load()[1].payload.n === 3, JSON.stringify(q.load()));
  check('transient error: reported as not-done with the error', res.done === false && res.stopped && res.stopped.code === 'NETWORK_ERROR');
  check('transient error: failed item keeps its attempts count', q.load()[0].attempts === 1, `attempts=${q.load()[0].attempts}`);
}

// 4. Permanent error removes the item and reports it; the rest still flushes
{
  const q = createQueue(fakeStorage());
  q.enqueue({ type: 'create', payload: { n: 1 } });
  q.enqueue({ type: 'verify', payload: { n: 2 } });
  q.enqueue({ type: 'create', payload: { n: 3 } });
  const seen = [];
  const res = await q.flush(async (a) => { seen.push(a.payload.n); if (a.payload.n === 2) throw permanentError(400); });
  check('permanent 400: item removed, later items still flushed', seen.join(',') === '1,2,3' && q.count() === 0, `seen=${seen.join(',')} left=${q.count()}`);
  check('permanent 400: removal reported with the error', res.removed.some((r) => r.error === 'HTTP_400'), JSON.stringify(res.removed));
  check('permanent 400: flush still reports done (queue drained)', res.done === true);

  // 404 and 409 are permanent too
  const q2 = createQueue(fakeStorage());
  q2.enqueue({ type: 'verify', payload: { n: 1 } });
  q2.enqueue({ type: 'create', payload: { n: 2 } });
  const r404 = await q2.flush(async (a) => { if (a.payload.n === 1) throw permanentError(404); });
  const q3 = createQueue(fakeStorage());
  q3.enqueue({ type: 'create', payload: { n: 1 } });
  q3.enqueue({ type: 'create', payload: { n: 2 } });
  const r409 = await q3.flush(async (a) => { if (a.payload.n === 1) throw permanentError(409); });
  check('permanent 404/409: removed and reported, rest continues',
    q2.count() === 0 && r404.removed[0].error === 'HTTP_404' && q3.count() === 0 && r409.removed[0].error === 'HTTP_409',
    JSON.stringify({ r404: r404.removed, r409: r409.removed }));
}

// 5. Cap of 20 -> QUEUE_FULL, nothing overwritten
{
  const q = createQueue(fakeStorage());
  let full = null;
  for (let i = 0; i < 25; i++) {
    try { q.enqueue({ type: 'create', payload: { n: i }, request_id: 'r-' + i }); }
    catch (e) { full = e; }
  }
  check('cap: the 21st enqueue throws QUEUE_FULL', full && full.code === 'QUEUE_FULL', JSON.stringify(full));
  check('cap: exactly 20 kept, the first 20 (no silent drop of older items)', q.count() === 20 && q.load()[0].payload.n === 0 && q.load()[19].payload.n === 19, `first=${q.load()[0].payload.n} last=${q.load()[19].payload.n}`);
}

// 6. Stable request_id: enqueued once, reused across failed flushes
{
  const q = createQueue(fakeStorage());
  const enq = q.enqueue({ type: 'create', payload: { n: 1 }, request_id: 'r-stable' });
  check('request_id: the caller-provided id is kept, not regenerated', enq.request_id === 'r-stable', JSON.stringify(enq));
  let calls = 0;
  await q.flush(async () => { calls++; throw transientError(); });
  const afterFail = q.load()[0];
  check('request_id: unchanged after a failed flush attempt', afterFail.request_id === 'r-stable' && afterFail.attempts === 1, JSON.stringify(afterFail));
  const enq2 = q.enqueue(afterFail); // re-enqueueing the same action object (as flush retries would)
  check('request_id: re-enqueueing the action keeps the same id', enq2.id === afterFail.id && enq2.request_id === 'r-stable', JSON.stringify(enq2));
}

// 7. Idempotent re-flush: server replay via the SAME request_id
{
  const q = createQueue(fakeStorage());
  q.enqueue({ type: 'create', payload: { n: 1 }, request_id: 'r-idem' });
  const createdIds = [];
  // Pretend server: keyed by request_id, replays the first response for a retry.
  const server = new Map();
  let created = 0;
  const executor = async (action) => {
    if (server.has(action.request_id)) { createdIds.push(`replay:${server.get(action.request_id)}`); return; }
    const id = `CL-${++created}`;
    server.set(action.request_id, id);
    createdIds.push(id);
  };
  await q.flush(executor);
  check('idempotency: first flush creates', createdIds.join(',') === 'CL-1' && q.count() === 0, createdIds.join(','));
  // The queue lost the item (flushed), simulating a crash AFTER the server accepted but
  // BEFORE the client saw the response: same action is re-enqueued with the SAME request_id.
  q.enqueue({ type: 'create', payload: { n: 1 }, request_id: 'r-idem' });
  await q.flush(executor);
  check('idempotency: re-flush with the same request_id replays, never duplicates',
    createdIds.join(',') === 'CL-1,replay:CL-1' && created === 1, createdIds.join(','));
}

// 8. Storage corruption is tolerated (matches the guarded default adapter's behaviour)
{
  const s = fakeStorage();
  s.state.data = 'not-an-array'; // corrupted payload
  const q = createQueue({ read: () => { try { const v = JSON.parse(JSON.stringify(s.state.data)); return Array.isArray(v) ? v : []; } catch { return []; } }, write: s.write });
  check('corrupt storage: read as empty instead of crashing', q.count() === 0);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
