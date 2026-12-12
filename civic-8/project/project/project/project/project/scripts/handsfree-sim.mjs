// Integration test of the REAL hands-free loop (src/voice/handsFree.js) against a REAL server,
// with a scripted microphone/speaker. Proves the conversation logic; does NOT test browser
// speech recognition quality or a real voice (that needs a human with Chrome).
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const port = 3800 + Math.floor(Math.random() * 100);
const BASE = `http://localhost:${port}`;
const dbFile = path.join(os.tmpdir(), `hf-${Date.now()}.db`);
const srv = spawn('node', ['server/index.js'], { env: { ...process.env, PORT: String(port), DB_PATH: dbFile, NODE_ENV: 'production', LEGACY_PIN: '1' }, stdio: 'ignore' });
for (let i = 0; i < 40; i++) { try { if ((await fetch(BASE + '/api/health')).ok) break; } catch { /* wait */ } await new Promise((r) => setTimeout(r, 250)); }

const out = path.join(os.tmpdir(), `hf-bundle-${Date.now()}.mjs`);
await build({
  entryPoints: ['src/voice/handsFree.js'], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'silent',
  define: { 'import.meta.env': JSON.stringify({ VITE_API_BASE: BASE }) },
  plugins: [{ name: 'alias', setup(b) {
    b.onResolve({ filter: /^(?:@\/voice|\.)\/voiceAdapter$/ }, () => ({ path: path.resolve('scripts/stubs/voiceAdapter.stub.js') }));
    b.onResolve({ filter: /^@\// }, (a) => {
      const base = path.resolve('src', a.path.slice(2));
      for (const ext of ['', '.js', '/index.js']) if (fs.existsSync(base + ext) && fs.statSync(base + ext).isFile()) return { path: base + ext };
      return null;
    });
  } }],
});
const { startHandsFree } = await import(pathToFileURL(out).href);

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + String(x).slice(0, 400)}`); };
const get = async (p) => (await fetch(BASE + p)).json();
const post = async (p, d) => (await fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d || {}) })).json();

async function converse(script, ids = [], lang = 'en') {
  globalThis.__hf = { script: [...script], said: [] };
  const state = { drafts: [], registered: [], exit: null };
  await new Promise((resolve) => {
    startHandsFree({
      lang,
      getIds: () => ids, onPhase: () => {}, onInterim: () => {}, onLog: () => {},
      onDraft: (d) => state.drafts.push(d),
      register: async (d) => {
        const c = await post('/api/complaints', { category: d.category, location_text: d.locationText, city: d.city || 'Chennai', severity: d.severity, original_text: d.rawText || 'x', lang, input_mode: 'handsfree', time_to_file_ms: 4000 });
        state.registered.push(c); return c;
      },
      onExit: (r) => { state.exit = r; resolve(); },
    });
  });
  state.said = globalThis.__hf.said;
  return state;
}
const said = (s, re) => s.said.some((l) => re.test(l));

// A: happy path + duplicate warning
let s = await converse(['pothole on Anna Nagar 5th Street', 'confirm', 'stop']);
check('A: reads the draft back and warns about the nearby duplicate', said(s, /pothole at Anna Nagar 5th Street.*already reported/i), s.said.join(' | '));
check('A: "confirm" registers it as input_mode handsfree and speaks the ID', s.registered.length === 1 && s.registered[0].input_mode === 'handsfree' && said(s, /Registered\. Your complaint ID is C L 1 0 \d \d/), JSON.stringify(s.registered[0]));
check('A: "stop" leaves hands-free politely', s.exit === 'ended' && said(s, /leaving hands-free/i));

// B: missing location -> asks, then severity change, then confirm
s = await converse(['pothole', 'Guindy', 'make it urgent', 'confirm', 'stop']);
check('B: asks "Where is it?" when location is missing', said(s, /Where is it\?/));
const b = s.registered[0];
check('B: files with spoken location and changed severity', b && b.location_text === 'Guindy' && b.severity === 'HIGH', JSON.stringify(b));

// C: change category + location by voice, then cancel -> nothing filed
s = await converse(['garbage in Tambaram', 'change category to streetlight', 'change location to Adyar', 'cancel', 'stop']);
const last = s.drafts.filter(Boolean).pop();
check('C: category and location can be changed by voice', last && last.category === 'STREETLIGHT' && last.locationText === 'Adyar', JSON.stringify(last));
check('C: "cancel" files nothing', s.registered.length === 0 && said(s, /Cancelled/));

// D: non-Chennai city is kept
s = await converse(['pothole near Hebbal Bengaluru', 'yes', 'stop']);
check('D: files in the real city (Bengaluru), not Chennai', s.registered[0]?.city === 'Bengaluru' && /Hebbal/.test(s.registered[0]?.location_text), JSON.stringify(s.registered[0]));

// E: "add my voice" supports the existing complaint instead of filing a new one
const before = (await get('/api/complaints/CL-1001')).support_count || 0;
s = await converse(['pothole on Anna Nagar 5th Street', 'add my voice', 'stop']);
const after = (await get('/api/complaints/CL-1001')).support_count;
check('E: "add my voice" raises support on the duplicate and files nothing new', s.registered.length === 0 && after === before + 1, `${before}->${after}`);

// F: asked "was it fixed?" at start when something is resolved and unconfirmed
const f = await post('/api/complaints', { category: 'GARBAGE', location_text: 'Verify Lane', city: 'Chennai', severity: 'LOW', original_text: 'garbage', lang: 'en' });
await fetch(`${BASE}/api/officer/complaints/${f.id}/resolve`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-officer-pin': '2026' }, body: JSON.stringify({ note: 'cleared' }) });
s = await converse(['no it is still there', 'stop'], [f.id]);
const fv = await get(`/api/complaints/${f.id}`);
check('F: asks "Was it fixed?" and "no" reopens it by voice', said(s, /Was it fixed/) && fv.status !== 'RESOLVED' && fv.reopen_count === 1, JSON.stringify({ st: fv.status, rc: fv.reopen_count }));

// G: list by voice
s = await converse(['list my complaints', 'stop'], [f.id, 'CL-1001']);
check('G: "list my complaints" reads them out', said(s, /You have 2 complaints/), s.said.join(' | '));

// H: gibberish never crashes; silence x3 hands control back to taps
s = await converse(['banana banana', 'pothole in Mylapore', 'blah', 'stop']);
check('H: gibberish gets a helpful reprompt, loop survives', said(s, /Say confirm to file it|I can report/) && s.exit === 'ended');
s = await converse(['<silence>', '<silence>', '<silence>']);
check('H: three silences switch back to tap mode', s.exit === 'ended' && said(s, /tap mode/i), s.said.join(' | '));

// I: Tamil conversation (scripted Tamil text through the REAL loop + server).
// Text-level only: proves the Tamil command pack, prompts and i18n wiring end to end.
// It does NOT prove real Tamil speech recognition works — that needs a human + device.
s = await converse([
  'அண்ணா நகர் 5வது தெருவில் குழி',   // file: pothole in Anna Nagar 5th Street (Tamil)
  'உறுதி',                              // confirm
  'நிறுத்து',                            // stop/exit
], [], 'ta');
check('I: Tamil file+confirm registers it', s.registered.length === 1 && s.registered[0].category === 'POTHOLE', JSON.stringify(s.registered[0]));
check('I: Tamil prompts are spoken (welcome, confirm hint)', said(s, /கையில்லாமல் பேசும்/) && said(s, /உறுதி/), s.said.join(' | '));
check('I: Tamil exit word leaves hands-free', s.exit === 'ended' && said(s, /வெளியேறுகிறேன்/), s.said.join(' | '));

// J: Tanglish confirm + Tamil cancel mid-flow
s = await converse(['kuppai in Adyar', 'seri', 'stop'], [], 'ta');
check('J: Tanglish "seri" confirms', s.registered.length === 1 && s.registered[0].category === 'GARBAGE', JSON.stringify(s.registered[0]));
s = await converse(['வேளச்சேரியில் குப்பை', 'ரத்து', 'நிறுத்து'], [], 'ta');
check('J: Tamil "ரத்து" cancels the draft', s.registered.length === 0 && said(s, /ரத்து செய்யப்பட்டது/), s.said.join(' | '));

// K: low-confidence category -> clarifying question -> bare-category answer -> location ask
s = await converse(['there is a road problem', 'garbage', 'Guindy', 'confirm', 'stop']);
check('K: low-confidence report asks "pothole, garbage or streetlight?"', said(s, /Is it a pothole, garbage or a streetlight problem\?/), s.said.join(' | '));
check('K: bare-category answer "garbage" completes the draft and asks for the place', said(s, /Got it, a garbage problem\. Where is it\?/), s.said.join(' | '));
check('K: files GARBAGE at the spoken place after clarify', s.registered.length === 1 && s.registered[0].category === 'GARBAGE' && s.registered[0].location_text === 'Guindy', JSON.stringify(s.registered[0]));

// L: two problems in one sentence -> first filed, then a separate confirmation for the second
s = await converse(['pothole and garbage on Anna Nagar 5th Street', 'confirm', 'confirm', 'confirm', 'stop']);
check('L: reads back the first problem and mentions the second', said(s, /You also mentioned garbage problem/), s.said.join(' | '));
check('L: offers to file the second problem at the same location', said(s, /Shall I file the garbage problem too/), s.said.join(' | '));
check('L: "confirm" answers the offer and reads the second draft back', said(s, /garbage problem at Anna Nagar 5th Street/), s.said.join(' | '));
check('L: each complaint is confirmed and registered separately (2 filings)', s.registered.length === 2 && s.registered[0].category === 'POTHOLE' && s.registered[1].category === 'GARBAGE' && s.registered[1].location_text === s.registered[0].location_text, JSON.stringify(s.registered.map((c) => ({ c: c.category, l: c.location_text }))));

// M: multi-issue offer declined -> nothing extra filed
s = await converse(['pothole and garbage in Adyar', 'confirm', 'no', 'stop']);
check('M: declining the offer files only the first complaint', s.registered.length === 1 && s.registered[0].category === 'POTHOLE' && said(s, /Tell me another problem/), JSON.stringify(s.registered.map((c) => c.category)));

srv.kill(); try { fs.unlinkSync(dbFile); fs.unlinkSync(out); } catch { /* ignore */ }
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
