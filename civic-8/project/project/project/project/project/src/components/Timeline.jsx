// Timeline: everything that happened to a complaint (escalations, officer actions, resident replies).
const LABEL = { ESCALATION: 'Escalated', ACK: 'Acknowledged', RESOLVED: 'Resolved', VERIFIED: 'Confirmed fixed', REOPENED: 'Reopened', SUPPORT: 'Neighbour joined' };
const TONE = { ESCALATION: 'bg-warn', ACK: 'bg-accent', RESOLVED: 'bg-success', VERIFIED: 'bg-success', REOPENED: 'bg-danger', SUPPORT: 'bg-accent-light' };

export default function Timeline({ events = [], title = 'What happened' }) {
  if (!events.length) return null;
  return (
    <div className="card p-5 sm:p-6">
      <h3 className="text-sm font-bold uppercase tracking-widest text-ink/50 mb-3">{title}</h3>
      <ol className="space-y-3">
        {events.map((e) => (
          <li key={e.id} className="flex gap-3">
            <span className={`mt-1.5 w-2.5 h-2.5 rounded-full shrink-0 ${TONE[e.kind] || 'bg-ink/30'}`} aria-hidden="true" />
            <div className="min-w-0">
              <div className="text-sm font-semibold">{LABEL[e.kind] || e.kind}</div>
              <div className="text-sm text-ink/70">{e.reason}</div>
              <div className="text-xs text-ink/45">{new Date(e.occurred_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })}</div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
