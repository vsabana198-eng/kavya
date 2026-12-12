// Language-agnostic extraction engine.
// Loads a per-language rule pack and turns free text into a structured draft:
// { intent, category, locationText, city, severity, confidence, spokenId? }

import enPack from './packs/en.js';
import taPack from './packs/ta.js';

const PACKS = { en: enPack, ta: taPack };

export function getPack(lang) {
  return PACKS[lang] || PACKS.en;
}

// ---------- spoken complaint-ID normalization ----------

// "CL 1001", "C L one zero zero one", "see el ten o one" -> "CL-1001"
export function normalizeSpokenId(text, pack) {
  if (!text) return null;
  const digitWords = pack.digitWords || {};

  // Replace number words with digits (single pass, word boundaries).
  let src = String(text).replace(/[௦-௯]/g, (c) => String(c.charCodeAt(0) - 0x0be6)); // Tamil numerals
  for (const rx of pack.idPrefixPatterns || []) src = src.replace(rx, 'CL');
  let normalized = src.replace(/[\p{L}\p{M}]+/gu, (word) => {
    const lower = word.toLowerCase();
    if (lower in digitWords) return digitWords[lower];
    return word;
  });

  // Find a letter run like "CL" / "C L" / "see el" (already lettered) followed by digits.
  const m = normalized.match(/\b([cC])\s*([lL])\s*[:\-]?\s*((?:\d[\s,.]*){3,8})/);
  if (m) {
    const digits = m[3].replace(/\D/g, '');
    if (digits.length >= 3) return `CL-${digits.replace(/^0+/, '') || '0'}`;
  }
  // Pattern: spoken as letters "C L" already handled; also try bare digits after "complaint".
  const m2 = normalized.match(/\bcomplaint\s+(?:id\s+)?((?:\d[\s,.]*){3,8})/i);
  if (m2) {
    const digits = m2[1].replace(/\D/g, '');
    if (digits.length >= 3) return `CL-${digits.replace(/^0+/, '') || '0'}`;
  }
  const m3 = normalized.match(/புகார்\s*(?:எண்\s*)?((?:\d[\s,.]*){3,8})/u);
  if (m3) {
    const digits = m3[1].replace(/\D/g, '');
    if (digits.length >= 3) return `CL-${digits.replace(/^0+/, '') || '0'}`;
  }
  return null;
}

// ---------- text helpers ----------

export function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

const compress = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

