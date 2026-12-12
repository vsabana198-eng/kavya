// Hands-free voice commands. Only used when the client sends a conversation `context`.
// Patterns live in per-language packs (packs/en.js, packs/ta.js); parseCommand uses the
// active language's pack and falls back to English when the pack has no `commands`.
// English phrases are tested with scripts/commands-test.mjs; Tamil commands are covered
// there too (TEXT ONLY — real Tamil speech is unverified; the client gates Tamil hands-free
// on an installed Tamil voice plus recognition support).
// Returns { type, value? } or null (null = "not a command", caller decides).

import { getPack, categoryOf, extractLocationOnly } from './extract.js';

// Keeps Tamil script intact: \p{L} alone splits vowels' inherent consonant (a bare virama
// is not a letter), so explicitly allow Tamil combining marks (\p{M}) through the cleaner.
const clean = (s) => String(s || '').toLowerCase().replace(/[“”"!?]/g, ' ').replace(/[^\p{L}\p{M}\p{N}\s'’.,-]/gu, ' ').replace(/\s+/g, ' ').trim();

// Pack commands with a graceful English fallback for packs that have none.
function commandsFor(lang) {
  const pack = getPack(lang);
  return (lang !== 'en' && pack.commands) ? pack.commands : getPack('en').commands;
}

function severityIn(t, cmds) {
  // "not serious" must win over "serious"
  if (cmds.severity.LOW.test(t)) return 'LOW';
  if (cmds.severity.HIGH.test(t)) return 'HIGH';
  if (cmds.severity.MEDIUM.test(t)) return 'MEDIUM';
  return null;
}

function matchFirst(t, patterns) {
  for (const rx of patterns) {
    const m = t.match(rx);
    if (m) return m;
  }
  return null;
}

function parseOne(raw, context, lang) {
  const t = clean(raw);
  if (!t) return null;
  const cmds = commandsFor(lang);
  const state = context.state;

  if (state === 'verify') {
    if (cmds.notFixed.test(t)) return { type: 'fixed', value: false };
    if (cmds.fixed.test(t) || cmds.yes.test(t)) return { type: 'fixed', value: true };
    if (cmds.repeat.test(t)) return { type: 'repeat' };
    return null;
  }

  if (state === 'need_location') {
    if (cmds.cancel.test(t)) return { type: 'cancel' };
    if (cmds.repeat.test(t)) return { type: 'repeat' };
    if (cmds.useMyLocation && cmds.useMyLocation.test(t)) return { type: 'use_my_location' };
    const loc = extractLocationOnly(raw, lang);
    return loc ? { type: 'set_location', value: loc.locationText, city: loc.city } : null;
  }

  if (state === 'confirm') {
    if (cmds.useMyLocation && cmds.useMyLocation.test(t)) return { type: 'use_my_location' };
    if (cmds.support.test(t)) return { type: 'support' };
    // Changes first: "change location to Adyar" must not be read as a plain yes/no.
    let m = matchFirst(t, cmds.setLocation);
    if (m) {
      const loc = extractLocationOnly(m[1], lang);
      return loc ? { type: 'set_location', value: loc.locationText, city: loc.city } : { type: 'unclear' };
    }
    m = matchFirst(t, cmds.setCategory);
    if (m) {
      const cat = categoryOf(m[1], lang);
      if (cat) return { type: 'set_category', value: cat };
    }
    if (cmds.severityMention.test(t)) {
      const sev = severityIn(t, cmds);
      if (sev) return { type: 'set_severity', value: sev };
    }
    if (cmds.repeat.test(t)) return { type: 'repeat' };
    if (cmds.cancel.test(t) || cmds.no.test(t)) return { type: 'cancel' };
    if (cmds.yes.test(t)) return { type: 'confirm' };
    // bare category / severity: "garbage" or "high"
    const bareCat = t.split(' ').length <= 3 ? categoryOf(t, lang) : null;
    if (bareCat) return { type: 'set_category', value: bareCat };
    const bareSev = t.split(' ').length <= 2 ? severityIn(t, cmds) : null;
    if (bareSev) return { type: 'set_severity', value: bareSev };
    return null;
  }

  // idle (after registering, or on the home screen)
  if (cmds.list.test(t)) return { type: 'list' };
  if (cmds.statusLast.test(t)) return { type: 'status_last' };
  return null;
}

// Speech engines return several guesses: take the first guess that is a command.
export function parseCommand(candidates, context, lang = 'en') {
  const list = Array.isArray(candidates) ? candidates : [candidates];
  for (const c of list) {
    const r = parseOne(c, context, lang);
    if (r) return r;
  }
  return null;
}
