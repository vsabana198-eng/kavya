// End-to-end API smoke test: npm run smoke   (BASE_URL defaults to http://localhost:3000)
const BASE = process.env.BASE_URL || 'http://localhost:3000';
let pass = 0, fail = 0;
const J = { 'Content-Type': 'application/json' };
const call = async (path, opts = {}) => {
  const res = await fetch(BASE + path, { headers: J, ...opts });
  const text = await res.text();
  let body = null; try { body = JSON.parse(text); } catch { /* html */ }
  return { status: res.status, body };
};
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + extra}`); };
const post = (path, data) => call(path, { method: 'POST', body: JSON.stringify(data) });

let r = await call('/api/health');
check('health returns JSON {ok:true}', r.body?.ok === true, JSON.stringify(r));

r = await post('/api/interpret', { text: 'Part hole in Anna Nagar', lang: 'en', knownIds: [] });
check('"Part hole in Anna Nagar" -> POTHOLE + Anna Nagar', r.body?.draft?.category === 'POTHOLE' && /Anna Nagar/.test(r.body?.draft?.locationText || ''), JSON.stringify(r.body));

r = await post('/api/interpret', { text: 'Part hole in Anna Nagar', lang: 'en', knownIds: [], alternatives: ['Part hole in Anna Nagar', 'Pothole in Anna Nagar'] });
check('speech alternatives accepted', r.body?.draft?.category === 'POTHOLE', JSON.stringify(r.body));

r = await post('/api/interpret', { text: 'There is a large pothole on Anna Nagar 5th Street in Chennai', lang: 'en', knownIds: [] });
check('demo sentence -> HIGH, "Anna Nagar 5th Street" (no city suffix)', r.body?.draft?.severity === 'HIGH' && r.body?.draft?.locationText === 'Anna Nagar 5th Street', JSON.stringify(r.body?.draft));

const payload = { category: 'POTHOLE', location_text: 'Anna Nagar 5th Street', city: 'Chennai', severity: 'HIGH', original_text: 'pothole anna nagar', lang: 'en' };
r = await post('/api/complaints', payload);
const first = r.body;
check('register -> 201 with CL-#### id', r.status === 201 && /^CL-\d+$/.test(first?.id || ''), JSON.stringify(r));
check('register response is complete (escalations, levels, msToDeadline)', Array.isArray(first?.escalations) && Array.isArray(first?.levels) && typeof first?.msToDeadline === 'number', JSON.stringify(first));

r = await post('/api/complaints', { ...payload, category: 'GARBAGE', severity: 'LOW' });
check('second id increments by exactly 1', Number(r.body?.id?.slice(3)) === Number(first.id.slice(3)) + 1, `${first.id} -> ${r.body?.id}`);

r = await post('/api/complaints', { ...payload, category: 'BOGUS' });
check('invalid category -> 400 JSON', r.status === 400 && r.body?.error === 'BAD_CATEGORY', JSON.stringify(r));

r = await post('/api/interpret', { text: 'What is the status of my complaint?', lang: 'en', knownIds: [first.id, 'CL-0001', 'CL-0002'] });
check('"status of my complaint" uses NEWEST known id', r.body?.complaint?.id === first.id, JSON.stringify(r.body));

r = await post('/api/interpret', { text: 'status of C L one zero zero one', lang: 'en', knownIds: [] });
check('spoken id "C L one zero zero one" understood', r.body?.complaint?.id === 'CL-1001' || r.body?.notFound === true, JSON.stringify(r.body));

r = await call('/api/complaints/CL-999999');
check('unknown id -> JSON 404', r.status === 404 && r.body?.error === 'NOT_FOUND', JSON.stringify(r));

r = await call('/api/does-not-exist');
check('unknown /api path -> JSON 404', r.status === 404 && r.body?.error === 'NOT_FOUND', JSON.stringify(r));

r = await post('/api/demo/advance', { days: 1.1 });
r = await call(`/api/complaints/${first.id}`);
check('+1.1 days escalates HIGH complaint to level 2', r.body?.current_level === 2 && r.body?.escalations?.length === 1, JSON.stringify(r.body));

r = await post('/api/demo/advance', { days: 7 });
r = await call(`/api/complaints/${first.id}`);
check('+7 days reaches level 4 step by step', r.body?.current_level === 4 && r.body?.escalations?.length === 3, JSON.stringify(r.body));

r = await post(`/api/complaints/${first.id}/resolve`, {});
check('resolve -> RESOLVED', r.body?.status === 'RESOLVED', JSON.stringify(r.body));

r = await post('/api/interpret', { text: 'அண்ணா நகர் 5வது தெருவில் பெரிய குழி இருக்கிறது', lang: 'ta', knownIds: [] });
check('[ta] Tamil complaint -> POTHOLE + Tamil location', r.body?.draft?.category === 'POTHOLE' && /அண்ணா நகர்/.test(r.body?.draft?.locationText || ''), JSON.stringify(r.body));

r = await post('/api/complaints', { category: 'POTHOLE', location_text: 'அண்ணா நகர் 5வது தெரு', city: 'Chennai', severity: 'HIGH', original_text: 'அண்ணா நகர் 5வது தெருவில் பெரிய குழி இருக்கிறது', lang: 'ta' });
check('[ta] Tamil complaint stored with English summary for officers', r.status === 201 && r.body?.summary_en === 'Pothole reported at Anna Nagar 5th Street' && r.body?.lang === 'ta', JSON.stringify(r.body));
const taId = r.body?.id;

r = await post('/api/interpret', { text: 'என் புகாரின் நிலை என்ன?', lang: 'ta', knownIds: [taId] });
check('[ta] status reply is spoken in Tamil', r.body?.complaint?.id === taId && /புகார்/.test(r.body?.spokenReply || '') && /சி எல்/.test(r.body?.spokenReply || ''), JSON.stringify(r.body));

r = await post('/api/interpret', { text: 'வணக்கம்', lang: 'ta', knownIds: [] });
check('[ta] unknown phrase gets a Tamil help message', r.body?.intent === 'unknown' && /புகா/.test(r.body?.spokenReply || ''), JSON.stringify(r.body));

await post('/api/demo/reset', {});
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
