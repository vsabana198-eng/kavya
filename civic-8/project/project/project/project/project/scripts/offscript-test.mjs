// 60-phrase off-script set: different wording, Tanglish, non-Chennai places, missing location,
// two problems in one sentence, fillers, speech mis-hearings. Typed-transcript accuracy only
// (this does NOT measure the speech recogniser). Writes docs/accuracy.json.
import fs from 'node:fs';
import { extract } from '../server/nlp/extract.js';

// [phrase, category|null, location(substring, lowercase)|null, extra]
const SET = [
  // plain wording variants
  ['pothole in Anna Nagar', 'POTHOLE', 'anna nagar'],
  ["there's a huge crater on Mount Road", 'POTHOLE', 'mount road', { sev: 'HIGH' }],
  ['garbage is piling up near Velachery bus stop', 'GARBAGE', 'velachery'],
  ['the street light outside my house in Adyar is not working', 'STREETLIGHT', 'adyar'],
  ['road is completely damaged near Guindy', 'POTHOLE', 'guindy'],
  ['no one has collected the trash in Mylapore for a week', 'GARBAGE', 'mylapore'],
  ['uh hello I want to report a pothole at T Nagar', 'POTHOLE', 't nagar'],
  ['lamp post not glowing on Porur main road', 'STREETLIGHT', 'porur'],
  ['the dustbin is overflowing in Perambur', 'GARBAGE', 'perambur'],
  ['there is a big hole in the road near Egmore station', 'POTHOLE', 'egmore'],
  ['rubbish dumped on Kilpauk Garden Road', 'GARBAGE', 'kilpauk'],
  ['bulb not working on the pole at Saidapet', 'STREETLIGHT', 'saidapet'],
  ['small pothole in Adyar', 'POTHOLE', 'adyar', { sev: 'LOW' }],
  ['deep pothole near the school in Guindy', 'POTHOLE', 'guindy', { sev: 'HIGH' }],
  ['trash not picked up at Tambaram', 'GARBAGE', 'tambaram'],
  ['streetlights are off in Besant Nagar', 'STREETLIGHT', 'besant nagar'],
  ['pothole at Velachery near the hospital', 'POTHOLE', 'velachery', { sev: 'HIGH' }],
  ['please fix the broken road in Kodambakkam', 'POTHOLE', 'kodambakkam'],
  // speech mis-hearings / casing
  ['PART HOLE IN SAIDAPET', 'POTHOLE', 'saidapet'],
  ['port hole near Egmore', 'POTHOLE', 'egmore'],
  ['street late not working in Porur', 'STREETLIGHT', 'porur'],
  ['tea nagar garbage not collected', 'GARBAGE', 't nagar'],
  ['pothole in adayar', 'POTHOLE', 'adyar'],
  ['um uh there is a pothole at Kilpauk', 'POTHOLE', 'kilpauk'],
  // missing location: must still file, with location null (the app then asks)
  ['pothole', 'POTHOLE', null],
  ['garbage overflowing', 'GARBAGE', null],
  ['street light not working', 'STREETLIGHT', null],
  ['there is a huge pothole', 'POTHOLE', null],
  // places outside Chennai
  ['pothole near Koramangala Bengaluru', 'POTHOLE', 'koramangala', { city: 'Bengaluru' }],
  ['garbage dump in Indiranagar, Bangalore', 'GARBAGE', 'indiranagar', { city: 'Bengaluru' }],
  ['streetlight broken in RS Puram Coimbatore', 'STREETLIGHT', 'rs puram', { city: 'Coimbatore' }],
  ['pothole on Anna Salai in Madurai', 'POTHOLE', 'anna salai', { city: 'Madurai' }],
  ['garbage near Banjara Hills Hyderabad', 'GARBAGE', 'banjara hills', { city: 'Hyderabad' }],
  // two problems in one sentence: first-mentioned is filed, other is flagged
  ['pothole and garbage on Anna Nagar 3rd Street', 'POTHOLE', 'anna nagar', { also: 'GARBAGE' }],
  ['garbage and a broken streetlight in Tambaram', 'GARBAGE', 'tambaram', { also: 'STREETLIGHT' }],
  ['the streetlight is out and there is a pothole near Adyar signal', 'STREETLIGHT', 'adyar', { also: 'POTHOLE' }],
  // Tanglish / code-switching
  ['Anna Nagar la pothole irukku', 'POTHOLE', 'anna nagar'],
  ['Velachery la kuppai alli kidakku', 'GARBAGE', 'velachery'],
  ['T Nagar la street light eriyala', 'STREETLIGHT', 't nagar'],
  ['Adyar la road romba mosama irukku', 'POTHOLE', 'adyar'],
  ['Mylapore la kuzhi irukku', 'POTHOLE', 'mylapore'],
  ['Porur la vilakku eriyala', 'STREETLIGHT', 'porur'],
  ['Tambaram la kuppai vandi varala', 'GARBAGE', 'tambaram'],
  ['Guindy la rod la gaddha irukku', 'POTHOLE', 'guindy'],
  // Hindi-English
  ['Adyar mein pothole hai', 'POTHOLE', 'adyar'],
  ['Velachery mein kachra pada hai', 'GARBAGE', 'velachery'],
  ['T Nagar mein street light kharab hai', 'STREETLIGHT', 't nagar'],
  // abbreviations / address forms
  ['pothole on 5th St Anna Nagar', 'POTHOLE', 'anna nagar'],
  ['garbage on LB Rd Adyar', 'GARBAGE', 'adyar'],
  ['streetlight not working opposite Guindy railway station', 'STREETLIGHT', 'guindy'],
  // must NOT file (graceful unknown)
  ['hello how are you', null, null, { intent: 'unknown' }],
  ['what is the weather today', null, null, { intent: 'unknown' }],
  ['my phone is not working', null, null, { intent: 'unknown' }],
  ['asdf qwerty', null, null, { intent: 'unknown' }],
  ['there is water stagnation near my house', null, null, { intent: 'unknown' }],
  // status is never filed
  ['what is the status of my complaint', null, null, { intent: 'status' }],
  ['status of CL 1001', null, null, { intent: 'status' }],
  ['has it been fixed', null, null, { intent: 'status' }],
  ['track my complaint', null, null, { intent: 'status' }],
  ['where is my complaint', null, null, { intent: 'status' }],
  ['is it resolved', null, null, { intent: 'status' }],
];

