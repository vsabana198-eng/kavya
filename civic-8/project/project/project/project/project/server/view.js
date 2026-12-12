// Shared read-side logic: clocks, complaint view, priority score, areas, duplicates.
import db from './db.js';
import { runEscalations } from './escalation.js';
import { LEVELS } from './config.js';
import enPack from './nlp/packs/en.js';

export function simNow() { return Date.now() + db.getClockOffset(); }
export function nowFor(c) { return simNow() + ((c && c.sim_offset_ms) || 0); }

const AREAS = [...enPack.gazetteer].sort((a, b) => b.length - a.length);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
const AREA_RX = AREAS.map((a) => [a, new RegExp(`(^|[^a-z0-9])${esc(a.toLowerCase())}($|[^a-z0-9])`)]);

// "Anna Nagar 5th Street" -> "Anna Nagar" (gazetteer area), else the text itself.
export function areaOf(locationText) {
  const l = String(locationText || '').toLowerCase();
  for (const [a, rx] of AREA_RX) if (rx.test(l)) return a === 'KK Nagar' ? 'K K Nagar' : a === 'RA Puram' ? 'R A Puram' : a;
  return String(locationText || '').trim() || 'Unknown';
}

const SENSITIVE = /\b(school|hospital|college|clinic|junction|main\s+road|bus\s+stand|bus\s+stop|market|temple|station)\b/i;
const SEV = { LOW: 10, MEDIUM: 20, HIGH: 30 };

export function priorityScore(c, overdue) {
  const sens = SENSITIVE.test(`${c.location_text} ${c.original_text}`);
  return (SEV[c.severity] || 20) + (c.support_count || 0) * 5 + (sens ? 15 : 0) + (overdue ? 10 : 0) + ((c.current_level || 1) - 1) * 5;
}

export function shape(c) {
  const now = nowFor(c);
  const deadlineMs = new Date(c.level_deadline).getTime();
  const overdue = c.status !== 'RESOLVED' && deadlineMs < now;
  return {
    ...c,
    overdue,
    msToDeadline: deadlineMs - now,
    area: areaOf(c.location_text),
    priority: priorityScore(c, overdue),
    simulatedNow: new Date(now).toISOString(),
  };
}

export function complaintView(id) {
  runEscalations(simNow());
  const c = db.getComplaint(id);
  if (!c) return null;
  return { ...shape(c), levels: LEVELS, escalations: db.getEscalations(id), events: db.getEvents(id) };
}

const tokens = (s) => new Set(String(s).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 1 && !['street', 'road', 'st', 'rd', 'near', 'the', 'main'].includes(w)));

// Open complaints of the same category, recently filed, at a similar place.
export function findDuplicates({ category, locationText }, windowDays = 5) {
  if (!category || !locationText) return [];
  const area = areaOf(locationText);
  const tk = tokens(locationText);
  const now = simNow();
  const out = [];
  for (const c of db.getOpenComplaints()) {
    if (c.category !== category) continue;
    if (now - new Date(c.created_at).getTime() > windowDays * 86400_000) continue;
    const same = areaOf(c.location_text) === area && area !== 'Unknown';
    const t2 = tokens(c.location_text);
    const inter = [...tk].filter((x) => t2.has(x)).length;
    const jac = tk.size || t2.size ? inter / (tk.size + t2.size - inter) : 0;
    if (!same && jac < 0.6) continue;
    out.push({ id: c.id, location_text: c.location_text, support_count: c.support_count || 0, created_at: c.created_at, is_demo: c.is_demo, exact: jac >= 0.6 });
  }
  return out.sort((a, b) => Number(b.exact) - Number(a.exact) || b.support_count - a.support_count).slice(0, 3);
}