// Clean a transcript: strip punctuation, collapse spaces, drop fillers, expand "st"/"rd".
export function normalizeText(text, pack) {
  let t = ' ' + String(text || '').replace(/[“”"]/g, ' ').replace(/[^\p{L}\p{M}\p{N}\s'’.\-]/gu, ' ').replace(/\s+/g, ' ').trim() + ' ';
  for (const f of pack.fillers || []) {
    t = t.replace(new RegExp(`\\s${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=\\s)`, 'gi'), ' ');
  }
  t = t.replace(/\bst\b(?!\.?\s+thomas)/gi, 'Street').replace(/\brd\b/gi, 'Road');
  return t.replace(/\s+/g, ' ').trim();
}

// Space-compressed 1-3 word n-grams: "part hole" -> "parthole".
function ngrams(text) {
  const words = text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const out = [];
  for (let n = 1; n <= 3; n++) {
    for (let i = 0; i + n <= words.length; i++) out.push({ i, n, c: words.slice(i, i + n).join('') });
  }
  return out;
}

// ---------- intent ----------

function detectIntent(text, pack) {
  for (const rx of pack.statusPatterns) {
    if (rx.test(text)) return 'status';
  }
  return 'unknown';
}

// ---------- category (regex rules + homophone aliases + fuzzy) ----------

function detectCategory(text, pack) {
  const scores = {};
  const pos = {}; // word index of the first strong mention, to pick the first-mentioned problem
  const wordIdx = (idx) => text.slice(0, idx).split(/\s+/).filter(Boolean).length;
  const mark = (code, i) => { pos[code] = Math.min(pos[code] ?? 1e9, i); };
  for (const [code, rules] of Object.entries(pack.categoryKeywords)) {
    let score = 0;
    for (const [rx, weight] of rules) {
      const m = rx.exec(text);
      if (m) { score += weight; if (weight >= 2) mark(code, wordIdx(m.index)); }
    }
    scores[code] = score;
  }
  const grams = ngrams(text);
  for (const [code, aliases] of Object.entries(pack.categoryAliases || {})) {
    const compressed = new Set(aliases.map(compress));
    const g = grams.find((x) => compressed.has(x.c));
    if (g) { scores[code] = Math.max(scores[code] || 0, 3); mark(code, g.i); }
  }
  for (const [code, targets] of Object.entries(pack.fuzzyTargets || {})) {
    if ((scores[code] || 0) >= 3) continue;
    for (const target of targets) {
      const limit = target.length < 7 ? 1 : 2;
      const g = grams.find((x) => x.c.length >= 5 && Math.abs(x.c.length - target.length) <= limit && levenshtein(x.c, target) <= limit);
      if (g) { scores[code] = Math.max(scores[code] || 0, 2); mark(code, g.i); }
    }
  }
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const top = ranked[0];
  if (!top || !top[1]) return { category: null, confidence: 0, also: [] };
  const floor = top[1] >= 3 ? 3 : top[1];
  const cands = ranked.filter(([, sc]) => sc >= floor);
  let chosen = cands[0];
  if (cands.length > 1) {
    // Two problems in one sentence: file the first-mentioned one, flag the rest.
    if (cands.every(([c]) => pos[c] === undefined)) return { category: null, confidence: 0, also: [] };
    chosen = [...cands].sort((a, b) => (pos[a[0]] ?? 1e9) - (pos[b[0]] ?? 1e9) || b[1] - a[1])[0];
  }
  const also = ranked.filter(([c, sc]) => c !== chosen[0] && sc >= 2).map(([c]) => c);
  return { category: chosen[0], confidence: chosen[1] >= 3 ? 0.9 : chosen[1] >= 2 ? 0.7 : 0.5, also };
}

// ---------- city (the engine is Chennai-first but never silently mislabels other cities) ----------

const OTHER_CITIES = {
  bengaluru: 'Bengaluru', bangalore: 'Bengaluru', mumbai: 'Mumbai', delhi: 'Delhi', hyderabad: 'Hyderabad',
  coimbatore: 'Coimbatore', madurai: 'Madurai', kolkata: 'Kolkata', pune: 'Pune', trichy: 'Tiruchirappalli',
  tiruchirappalli: 'Tiruchirappalli', salem: 'Salem', tirunelveli: 'Tirunelveli', kochi: 'Kochi',
  mysuru: 'Mysuru', mysore: 'Mysuru', vellore: 'Vellore', erode: 'Erode', tiruppur: 'Tiruppur',
};
const CITY_RX = new RegExp('\\b(?:in|at|,)?\\s*(?:' + Object.keys(OTHER_CITIES).join('|') + ')\\b.*$', 'i');
export function detectCity(raw) {
  for (const w of String(raw || '').toLowerCase().match(/[a-z]+/g) || []) if (OTHER_CITIES[w]) return OTHER_CITIES[w];
  return 'Chennai';
}

// ---------- location ----------

function titleCase(s) {
  return s.split(/\s+/).filter(Boolean).map((w) => (/^\d/.test(w) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())).join(' ');
}

// Never keep the city or trailing clauses inside the location text.
function cleanLocation(loc) {
  return loc
    .replace(/\b(?:in|at|,)?\s*chennai\b.*$/i, '')
    .replace(CITY_RX, '')
    .replace(/\s+\b(?:and|which|that|since|because|for|from|please|is|are|was|has|have|not|broken|damaged|dug|streetlight|pothole|garbage|trash|waste|overflowing|dark|dangerous|big|large|la|laa|irukku|iruku|iruka|illa|illai|varala|mein|hai|ka|ki|ke|pada|kharab|kachra|kachda|kuppai|kuppa|kuzhi|kuli|gaddha|gadda|vilakku|vilaku|eriyala|dustbin|dustbins|bin|lamp|bulb|rod|romba|alli)\b.*$/i, '')
    .replace(/[\s,.\-]+$/, '')
    .trim();
}

// Rewrite spoken variants / near-misses to the canonical gazetteer name.
function canonicalizeAreas(text, pack) {
  let t = text;
  for (const [variant, canonical] of Object.entries(pack.gazetteerAliases || {})) {
    t = t.replace(new RegExp(`\\b${variant.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), canonical);
  }
  // An exact area name already in the text always wins; never "correct" it to a lookalike.
  const lower = t.toLowerCase();
  if (pack.gazetteer.some((a) => new RegExp(`(^|[^a-z0-9])${a.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}($|[^a-z])`).test(lower))) return t;

  // Fuzzy fallback: long names only (short ones like "Porur"/"Adyar" are never over-matched);
  // choose the CLOSEST area across the whole gazetteer, not the first one within range.
  const words = t.split(/\s+/);
  let best = null;
  for (const area of pack.gazetteer) {
    const target = compress(area);
    if (target.length < 7) continue;
    const limit = target.length >= 9 ? 2 : 1;
    const count = area.split(/\s+/).length;
    for (let i = 0; i + count <= words.length; i++) {
      const c = compress(words.slice(i, i + count).join(' '));
      if (Math.abs(c.length - target.length) > limit) continue;
      const d = levenshtein(c, target);
      if (d <= limit && (!best || d < best.d)) best = { d, i, count, area };
    }
  }
  if (best) words.splice(best.i, best.count, ...best.area.split(/\s+/));
  return words.join(' ');
}

function detectLocation(text, pack, opts = {}) {
  if (pack.extractLocation) {
    const loc = pack.extractLocation(text);
    if (loc) return { locationText: loc, matchedBy: 'pack' };
    return pack === PACKS.en ? { locationText: null, matchedBy: null } : detectLocation(text, PACKS.en); // Tanglish fallback
  }
  const skipGaz = !!opts.skipGazetteer; // non-Chennai city: Chennai area names must not hijack the match
  const t = skipGaz ? text : canonicalizeAreas(text, pack);
  // 1) Gazetteer match (whole words, longest name first) wins for the area name.
  const areas = skipGaz ? [] : [...pack.gazetteer].sort((a, b) => b.length - a.length);
  for (const area of areas) {
    const m = new RegExp(`(?:^|[^A-Za-z0-9])(${area.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')})(?![A-Za-z])`, 'i').exec(t);
    if (!m) continue;
    const idx = m.index + m[0].length - m[1].length;
    const end = idx + m[1].length;
    const tailMatch = t.slice(end).match(/^[A-Za-z0-9'’\- ]+/);
    const loc = cleanLocation(area + (tailMatch ? tailMatch[0] : ''));
    return { locationText: titleCase(loc), matchedBy: 'gazetteer' };
  }
  // 2) Preposition capture: "on Anna Nagar 5th Street", "near Adyar bus stop".
  const rx = new RegExp(
    pack.locationPrepositions.source + "\\s+([A-Za-z0-9'’\\-][A-Za-z0-9'’\\- ]{2,60}?)(?=[,.!?]|\\bin\\s+Chennai\\b|\\band\\b|$)",
    'i'
  );
  const m = t.match(rx);
  if (m && m[1]) {
    const loc = cleanLocation(m[1].trim());
    if (loc) return { locationText: titleCase(loc), matchedBy: 'preposition' };
  }
  return { locationText: null, matchedBy: null };
}

// ---------- severity ----------

function detectSeverity(text, pack) {
  for (const rx of pack.severity.high) if (rx.test(text)) return 'HIGH';
  for (const rx of pack.severity.low) if (rx.test(text)) return 'LOW';
  return 'MEDIUM';
}

// ---------- main entry ----------

function extractWith(text, pack, knownIds = []) {
  const raw = String(text || '').trim();
  const empty = { intent: 'unknown', category: null, locationText: null, city: 'Chennai', severity: 'MEDIUM', confidence: 0, spokenId: null, score: 0, also: [] };
  if (!raw) return empty;

  // Status intent first: a status question never files a new complaint.
  if (detectIntent(raw, pack) === 'status') {
    const spokenId = normalizeSpokenId(raw, pack);
    const matchedKnown = knownIds.find((id) => new RegExp(id.replace(/-/g, '[\\s-]*'), 'i').test(raw));
    return { ...empty, intent: 'status', spokenId: spokenId || (matchedKnown ? matchedKnown.toUpperCase() : null), confidence: 1, score: 5 };
  }

  const clean = normalizeText(raw, pack);
  const { category, confidence, also } = detectCategory(clean, pack);
  const city = detectCity(raw);
  const loc = detectLocation(clean, pack, { skipGazetteer: city !== 'Chennai' });
  const severity = detectSeverity(raw, pack);
  const conf = category ? Math.max(confidence, loc.locationText ? 0.85 : 0.6) : 0;
  return {
    intent: category ? 'file' : 'unknown',
    category,
    locationText: loc.locationText,
    city,
    also,
    severity,
    confidence: conf,
    spokenId: null,
    score: category ? confidence * 3 + (loc.locationText ? 1 : 0) : 0,
  };
}

export function extract(text, lang, knownIds = []) {
  const r = extractWith(text, getPack(lang), knownIds);
  // Code-switching ("Anna Nagar la pothole irukku"): if the Tamil pack finds nothing, try English.
  if (lang !== 'en' && r.intent === 'unknown') {
    const e = extractWith(text, PACKS.en, knownIds);
    if (e.intent !== 'unknown') return e;
  }
  return r;
}

// English summary of a stored location (Tamil area names -> English) for officers.
export function toEnglishLocation(text, lang) {
  const pack = getPack(lang);
  return pack.toEnglish ? pack.toEnglish(text) : text;
}

// Speech engines return several guesses; run extraction on each and keep the best.
export function extractBest(candidates, lang, knownIds = []) {
  let best = null;
  let bestIdx = 0;
  candidates.forEach((c, i) => {
    const r = extract(c, lang, knownIds);
    if (!best || r.score > best.score) { best = r; bestIdx = i; }
  });
  return { result: best || extract('', lang, knownIds), usedIndex: bestIdx };
}

// ---------- helpers for voice commands ----------

// Category named on its own ("garbage", "street light"), or null.
export function categoryOf(text, lang = 'en') {
  const pack = getPack(lang);
  let r = detectCategory(normalizeText(text, pack), pack);
  if (!r.category && lang !== 'en') r = detectCategory(normalizeText(text, PACKS.en), PACKS.en);
  return r.category;
}

// A location said on its own: "Adyar", "it's on Anna Nagar 5th street", "near the Guindy bus stop".
export function extractLocationOnly(text, lang = 'en') {
  const pack = lang === 'en' || !pack_hasLoc(lang) ? PACKS.en : getPack(lang);
  let clean = normalizeText(text, pack)
    .replace(/^(?:it(?:'s| is| was)?|its|the\s+(?:problem|place|location)\s+is|location\s+is|that(?:'s| is)|it\s+is\s+located)\s+/i, '')
    .trim();
  if (!clean) return null;
  const city = detectCity(text);
  const o = { skipGazetteer: city !== 'Chennai' };
  let loc = detectLocation(clean, pack, o).locationText || detectLocation('at ' + clean, pack, o).locationText;
  if (!loc) {
    const bare = cleanLocation(clean.replace(/^(?:on|at|near|in|opposite|beside|behind|across|outside)\s+/i, ''));
    if (bare && bare.length >= 3 && bare.length <= 60 && bare.split(/\s+/).length <= 7) loc = titleCase(bare);
  }
  return loc ? { locationText: loc, city } : null;
}
function pack_hasLoc() { return false; }