let catOk = 0, locOk = 0, allOk = 0, n = 0, fileN = 0; const fails = [];
for (const [text, cat, loc, x = {}] of SET) {
  n++;
  const r = extract(text, 'en', []);
  const wantIntent = x.intent || 'file';
  let ok = r.intent === wantIntent; const why = [];
  if (r.intent !== wantIntent) why.push(`intent ${r.intent}!=${wantIntent}`);
  if (wantIntent === 'file') {
    fileN++;
    const cOk = r.category === cat; if (cOk) catOk++; else why.push(`cat ${r.category}!=${cat}`);
    const l = (r.locationText || '').toLowerCase();
    const junk = /\b(mein|hai|la|irukku|kachra|kuppai|pothole|garbage|streetlight|street light|and|is)\b/i.test(r.locationText || '');
    const lOk = loc === null ? !r.locationText : l.includes(loc) && !junk; if (lOk) locOk++; else why.push(`loc "${r.locationText}"!=${loc}`);
    ok = ok && cOk && lOk;
    if (x.sev && r.severity !== x.sev) { ok = false; why.push(`sev ${r.severity}!=${x.sev}`); }
    if (x.city && r.city !== x.city) { ok = false; why.push(`city ${r.city}!=${x.city}`); }
    if (x.also && !(r.also || []).includes(x.also)) { ok = false; why.push(`also ${JSON.stringify(r.also)}!=${x.also}`); }
  }
  if (ok) allOk++; else fails.push(`${text}  ->  ${why.join('; ')}`);
}
const pct = (a, b) => Math.round((a / b) * 1000) / 10;
const out = { phrases: n, filePhrases: fileN, categoryAccuracyPct: pct(catOk, fileN), locationAccuracyPct: pct(locOk, fileN), fullyCorrectPct: pct(allOk, n), failing: fails.length, date: new Date().toISOString().slice(0, 10), scope: 'typed transcripts, English pack + Tanglish/Hindi-English phrases; speech recognition accuracy NOT measured' };
fs.mkdirSync('docs', { recursive: true });
fs.writeFileSync('docs/accuracy.json', JSON.stringify({ ...out, failures: fails }, null, 2));
fails.forEach((f) => console.log('FAIL  ' + f));
console.log(`\n${n} phrases | category ${out.categoryAccuracyPct}% | location ${out.locationAccuracyPct}% | fully correct ${out.fullyCorrectPct}% (${allOk}/${n})`);
const MIN = Number(process.env.MIN_FULL_PCT || 0);
process.exit(out.fullyCorrectPct >= MIN ? 0 : 1);
