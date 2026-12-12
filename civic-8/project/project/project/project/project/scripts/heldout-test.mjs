// HELD-OUT set: written after the extractor was tuned, never used to tune it.
// Fails here are real. Reported separately from the tuning set in docs/accuracy.json.
import fs from 'node:fs';
import { extract } from '../server/nlp/extract.js';
const SET = [
  ['Hi there, I would like to report a pothole outside Kotturpuram bus depot', 'POTHOLE', 'kotturpuram'],
  ['the road near Medavakkam signal has become full of craters', 'POTHOLE', 'medavakkam'],
  ['Garbage has not been cleared on Perungudi Main Road since Monday', 'GARBAGE', 'perungudi', { sev: 'HIGH' }],
  ['street lamps are dead along OMR near Sholinganallur', 'STREETLIGHT', 'omr|sholinganallur'],  // two valid places; either accepted
  ['please send someone to clear the rubbish at Nungambakkam High Road', 'GARBAGE', 'nungambakkam'],
  ['a tiny pothole in Mandaveli', 'POTHOLE', 'mandaveli', { sev: 'LOW' }],
  ['The light pole in front of Ayanavaram school is not on', 'STREETLIGHT', 'ayanavaram', { sev: 'HIGH' }],
  ['trash everywhere in Pallavaram', 'GARBAGE', 'pallavaram'],
  ['big hole in road at Washermanpet', 'POTHOLE', 'washermanpet', { sev: 'HIGH' }],
  ['streetlight flickering near Choolaimedu', 'STREETLIGHT', 'choolaimedu'],
  ['pothole near Hebbal flyover Bengaluru', 'POTHOLE', 'hebbal', { city: 'Bengaluru' }],
  ['garbage at Gachibowli Hyderabad', 'GARBAGE', 'gachibowli', { city: 'Hyderabad' }],
  ['pothole and streetlight problem at Valasaravakkam', 'POTHOLE', 'valasaravakkam', { also: 'STREETLIGHT' }],
  ['Chromepet la kuppai thotti overflow aagudhu', 'GARBAGE', 'chromepet'],
  ['Nanganallur la kuzhi periya irukku', 'POTHOLE', 'nanganallur'],
  ['Ambattur la street light work aagala', 'STREETLIGHT', 'ambattur'],
  ['Avadi mein bahut bada gaddha hai', 'POTHOLE', 'avadi'],
  ['pothole', 'POTHOLE', null],
  ['the streetlight is broken', 'STREETLIGHT', null],
  ['can you tell me a joke', null, null, { intent: 'unknown' }],
  ['book me a taxi to the airport', null, null, { intent: 'unknown' }],
  ['what is the status of CL 1003', null, null, { intent: 'status' }],
  ['my cousin lives in Anna Nagar', null, null, { intent: 'unknown' }],
  ['please check the status of my last complaint', null, null, { intent: 'status' }],
  ['pot hole at ECR', 'POTHOLE', 'ecr'],
  ['garbage near Thousand Lights metro', 'GARBAGE', 'thousand lights'],
  ['there is a deep pothole on Mount Road near Thousand Lights', 'POTHOLE', 'mount road', { sev: 'HIGH' }],
  ['Pallikaranai marsh road streetlights not working', 'STREETLIGHT', 'pallikaranai'],
  ['no garbage collection in Kilpauk for three days', 'GARBAGE', 'kilpauk'],
  ['road caved in at Sembiam', 'POTHOLE', 'sembiam'],
];
let ok = 0, catOk = 0, locOk = 0, fileN = 0; const fails = [];
for (const [text, cat, loc, x = {}] of SET) {
  const r = extract(text, 'en', []); const want = x.intent || 'file'; const why = [];
  let good = r.intent === want; if (!good) why.push(`intent ${r.intent}`);
  if (want === 'file') {
    fileN++;
    const c = r.category === cat; if (c) catOk++; else why.push(`cat ${r.category}!=${cat}`);
    const junk = /\b(mein|hai|la|irukku|kachra|kuppai|pothole|garbage|streetlight|and|is)\b/i.test(r.locationText || '');
    const l = loc === null ? !r.locationText : loc.split('|').some((x) => (r.locationText || '').toLowerCase().includes(x)) && !junk; if (l) locOk++; else why.push(`loc "${r.locationText}"!=${loc}`);
    good = good && c && l;
    if (x.sev && r.severity !== x.sev) { good = false; why.push(`sev ${r.severity}`); }
    if (x.city && r.city !== x.city) { good = false; why.push(`city ${r.city}`); }
    if (x.also && !(r.also || []).includes(x.also)) { good = false; why.push('also missing'); }
  }
  if (good) ok++; else fails.push(`${text}  ->  ${why.join('; ')}`);
}
const pct = (a, b) => Math.round((a / b) * 1000) / 10;
fails.forEach((f) => console.log('FAIL  ' + f));
const res = { phrases: SET.length, categoryAccuracyPct: pct(catOk, fileN), locationAccuracyPct: pct(locOk, fileN), fullyCorrectPct: pct(ok, SET.length), failures: fails };
try { const a = JSON.parse(fs.readFileSync('docs/accuracy.json', 'utf8')); a.heldOut = res; fs.writeFileSync('docs/accuracy.json', JSON.stringify(a, null, 2)); } catch { /* tuning file missing */ }
process.exitCode = res.fullyCorrectPct >= 80 ? 0 : 1;
console.log(`\nHELD-OUT ${SET.length} phrases | category ${res.categoryAccuracyPct}% | location ${res.locationAccuracyPct}% | fully correct ${res.fullyCorrectPct}% (${ok}/${SET.length})`);
