// Sample data so a fresh deploy (free hosts wipe disk) never shows an empty app.
// Every row is flagged is_demo=1 and the UI labels it "sample data". Escalation history
// is produced by the real engine, not hand-written, so the ladder shown is genuine.

import db from './db.js';
import { windowFor } from './config.js';
import { runEscalations } from './escalation.js';
import { hashPassword } from './auth.js';

const H = 3600_000;

// [category, location, severity, hoursAgo, original text, lang, resolved?]
const SAMPLES = [
  ['POTHOLE', 'Anna Nagar 5th Street', 'HIGH', 80, 'Large pothole on Anna Nagar 5th Street', 'en', false],
  ['POTHOLE', 'Anna Nagar 2nd Avenue', 'MEDIUM', 30, 'Pothole near Anna Nagar 2nd Avenue', 'en', false],
  ['GARBAGE', 'Velachery Main Road', 'HIGH', 60, 'Garbage overflowing on Velachery Main Road', 'en', false],
  ['STREETLIGHT', 'T Nagar', 'MEDIUM', 20, 'Streetlight not working in T Nagar', 'en', false],
  ['STREETLIGHT', 'Adyar', 'LOW', 10, 'Small streetlight issue in Adyar', 'en', false],
  ['GARBAGE', 'Mylapore', 'MEDIUM', 100, 'Garbage not collected in Mylapore', 'en', false],
  ['POTHOLE', 'Tambaram', 'LOW', 5, 'Small pothole in Tambaram', 'en', false],
  ['GARBAGE', 'Kodambakkam', 'MEDIUM', 140, 'Trash pile at Kodambakkam', 'en', true],
  ['POTHOLE', 'Porur Junction', 'HIGH', 12, 'Deep pothole near Porur Junction school', 'en', false],
  ['STREETLIGHT', 'Guindy', 'HIGH', 55, 'Streetlight off near Guindy hospital', 'en', false],
];

export function seedIfEmpty(now = Date.now()) {
  if (process.env.SEED === '0') return 0;
  let n = 0;
  if (db.countComplaints() === 0) {
    for (const [category, loc, severity, hoursAgo, text, lang, resolved] of SAMPLES) {
      const created = now - hoursAgo * H;
      const c = db.insertComplaint({
        category,
        location_text: loc,
        city: 'Chennai',
        severity,
        original_text: text,
        lang,
        summary_en: `${category.charAt(0)}${category.slice(1).toLowerCase()} reported at ${loc}`,
        createdAtIso: new Date(created).toISOString(),
        levelDeadlineIso: new Date(created + windowFor(severity)).toISOString(),
        inputMode: 'voice',
        isDemo: 1,
      });
      if (resolved) db.resolveComplaint(c.id, new Date(now - 20 * H).toISOString());
    }
    runEscalations(now); // real engine builds the ladder history
    n += SAMPLES.length;
  }
  n += seedOfficers(now);
  return n;
}

// Demo officer accounts (Batch 4): officer1..officer4 at levels 1-4 + admin.
// Password comes from DEMO_PASSWORD (default documented in docs/FINALE_STATUS.md);
// labelled demo throughout. Idempotent: only seeds when the officers table is empty.
export function seedOfficers(now = Date.now()) {
  if (db.countOfficers() > 0) return 0;
  const password = process.env.DEMO_PASSWORD || 'civicdemo2026';
  const accounts = [
    ['officer1', 'Junction Engineer (demo)', '1'],
    ['officer2', 'Assistant Engineer (demo)', '2'],
    ['officer3', 'Executive Engineer (demo)', '3'],
    ['officer4', 'Zonal Officer (demo)', '4'],
    ['admin', 'Administrator (demo)', 'admin'],
  ];
  for (const [username, name, level] of accounts) {
    const { hash, salt } = hashPassword(password);
    db.insertOfficer({ username, name, level, passwordHash: hash, salt, createdAtIso: new Date(now).toISOString() });
  }
  return accounts.length;
}
