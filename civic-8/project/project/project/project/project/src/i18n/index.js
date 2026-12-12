// i18n helper: t(key, params) with nested keys and {placeholder} interpolation.
import en from './en.json';
import ta from './ta.json';

const DICTS = { en, ta };

export function translate(lang, key, params = {}) {
  const dict = DICTS[lang] || DICTS.en;
  const fallback = DICTS.en;
  let v = key.split('.').reduce((o, k) => (o ? o[k] : null), dict);
  if (v === null || v === undefined) v = key.split('.').reduce((o, k) => (o ? o[k] : null), fallback);
  if (v === null || v === undefined) return key;
  return String(v).replace(/\{(\w+)\}/g, (_, p) => (params[p] !== undefined ? String(params[p]) : `{${p}}`));
}

// Build a t() bound to a language.
export function makeT(lang) {
  return (key, params) => translate(lang, key, params);
}

export function friendlyDate(iso, lang = 'en') {
  const locale = lang === 'ta' ? 'ta-IN' : 'en-IN';
  return new Date(iso).toLocaleString(locale, {
    weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true,
  });
}

// "C L 1 0 0 1" for spoken replies.
export function spellId(id, lang = 'en') {
  const digits = id.replace(/^CL-?/i, '').split('').join(' ');
  return `${lang === 'ta' ? 'சி எல்' : 'C L'} ${digits}`;
}

// Countdown like "2d 4h" or "3h 12m" or "45m".
export function countdown(ms) {
  if (ms <= 0) return null;
  const mins = Math.floor(ms / 60000);
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}
