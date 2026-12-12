// Hands-free command parser tests (English + Tamil).
// Tamil coverage here is TEXT ONLY: typed/scripted phrases through the parser and API.
// Real Tamil speech (microphone quality, accent, ASR accuracy) is NOT tested and NOT claimed.
import { parseCommand } from '../server/nlp/commands.js';
let pass = 0, fail = 0;
const t = (state, phrase, want, lang = 'en') => {
  const got = parseCommand([phrase], { state }, lang);
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  [${lang}/${state}] "${phrase}" -> ${JSON.stringify(got)}${ok ? '' : '  expected ' + JSON.stringify(want)}`);
};
for (const p of ['yes', 'confirm', 'yeah go ahead', 'okay', 'file it', 'looks good']) t('confirm', p, { type: 'confirm' });
for (const p of ['cancel', 'no', 'never mind', 'start over']) t('confirm', p, { type: 'cancel' });
t('confirm', 'repeat that', { type: 'repeat' });
t('confirm', 'say that again', { type: 'repeat' });
t('confirm', 'change location to Adyar', { type: 'set_location', value: 'Adyar', city: 'Chennai' });
t('confirm', "it's on Velachery Main Road", { type: 'set_location', value: 'Velachery Main Road', city: 'Chennai' });
t('confirm', 'change category to garbage', { type: 'set_category', value: 'GARBAGE' });
t('confirm', 'make it a streetlight', { type: 'set_category', value: 'STREETLIGHT' });
t('confirm', 'severity low', { type: 'set_severity', value: 'LOW' });
t('confirm', 'make it urgent', { type: 'set_severity', value: 'HIGH' });
t('confirm', 'it is not serious', { type: 'set_severity', value: 'LOW' });
t('confirm', 'garbage', { type: 'set_category', value: 'GARBAGE' });
t('confirm', 'add my voice', { type: 'support' });
t('confirm', 'me too', { type: 'support' });
t('need_location', 'Anna Nagar 5th street', { type: 'set_location', value: 'Anna Nagar 5th Street', city: 'Chennai' });
t('need_location', "it's near Guindy bus stop", { type: 'set_location', value: 'Guindy Bus Stop', city: 'Chennai' });
t('need_location', 'cancel', { type: 'cancel' });
t('verify', 'yes it is fixed', { type: 'fixed', value: true });
t('verify', 'no still there', { type: 'fixed', value: false });
t('verify', 'not fixed', { type: 'fixed', value: false });
t('verify', 'yes', { type: 'fixed', value: true });
t('idle', 'list my complaints', { type: 'list' });
t('idle', 'status of the last one', { type: 'status_last' });
t('idle', 'pothole in Adyar', null);

// ---------- Tamil (Tamil script) ----------
t('confirm', 'சரி', { type: 'confirm' }, 'ta');
t('confirm', 'ஆமாம்', { type: 'confirm' }, 'ta');
t('confirm', 'உறுதி', { type: 'confirm' }, 'ta');
t('confirm', 'சரி பதிவு செய்', { type: 'confirm' }, 'ta');
t('confirm', 'ரத்து செய்', { type: 'cancel' }, 'ta');
t('confirm', 'வேண்டாம்', { type: 'cancel' }, 'ta');
t('confirm', 'இல்லை', { type: 'cancel' }, 'ta');
t('confirm', 'மீண்டும் சொல்', { type: 'repeat' }, 'ta');
t('confirm', 'மறுபடியும் சொல்லு', { type: 'repeat' }, 'ta');
t('need_location', 'அண்ணா நகர்', { type: 'set_location', value: 'அண்ணா நகர்', city: 'Chennai' }, 'ta');
t('need_location', 'அடையாறு', { type: 'set_location', value: 'அடையாறு', city: 'Chennai' }, 'ta');
t('need_location', 'ரத்து', { type: 'cancel' }, 'ta');
t('verify', 'சரியாகிவிட்டது', { type: 'fixed', value: true }, 'ta');
t('verify', 'சரியாகவில்லை', { type: 'fixed', value: false }, 'ta');
t('verify', 'இன்னும் அப்படியே இருக்கிறது', { type: 'fixed', value: false }, 'ta');
t('verify', 'ஆம்', { type: 'fixed', value: true }, 'ta');
t('idle', 'என் புகார்கள்', { type: 'list' }, 'ta');
t('idle', 'கடைசி புகார் நிலை', { type: 'status_last' }, 'ta');
t('idle', 'அண்ணா நகரில் குழி', null, 'ta');

// ---------- Tanglish ----------
t('confirm', 'seri', { type: 'confirm' }, 'ta');
t('confirm', 'aama confirm pannu', { type: 'confirm' }, 'ta');
t('confirm', 'vendam cancel', { type: 'cancel' }, 'ta');
t('confirm', 'rathu pannu', { type: 'cancel' }, 'ta');
t('confirm', 'meendum sol', { type: 'repeat' }, 'ta');
t('confirm', 'en kuralaiyum ser', { type: 'support' }, 'ta');
t('verify', 'sari aagala', { type: 'fixed', value: false }, 'ta');
t('verify', 'sari pannitanga', { type: 'fixed', value: true }, 'ta');
t('idle', 'en pugargal list', { type: 'list' }, 'ta');

// ---------- English fallback: Tamil pack present but English phrases still parse ----------
t('confirm', 'confirm', { type: 'confirm' }, 'ta');
t('confirm', 'cancel', { type: 'cancel' }, 'ta');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
