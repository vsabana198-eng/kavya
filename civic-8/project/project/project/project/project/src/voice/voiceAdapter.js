// Single voice module: speech recognition + synthesis, language-mapped.
// All components go through this; no component touches the Web Speech API directly.

const LANG_MAP = { en: 'en-IN', ta: 'ta-IN' };

function getRecognitionCtor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export function isSupported() {
  return !!getRecognitionCtor() && typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function recognitionSupported() {
  return !!getRecognitionCtor();
}

// listen({ lang, onInterim, onFinal, onError }) -> starts recognition.
// Returns a stop() function.
export function listen({ lang, onInterim, onFinal, onError }) {
  const Ctor = getRecognitionCtor();
  if (!Ctor) {
    if (onError) onError('unsupported');
    return () => {};
  }
  const rec = new Ctor();
  rec.lang = LANG_MAP[lang] || 'en-IN';
  rec.continuous = false;
  rec.interimResults = true;
  rec.maxAlternatives = 5;

  let finalText = '';
  let alternatives = []; // other guesses for the final phrase, best first
  let stopped = false;

  rec.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const r = event.results[i];
      if (r.isFinal) {
        finalText += r[0].transcript;
        alternatives = Array.from(r).map((a) => a.transcript.trim()).filter(Boolean);
      }
      else interim += r[0].transcript;
    }
    if (onInterim) onInterim(finalText + ' ' + interim);
  };
  rec.onerror = (event) => {
    if (stopped) return;
    if (onError) onError(event.error); // 'not-allowed', 'no-speech', 'network', ...
  };
  rec.onend = () => {
    if (stopped) return;
    const trimmed = finalText.trim();
    if (trimmed && onFinal) onFinal(trimmed, alternatives);
    else if (onError) onError('no-speech');
  };

  try {
    rec.start();
  } catch {
    if (onError) onError('start-failed');
  }

  return () => {
    stopped = true;
    try { rec.stop(); } catch { /* already stopped */ }
  };
}

// Voices load asynchronously in Chrome/Edge, so look them up lazily.
function voicesFor(lang) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const code = (LANG_MAP[lang] || 'en-IN').toLowerCase();
  const prefix = code.split('-')[0];
  const all = window.speechSynthesis.getVoices();
  const exact = all.filter((v) => v.lang.toLowerCase().replace('_', '-') === code);
  return exact.length ? exact : all.filter((v) => v.lang.toLowerCase().startsWith(prefix));
}

// True if this browser/OS can speak the language aloud (Tamil often needs an installed voice).
export function hasVoice(lang) {
  return voicesFor(lang).length > 0;
}

// Calls cb when the voice list is ready/changes (needed before hasVoice('ta') is reliable).
export function onVoicesChanged(cb) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return () => {};
  window.speechSynthesis.addEventListener('voiceschanged', cb);
  return () => window.speechSynthesis.removeEventListener('voiceschanged', cb);
}

// speak(text, lang) — returns true if speech was started. It never reads Tamil text with an
// English voice (that would be gibberish); with no Tamil voice it returns false and the UI shows text.
export function speak(text, lang) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) return false;
  try {
    const voices = voicesFor(lang);
    if (lang !== 'en' && voices.length === 0) return false;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = LANG_MAP[lang] || 'en-IN';
    if (voices[0]) utter.voice = voices[0];
    utter.rate = lang === 'ta' ? 0.95 : 1;
    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    return false; // speech synthesis failure is non-fatal
  }
}

// speakAsync: resolves when speech has finished (or after a safety timeout), so a hands-free
// loop never listens while the app is still talking (it would hear itself).
export function speakAsync(text, lang) {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) return resolve(false);
    try {
      const voices = voicesFor(lang);
      if (lang !== 'en' && voices.length === 0) return resolve(false);
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = LANG_MAP[lang] || 'en-IN';
      if (voices[0]) u.voice = voices[0];
      let done = false;
      const finish = (ok) => { if (!done) { done = true; clearTimeout(timer); resolve(ok); } };
      const timer = setTimeout(() => finish(false), Math.max(4000, text.length * 110));
      u.onend = () => finish(true);
      u.onerror = () => finish(false);
      window.speechSynthesis.speak(u);
    } catch { resolve(false); }
  });
}

export function stop() {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
  }
}

const voiceAdapter = { speakAsync, isSupported, recognitionSupported, listen, speak, stop, hasVoice, onVoicesChanged, LANG_MAP };
export default voiceAdapter;
