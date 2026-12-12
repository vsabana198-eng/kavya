// Central server config: level hierarchy and per-severity deadline windows.
// Levels are config, never DB text — officer names come from i18n translation files.

export const LEVELS = [1, 2, 3, 4];

export const CATEGORIES = ['POTHOLE', 'GARBAGE', 'STREETLIGHT'];
export const SEVERITIES = ['LOW', 'MEDIUM', 'HIGH'];

export const WINDOWS_MS = {
  HIGH: 24 * 60 * 60 * 1000,
  MEDIUM: 48 * 60 * 60 * 1000,
  LOW: 72 * 60 * 60 * 1000,
};

export function windowFor(severity) {
  const ms = WINDOWS_MS[severity];
  if (!ms) throw new Error(`Unknown severity: ${severity}`);
  return ms;
}

// ---------- risk-based deadline shortening (Batch 5) ----------
// Complaints near sensitive places (schools, hospitals, ...) or with strong resident
// backing get HALF the normal window, floored at 6h. The reason is stored so the UI
// can show why ("Shortened: near a school").

export const MIN_WINDOW_MS = 6 * 60 * 60 * 1000;

const RISK_RE = /\b(school|hospital|college|clinic|junction|main\s+road)\b/i;
const RISK_LABELS = {
  school: 'near a school',
  hospital: 'near a hospital',
  college: 'near a college',
  clinic: 'near a clinic',
  junction: 'at a junction',
  'main road': 'on a main road',
};

// Returns the reason string ("near a school") or null. Exposed for tests.
export function riskReason(locationText, originalText) {
  const hay = `${locationText || ''} ${originalText || ''}`;
  const m = hay.match(new RegExp(RISK_RE.source, 'i'));
  if (!m) return null;
  const word = m[0].toLowerCase().replace(/\s+/g, ' ');
  return RISK_LABELS[word] || `sensitive place (${word})`;
}

// windowFor + risk rules -> { ms, reason } (reason null = normal window).
export function deadlineFor(severity, { locationText = '', originalText = '', supportCount = 0 } = {}) {
  const base = windowFor(severity);
  const sensitive = riskReason(locationText, originalText);
  const crowd = severity === 'HIGH' && supportCount >= 3;
  if (sensitive) return { ms: Math.max(MIN_WINDOW_MS, Math.round(base * 0.5)), reason: sensitive };
  if (crowd) return { ms: Math.max(MIN_WINDOW_MS, Math.round(base * 0.5)), reason: '3+ neighbours supporting a HIGH severity problem' };
  return { ms: base, reason: null };
}
