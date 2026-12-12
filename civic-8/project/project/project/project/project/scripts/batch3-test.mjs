// Batch 3 tests: /api/events validation, analytics field-accuracy math, clarify flow.
// Server suites get BASE_URL; the clarify checks hit /api/interpret, which is stateless.
const BASE = process.env.BASE_URL || 'http://localhost:3000';
let pass = 0, fail = 0;
const J = { 'Content-Type': 'application/json' };
const call = async (path, opts = {}) => {
  const res = await fetch(BASE + path, { headers: J, ...opts });
  const t = await res.text(); let body = null; try { body = JSON.parse(t); } catch { /* */ }
  return { status: res.status, body };
};
const post = (p, d) => call(p, { method: 'POST', body: JSON.stringify(d || {}) });
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + String(x).slice(0, 300)}`); };

// ---------- /api/events validation ----------

let r = await post('/api/events', { event: 'draft_shown', mode: 'voice' });
check('valid event (no meta) -> 201 ok', r.status === 201 && r.body?.ok === true, JSON.stringify(r));

r = await post('/api/events', { event: 'draft_corrected', mode: 'typed', meta: { field: 'location' } });
check('draft_corrected with meta field -> 201', r.status === 201, JSON.stringify(r));

r = await post('/api/events', { event: 'confirmed', mode: 'handsfree', meta: { category: 'POTHOLE' } });
check('confirmed with category meta -> 201', r.status === 201, JSON.stringify(r));

r = await post('/api/events', { event: 'not_a_real_event', mode: 'voice' });
check('unknown event name -> 400 BAD_EVENT', r.status === 400 && r.body?.error === 'BAD_EVENT', JSON.stringify(r));

r = await post('/api/events', { event: 'draft_shown', mode: 'carrier-pigeon' });
check('bad mode -> 400 BAD_MODE', r.status === 400 && r.body?.error === 'BAD_MODE', JSON.stringify(r));

r = await post('/api/events', { event: 'draft_shown', mode: null });
check('missing mode is allowed (null) -> 201', r.status === 201, JSON.stringify(r));

r = await post('/api/events', { event: 'draft_shown', mode: 'voice', meta: { nested: { a: 1 } } });
check('nested meta -> 400 BAD_META', r.status === 400 && r.body?.error === 'BAD_META', JSON.stringify(r));

r = await post('/api/events', { event: 'draft_shown', mode: 'voice', meta: [1, 2] });
check('array meta -> 400 BAD_META', r.status === 400 && r.body?.error === 'BAD_META', JSON.stringify(r));

r = await post('/api/events', { event: 'draft_shown', mode: 'voice', meta: { a: { deep: true } } });
check('deeply nested meta -> 400 BAD_META', r.status === 400 && r.body?.error === 'BAD_META', JSON.stringify(r));

r = await post('/api/events', { event: 'draft_shown', mode: 'voice', meta: { ok: 'a'.repeat(101) } });
check('string meta over 100 chars -> 400 BAD_META', r.status === 400, JSON.stringify(r));

r = await post('/api/events', { event: 'draft_shown', mode: 'voice', meta: { 'bad-key!': 1 } });
check('meta key with invalid chars -> 400 BAD_META', r.status === 400, JSON.stringify(r));

r = await post('/api/events', { event: 'draft_shown', mode: 'voice', meta: Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`k${i}`, 1])) });
check('meta with 11 keys -> 400 BAD_META', r.status === 400, JSON.stringify(r));

r = await post('/api/events', { event: 'draft_shown', mode: 'voice', meta: { n: 'not a number' } });
check('string-valued meta accepted -> 201', r.status === 201, JSON.stringify(r));

// No x-client-id header -> anonymous events are still counted
r = await post('/api/events', { event: 'cancelled', mode: 'typed' });
check('event without client id -> 201 (anon)', r.status === 201, JSON.stringify(r));

// ---------- analytics: field accuracy from the events just filed ----------

r = await call('/api/analytics');
const fa = r.body?.fieldAccuracy;
check('analytics returns fieldAccuracy', !!fa, JSON.stringify(r.body?.totals));
check('fieldAccuracy.n counts draft_shown events (3 above)', fa?.n === 3, JSON.stringify(fa));
check('small-sample warning at n < 20', fa?.smallSample === true && typeof fa?.warning === 'string', JSON.stringify(fa?.warning));
check('correction rate for location = 33.3% (1 of 3 shown)', fa?.correctionRate?.location === 33.3, JSON.stringify(fa?.correctionRate));
check('funnel: confirmed and cancelled counted', fa?.funnel?.confirmed === 1 && fa?.funnel?.cancelled === 1, JSON.stringify(fa?.funnel));
check('funnel dropOffRate = 33.3% (3 shown, 1 confirmed, 1 cancelled)', fa?.funnel?.dropOffRate === 33.3, JSON.stringify(fa?.funnel));

// ---------- clarify: ambiguous/low-confidence category ----------

// A weak category match ("road" alone scores 1 -> confidence 0.6) with no location triggers
// the clarifying question; a located phrase would reach 0.85 and file directly.
r = await post('/api/interpret', { text: 'there is a road problem', lang: 'en' });
check('low-confidence report asks a clarifying question', r.body?.intent === 'clarify' && /pothole|garbage|streetlight/i.test(r.body?.spokenReply || ''), JSON.stringify(r.body));

r = await post('/api/interpret', { text: 'there is a road problem', lang: 'en', context: { state: 'clarify_category' } });
check('category-bearing answer in clarify state completes the draft (POTHOLE)', r.body?.intent === 'file' && r.body?.draft?.category === 'POTHOLE' && r.body?.draft?.needsLocation === true, JSON.stringify(r.body));

r = await post('/api/interpret', { text: 'garbage', lang: 'en', context: { state: 'clarify_category' } });
check('bare category answer completes the draft', r.body?.intent === 'file' && r.body?.draft?.category === 'GARBAGE', JSON.stringify(r.body));
check('bare category without a place asks for the location', r.body?.draft?.needsLocation === true, JSON.stringify(r.body?.draft));

r = await post('/api/interpret', { text: 'near Adyar', lang: 'en', context: { state: 'clarify_category' } });
check('bare place answer in clarify state is not a category -> unknown', r.body?.intent === 'unknown', JSON.stringify(r.body));

r = await post('/api/interpret', { text: 'garbage near Adyar', lang: 'en', context: { state: 'clarify_category' } });
check('full phrase in clarify state files with location', r.body?.intent === 'file' && r.body?.draft?.category === 'GARBAGE' && r.body?.draft?.locationText === 'Adyar', JSON.stringify(r.body));

r = await post('/api/interpret', { text: 'garbage near Adyar', lang: 'en' });
check('confident phrase never asks to clarify', r.body?.intent === 'file' && r.body?.draft?.confidence >= 0.7, JSON.stringify(r.body));

// Tamil: clarify question and bare-category answer
r = await post('/api/interpret', { text: 'இருட்டு பிரச்சனை இருக்கு', lang: 'ta' });
check('Tamil uncategorised report asks (Tamil reply)', r.body?.intent === 'clarify' && /[குழி|குப்பை]/.test(r.body?.spokenReply || ''), JSON.stringify(r.body));
r = await post('/api/interpret', { text: 'குப்பை', lang: 'ta', context: { state: 'clarify_category' } });
check('Tamil bare category answer completes the draft', r.body?.intent === 'file' && r.body?.draft?.category === 'GARBAGE', JSON.stringify(r.body));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
