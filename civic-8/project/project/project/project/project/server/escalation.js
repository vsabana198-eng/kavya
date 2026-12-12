// Escalation engine: walks overdue complaints up the 4-level officer ladder.
// Runs on every read endpoint and every 30 seconds.

import db from './db.js';
import { windowFor } from './config.js';
import { notifyEscalation } from './notify.js';

// Escalate one overdue complaint once (one level per call) — the caller loops.
function escalateOnce(complaint, simNow) {
  const fromLevel = complaint.current_level;
  if (fromLevel >= 4) return null; // stays at level 4, marked overdue by the read path

  const toLevel = fromLevel + 1;
  const windowMs = windowFor(complaint.severity);
  // New deadline = previous deadline + window, so multi-day jumps escalate
  // step by step with correct sequential timestamps.
  const prevDeadline = new Date(complaint.level_deadline).getTime();
  const newDeadline = new Date(prevDeadline + windowMs).toISOString();

  db.escalateComplaint(complaint.id, {
    fromLevel,
    toLevel,
    reason: `Deadline missed at level ${fromLevel}`,
    occurredAt: new Date(simNow).toISOString(),
    newDeadline,
  });
  notifyEscalation(complaint, { fromLevel, toLevel, atIso: new Date(simNow).toISOString() });
  return { complaintId: complaint.id, fromLevel, toLevel, newDeadline };
}

// Returns list of escalations performed. safe to call with any clock.
export function runEscalations(baseNow = Date.now()) {
  const performed = [];
  const open = db.getOpenComplaints();
  for (const complaint of open) {
    // Demo time is per complaint: base clock + this complaint's own offset.
    const simNow = baseNow + (complaint.sim_offset_ms || 0);
    // Keep escalating while this complaint is overdue, so multi-day jumps
    // (e.g. +7 days) move it up the ladder one rung at a time.
    let guard = 0;
    let current = complaint;
    while (
      current.status !== 'RESOLVED' &&
      current.current_level < 4 &&
      new Date(current.level_deadline).getTime() < simNow &&
      guard < 10
    ) {
      const res = escalateOnce(current, simNow);
      if (!res) break;
      performed.push(res);
      current = db.getComplaint(res.complaintId);
      guard++;
    }
  }
  return performed;
}
