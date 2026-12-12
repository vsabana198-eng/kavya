// Outcome loop, officer console, duplicates, analytics, hands-free commands (API level).
const BASE = process.env.BASE_URL || 'http://localhost:3000';
let pass = 0, fail = 0;
const call = async (path, opts = {}, pin) => {
  const res = await fetch(BASE + path, { headers: { 'Content-Type': 'application/json', ...(pin ? { 'x-officer-pin': pin } : {}) }, ...opts });
  const t = await res.text(); let body = null; try { body = JSON.parse(t); } catch { /* */ }
  return { status: res.status, body };
};
const post = (p, d, pin) => call(p, { method: 'POST', body: JSON.stringify(d || {}) }, pin);
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + String(x).slice(0, 300)}`); };
const file = (loc, extra = {}) => post('/api/complaints', { category: 'POTHOLE', location_text: loc, city: 'Chennai', severity: 'MEDIUM', original_text: 'pothole ' + loc, lang: 'en', ...extra });
const PIN = '2026';

// ----- officer auth
let r = await call('/api/officer/complaints');
check('officer console rejects missing PIN (401)', r.status === 401);
r = await call('/api/officer/complaints', {}, '0000');
check('officer console rejects wrong PIN (401)', r.status === 401);
r = await call('/api/officer/complaints', {}, PIN);
check('officer list works with PIN and is labelled simulated', r.status === 200 && r.body.simulated === true && r.body.complaints.length >= 10, JSON.stringify(r.body).slice(0, 200));
const list = r.body.complaints;
const firstResolvedIdx = list.findIndex((c) => c.status === 'RESOLVED');
check('open complaints sort before resolved', firstResolvedIdx === -1 || list.slice(0, firstResolvedIdx).every((c) => c.status !== 'RESOLVED'));
const firstNonOverdueOpen = list.findIndex((c) => c.status !== 'RESOLVED' && !c.overdue);
check('overdue complaints come first among open ones', firstNonOverdueOpen === -1 || list.slice(firstNonOverdueOpen).filter((c) => c.status !== 'RESOLVED').every((c) => !c.overdue));
r = await call('/api/officer/complaints?level=1&category=garbage', {}, PIN);
check('officer filters by level and category', r.body.complaints.every((c) => c.current_level === 1 && c.category === 'GARBAGE'));
r = await call('/api/officer/complaints?q=anna%20nagar', {}, PIN);
check('officer filters by locality text', r.body.complaints.length >= 2 && r.body.complaints.every((c) => /anna nagar/i.test(c.location_text)));

// ----- voice filing metrics + non-Chennai city
const v = (await file('Test Lane V', { input_mode: 'voice', time_to_file_ms: 8000 })).body;
const ty = (await file('Test Lane T', { input_mode: 'typed', time_to_file_ms: 20000 })).body;
check('input_mode and time_to_file_ms stored', v.input_mode === 'voice' && v.time_to_file_ms === 8000 && ty.input_mode === 'typed');
const bad = (await file('Test Lane B', { input_mode: 'telepathy', time_to_file_ms: -5 })).body;
check('invalid input_mode / time are ignored, not stored', bad.input_mode === null && bad.time_to_file_ms === null);
r = await post('/api/interpret', { text: 'pothole near Koramangala Bengaluru', lang: 'en', knownIds: [] });
check('non-Chennai city is detected in the draft', r.body.draft?.city === 'Bengaluru' && /Koramangala/.test(r.body.draft.locationText), JSON.stringify(r.body.draft));
const blr = (await file('Koramangala', { city: 'Bengaluru' })).body;
check('complaint stored with its real city', blr.city === 'Bengaluru');

// ----- resolution verification loop
const a = (await file('Verify Street')).body;
r = await post(`/api/complaints/${a.id}/verify`, { fixed: true });
check('verify before resolution -> 409', r.status === 409);
r = await post(`/api/officer/complaints/${a.id}/ack`, {}, PIN);
check('officer acknowledge logs an ACK event', r.status === 200 && r.body.events.some((e) => e.kind === 'ACK'), JSON.stringify(r.body.events));
check('acknowledge does NOT change the deadline', r.body.level_deadline === a.level_deadline);
r = await post(`/api/officer/complaints/${a.id}/resolve`, { note: 'Filled with asphalt' }, PIN);
check('officer resolve stores note, status RESOLVED, verified pending', r.body.status === 'RESOLVED' && r.body.resolution_note === 'Filled with asphalt' && r.body.verified === null, JSON.stringify(r.body));
r = await post(`/api/complaints/${a.id}/verify`, { fixed: 'maybe' });
check('verify rejects non-boolean', r.status === 400);
r = await post(`/api/complaints/${a.id}/verify`, { fixed: false });
check('resident says NOT fixed -> reopened, reopen_count 1, resolved_at cleared', r.body.status !== 'RESOLVED' && r.body.reopen_count === 1 && r.body.resolved_at === null, JSON.stringify(r.body));
check('reopen logged in timeline and deadline reset into the future', r.body.events.some((e) => e.kind === 'REOPENED') && r.body.msToDeadline > 0);
check('reopen does not pollute the escalation ladder history', r.body.escalations.every((e) => e.kind === 'ESCALATION' && e.from_level !== e.to_level));
await post(`/api/officer/complaints/${a.id}/resolve`, { note: 'Re-done properly' }, PIN);
r = await post(`/api/complaints/${a.id}/verify`, { fixed: true });
check('resident confirms fixed -> verified = 1', r.body.status === 'RESOLVED' && r.body.verified === 1);
r = await post(`/api/officer/complaints/${a.id}/resolve`, {}, PIN);
check('resolving an already resolved complaint -> 409', r.status === 409);

// ----- duplicates + support
r = await post('/api/interpret', { text: 'pothole on Anna Nagar 5th Street', lang: 'en', knownIds: [] });
const dups = r.body.draft?.duplicates || [];
check('draft lists existing open duplicates nearby', dups.length >= 1 && dups.some((d) => /Anna Nagar/.test(d.location_text)), JSON.stringify(r.body.draft));
r = await post('/api/interpret', { text: 'garbage in Tambaram', lang: 'en', knownIds: [] });
check('no false duplicate across categories', !(r.body.draft?.duplicates || []).some((d) => d.id === 'CL-1001'));
const target = dups[0].id;
const before = (await call(`/api/complaints/${target}`)).body;
r = await post(`/api/complaints/${target}/support`, { clientId: 'phone-A' });
check('support adds one voice, no new ID', r.body.support_count === (before.support_count || 0) + 1 && r.body.id === target);
r = await post(`/api/complaints/${target}/support`, { clientId: 'phone-A' });
check('same client cannot support twice', r.body.support_count === (before.support_count || 0) + 1 && r.body.alreadySupported === true);
r = await post(`/api/complaints/${target}/support`, { clientId: 'phone-B' });
check('a different client adds another', r.body.support_count === (before.support_count || 0) + 2);
check('support raises the priority score', r.body.priority > before.priority, `${before.priority} -> ${r.body.priority}`);
r = await post(`/api/complaints/${target}/support`, {});
check('support without clientId -> 400', r.status === 400);

// ----- analytics
r = await call('/api/analytics');
const an = r.body;
check('analytics: totals include sample vs real split', an.totals.sample >= 10 && an.totals.real >= 4 && an.totals.all === an.totals.sample + an.totals.real, JSON.stringify(an.totals));
check('analytics: Anna Nagar is a hotspot', an.hotspots.some((h) => h.area === 'Anna Nagar' && h.total >= 2), JSON.stringify(an.hotspots));
check('analytics: time-to-file uses real complaints only, with sample size', an.timeToFile.voice.n === 1 && an.timeToFile.voice.avgSeconds === 8 && an.timeToFile.typed.n === 1 && an.timeToFile.typed.avgSeconds === 20, JSON.stringify(an.timeToFile));
check('analytics: verified + reopened counted', an.totals.verifiedFixed >= 1 && an.totals.reopened >= 1);

// ----- hands-free interpret
r = await post('/api/interpret', { text: 'change location to Adyar', lang: 'en', knownIds: [], context: { state: 'confirm' } });
check('context confirm: "change location to Adyar" -> set_location', r.body.intent === 'command' && r.body.command.type === 'set_location' && r.body.command.value === 'Adyar', JSON.stringify(r.body));
r = await post('/api/interpret', { text: 'yes', lang: 'en', knownIds: [], context: { state: 'confirm' } });
check('context confirm: "yes" -> confirm', r.body.command?.type === 'confirm');
r = await post('/api/interpret', { text: 'banana', lang: 'en', knownIds: [], context: { state: 'confirm' } });
check('context confirm: gibberish -> unclear (never a crash)', r.body.command?.type === 'unclear');
r = await post('/api/interpret', { text: 'Velachery', lang: 'en', knownIds: [], context: { state: 'need_location' } });
check('context need_location: bare place -> set_location', r.body.command?.type === 'set_location' && r.body.command.value === 'Velachery');
r = await post('/api/interpret', { text: 'list my complaints', lang: 'en', knownIds: ['CL-1001', 'CL-1002'], context: { state: 'idle' } });
check('context idle: "list my complaints" returns them', r.body.command?.type === 'list' && r.body.complaints.length === 2, JSON.stringify(r.body).slice(0, 200));
r = await post('/api/interpret', { text: 'yes', lang: 'en', knownIds: [] });
check('WITHOUT context behaviour is unchanged ("yes" is just unknown)', r.body.intent === 'unknown');
r = await post('/api/interpret', { text: 'pothole and garbage on Anna Nagar 3rd Street', lang: 'en', knownIds: [] });
check('two problems: files the first, flags the other', r.body.draft?.category === 'POTHOLE' && r.body.draft.also.includes('GARBAGE'));
r = await post('/api/interpret', { text: 'there is a pothole', lang: 'en', knownIds: [] });
check('missing location is flagged (needsLocation) instead of failing', r.body.draft?.needsLocation === true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
