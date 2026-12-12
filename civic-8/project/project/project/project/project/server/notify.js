// Notifications outbox (Batch 5). Every escalation / ack / resolve / reopen writes a
// simulated message to the notifications table. If NOTIFY_WEBHOOK_URL is set the same
// JSON payload is POSTed to it (3s timeout); any failure is logged, never fatal.

import db from './db.js';

const WEBHOOK = () => (process.env.NOTIFY_WEBHOOK_URL || '').trim();
const TIMEOUT_MS = 3000;

// recipient_role is the ladder level ('1'-'4') or 'resident' / 'admin'.
export function notify({ complaintId = null, recipientRole, channel = 'sms', message, atIso }) {
  db.insertNotification({ complaintId, recipientRole, channel, message, createdAtIso: atIso });
  const url = WEBHOOK();
  if (!url) return { stored: true, webhook: false };
  const payload = JSON.stringify({ complaintId, recipientRole, channel, message, simulated: true, at: atIso });
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, signal: ctrl.signal })
      .then((res) => { if (!res.ok) console.error(`[civicladder] notify webhook answered ${res.status}`); })
      .catch((e) => console.error(`[civicladder] notify webhook failed: ${e.message}`))
      .finally(() => clearTimeout(timer));
  } catch (e) {
    console.error(`[civicladder] notify webhook error: ${e.message}`);
  }
  return { stored: true, webhook: true };
}

export function notifyEscalation(complaint, { fromLevel, toLevel, atIso }) {
  return notify({
    complaintId: complaint.id,
    recipientRole: String(toLevel),
    message: `Escalated: ${complaint.id} (${complaint.category} at ${complaint.location_text}) moved from Level ${fromLevel} to Level ${toLevel}. Deadline was missed.`,
    atIso,
  });
}

export function notifyAck(complaint, { officerName, atIso }) {
  return notify({
    complaintId: complaint.id,
    recipientRole: 'resident',
    message: `${complaint.id} acknowledged by ${officerName}. Work should start before the deadline.`,
    atIso,
  });
}

export function notifyResolve(complaint, { note, atIso }) {
  return notify({
    complaintId: complaint.id,
    recipientRole: 'resident',
    channel: 'email',
    message: `${complaint.id} marked resolved: ${note}. Please confirm it is actually fixed in the app.`,
    atIso,
  });
}

export function notifyReopen(complaint, { atIso }) {
  return notify({
    complaintId: complaint.id,
    recipientRole: String(complaint.current_level),
    message: `${complaint.id} REOPENED: the resident reports the problem is NOT fixed. Deadline restarted at Level ${complaint.current_level}.`,
    atIso,
  });
}
