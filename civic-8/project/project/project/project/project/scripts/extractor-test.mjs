// Extractor unit tests: npm run test:nlp
import { extract, extractBest } from '../server/nlp/extract.js';
const cases = [
  ['Part hole in Anna Nagar', 'POTHOLE', 'Anna Nagar'],
  ['Pothole in Anna Nagar', 'POTHOLE', 'Anna Nagar'],
  ['There is a large pothole on Anna Nagar 5th Street in Chennai', 'POTHOLE', 'Anna Nagar 5th Street'],
  ['pot hole near Adyar bus stop', 'POTHOLE', 'Adyar Bus Stop'],
  ['port hole on Velachery main road', 'POTHOLE', 'Velachery Main Road'],
  ['potthole in Guindy', 'POTHOLE', 'Guindy'],
  ['the road is dug up near Guindy', 'POTHOLE', 'Guindy'],
  ['garbage near Adyar bus stop', 'GARBAGE', 'Adyar Bus Stop'],
  ['garbage not collected in T Nagar', 'GARBAGE', 'T Nagar'],
  ['trash pile at Mylapore', 'GARBAGE', 'Mylapore'],
  ['rubbish dump in tambaram', 'GARBAGE', 'Tambaram'],
  ['street light not working on Velachery main road', 'STREETLIGHT', 'Velachery Main Road'],
  ['streetlight not working in T Nagar', 'STREETLIGHT', 'T Nagar'],
  ['tea nagar streetlight broken', 'STREETLIGHT', 'T Nagar'],
  ['street lamp is off near Porur junction', 'STREETLIGHT', 'Porur Junction'],
  ['lights off in Besant Nagar', 'STREETLIGHT', 'Besant Nagar'],
  ['pothole in adayar', 'POTHOLE', 'Adyar'],
  ['please report a pothole at Kodambakkam', 'POTHOLE', 'Kodambakkam'],
  ['asdf qwerty', null, null],
  ['hello how are you', null, null],
];
const taCases = [
  ['அண்ணா நகர் 5வது தெருவில் பெரிய குழி இருக்கிறது', 'POTHOLE', 'அண்ணா நகர் 5வது தெரு'],
  ['அடையாறு பேருந்து நிறுத்தத்தில் குப்பை அள்ளவில்லை', 'GARBAGE', 'அடையாறு பேருந்து நிறுத்தம்'],
  ['டி நகரில் தெரு விளக்கு இயங்கவில்லை', 'STREETLIGHT', 'டி நகர்'],
  ['வேளச்சேரியில் சாலையில் பள்ளம்', 'POTHOLE', 'வேளச்சேரி சாலை'],
  ['காந்தி தெருவில் குழி', 'POTHOLE', 'காந்தி தெரு'],
  ['Anna Nagar la pothole irukku', 'POTHOLE', 'Anna Nagar'],
  ['kuppai in Adyar', 'GARBAGE', 'Adyar'],
  ['வணக்கம் எப்படி இருக்கிறீர்கள்', null, null],
];
let fail = 0;
for (const [text, cat, loc] of taCases) {
  const r = extract(text, 'ta', []);
  const ok = r.category === cat && r.locationText === loc;
  if (!ok) fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  [ta] ${text.padEnd(50)} -> ${r.category} | ${r.locationText}`);
}
const taStatus = extract('என் புகாரின் நிலை என்ன?', 'ta', ['CL-1003']);
console.log(`${taStatus.intent === 'status' ? 'PASS' : 'FAIL'}  [ta] status question understood`);
if (taStatus.intent !== 'status') fail++;
const taId = extract('சி எல் ஒன்று பூஜ்யம் பூஜ்யம் மூன்று நிலை என்ன', 'ta', []);
console.log(`${taId.spokenId === 'CL-1003' ? 'PASS' : 'FAIL'}  [ta] spoken Tamil ID -> CL-1003`);
if (taId.spokenId !== 'CL-1003') fail++;
for (const [text, cat, loc] of cases) {
  const r = extract(text, 'en', []);
  const ok = r.category === cat && r.locationText === loc;
  if (!ok) fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${text.padEnd(62)} -> ${r.category} | ${r.locationText}`);
}
const best = extractBest(['Part hole in Anna Nagar', 'Pothole in Anna Nagar'], 'en', []);
console.log(`${best.result.category === 'POTHOLE' ? 'PASS' : 'FAIL'}  extractBest picks a POTHOLE candidate`);
if (best.result.category !== 'POTHOLE') fail++;
const st = extract('what is the status of my complaint', 'en', []);
console.log(`${st.intent === 'status' ? 'PASS' : 'FAIL'}  status question is never filed as a complaint`);
if (st.intent !== 'status') fail++;
console.log(fail ? `\n${fail} FAILED` : `\nAll ${cases.length + taCases.length + 4} passed`);
process.exit(fail ? 1 : 0);
