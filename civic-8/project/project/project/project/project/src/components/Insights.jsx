// Insights (/insights): hotspots + real usage metrics. Every number says what it is made of.
import { useEffect, useState } from 'react';
import { BarChart3, ArrowLeft } from 'lucide-react';
import api from '@/api/client';

const CAT_COL = { POTHOLE: 'bg-accent', GARBAGE: 'bg-warn', STREETLIGHT: 'bg-ink/60' };
const CAT_NAME = { POTHOLE: 'Pothole', GARBAGE: 'Garbage', STREETLIGHT: 'Streetlight' };

function Stat({ label, value, sub }) {
  return (
    <div className="card p-4 text-center">
      <div className="text-3xl font-extrabold text-accent-dark">{value}</div>
      <div className="text-xs font-semibold uppercase tracking-wide text-ink/55 mt-1">{label}</div>
      {sub && <div className="text-xs text-ink/45 mt-1">{sub}</div>}
    </div>
  );
}

export default function Insights() {
  const [d, setD] = useState(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    const load = () => api.getAnalytics().then((x) => { setD(x); setErr(false); }).catch(() => setErr(true));
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, []);

  if (err && !d) return <div className="p-8 text-center text-danger font-semibold" role="alert">Could not load insights. Is the server up?</div>;
  if (!d) return <div className="p-8 text-center text-ink/60">Loading…</div>;
  const t = d.totals; const max = Math.max(1, ...d.hotspots.map((h) => h.total));
  const tf = d.timeToFile;
  return (
    <div className="min-h-screen bg-cream">
      <div className="max-w-4xl mx-auto p-4 sm:p-6 space-y-6">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-extrabold flex items-center gap-2"><BarChart3 className="text-accent" /> Complaint intelligence</h1>
          <a href="/" className="btn-secondary text-sm !min-h-[40px] inline-flex items-center gap-1"><ArrowLeft size={14} /> App</a>
        </div>

        <p className="text-sm text-ink/60">{t.all} complaints in total: {t.real} real, {t.sample} labelled sample data (so the page is never empty after a restart).</p>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Stat label="Open" value={t.open} />
          <Stat label="Overdue" value={t.overdue} />
          <Stat label="Escalation rate" value={`${t.escalationRate}%`} sub={`${t.escalated} of ${t.all}`} />
          <Stat label="Confirmed fixed" value={t.verifiedFixed} sub={`${t.reopened} reopened`} />
        </div>

        <section className="card p-5 sm:p-6">
          <h2 className="font-bold mb-1">Hotspots by locality</h2>
          <p className="text-xs text-ink/50 mb-4">Where complaints cluster, split by category. Red tag = has overdue complaints.</p>
          <ul className="space-y-3">
            {d.hotspots.map((h) => (
              <li key={h.area}>
                <div className="flex items-baseline justify-between text-sm mb-1">
                  <span className="font-semibold">{h.area} {h.overdue > 0 && <span className="ml-1 text-[11px] font-bold rounded-full bg-danger-wash text-danger px-2 py-0.5">{h.overdue} overdue</span>}</span>
                  <span className="text-ink/60">{h.total}</span>
                </div>
                <div className="flex h-3 rounded-full overflow-hidden bg-ink/5" style={{ width: `${(h.total / max) * 100}%`, minWidth: 12 }} role="img" aria-label={`${h.area}: ${h.total} complaints`}>
                  {Object.keys(CAT_COL).map((c) => h[c] > 0 && <div key={c} className={CAT_COL[c]} style={{ flex: h[c] }} title={`${CAT_NAME[c]} ${h[c]}`} />)}
                </div>
              </li>
            ))}
          </ul>
          <div className="flex gap-4 mt-4 text-xs text-ink/60">{Object.keys(CAT_COL).map((c) => <span key={c} className="inline-flex items-center gap-1.5"><i className={`w-3 h-3 rounded-sm ${CAT_COL[c]}`} /> {CAT_NAME[c]}</span>)}</div>
        </section>

        <section className="card p-5 sm:p-6">
          <h2 className="font-bold mb-1">Field accuracy (real users)</h2>
          <p className="text-xs text-ink/50 mb-4">From usage events: how often users correct each field, where they drop off, and how often voice fails. n = drafts shown.</p>
          {(() => {
            const fa = d.fieldAccuracy;
            if (!fa || !fa.n) return <p className="text-sm text-ink/50">No usage events yet.</p>;
            return (
              <div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-center mb-4">
                  <div className="rounded-2xl bg-accent-wash p-3"><div className="text-2xl font-extrabold text-accent-dark">{fa.correctionRate.location ?? '—'}%</div><div className="text-xs font-semibold">corrected location</div></div>
                  <div className="rounded-2xl bg-accent-wash p-3"><div className="text-2xl font-extrabold text-accent-dark">{fa.correctionRate.category ?? '—'}%</div><div className="text-xs font-semibold">corrected category</div></div>
                  <div className="rounded-2xl bg-accent-wash p-3"><div className="text-2xl font-extrabold text-accent-dark">{fa.correctionRate.severity ?? '—'}%</div><div className="text-xs font-semibold">corrected severity</div></div>
                  <div className="rounded-2xl bg-ink/5 p-3"><div className="text-2xl font-extrabold">{fa.funnel.confirmed}</div><div className="text-xs font-semibold">confirmed (of {fa.funnel.shown})</div></div>
                  <div className="rounded-2xl bg-ink/5 p-3"><div className="text-2xl font-extrabold">{fa.funnel.dropOffRate ?? '—'}%</div><div className="text-xs font-semibold">dropped off</div></div>
                  <div className="rounded-2xl bg-ink/5 p-3"><div className="text-2xl font-extrabold">{fa.voice.errorRate ?? '—'}%</div><div className="text-xs font-semibold">voice error rate</div></div>
                </div>
                {fa.warning && <p className="text-xs text-warn font-semibold" role="status">{fa.warning}</p>}
              </div>
            );
          })()}
        </section>

        <section className="card p-5 sm:p-6">
          <h2 className="font-bold mb-1">Accountability by level and area</h2>
          <p className="text-xs text-ink/50 mb-4">How fast each ladder level acknowledges and resolves, and how each area is doing. Includes labelled sample data — treat small n as directional, not performance.</p>
          {(() => {
            const acc = d.accountability;
            if (!acc) return <p className="text-sm text-ink/50">No data yet.</p>;
            const LVL = { 1: 'Junction Engineer', 2: 'Assistant Engineer', 3: 'Executive Engineer', 4: 'Zonal Officer' };
            const Row = ({ label, m }) => (
              <li className="py-2 flex flex-wrap gap-x-4 gap-y-1 items-baseline text-sm border-b border-ink/5 last:border-0">
                <span className="font-semibold w-44 shrink-0">{label}</span>
                <span className="text-ink/70">handled <b>{m.handled}</b></span>
                <span className="text-ink/70">ack <b>{m.avgAckHours ?? '—'}h</b>{m.n.ack === 0 && ' (n=0)'}</span>
                <span className="text-ink/70">resolve <b>{m.avgResolveHours ?? '—'}h</b>{m.n.resolve === 0 && ' (n=0)'}</span>
                <span className="text-ink/70">overdue <b>{m.overdueRate ?? '—'}%</b></span>
                <span className="text-ink/70">reopened <b>{m.reopenRate ?? '—'}%</b></span>
                <span className="text-ink/70">confirmed fixed <b>{m.confirmedFixedRate ?? '—'}%</b></span>
              </li>
            );
            return (
              <div className="space-y-4">
                <ul>{Object.entries(acc.byLevel).map(([l, m]) => <Row key={l} label={`Level ${l}: ${LVL[l] || 'Admin'}`} m={m} />)}</ul>
                <ul>{acc.byArea.slice(0, 6).map((a) => <Row key={a.area} label={a.area} m={a} />)}</ul>
              </div>
            );
          })()}
        </section>

        <section className="card p-5 sm:p-6">
          <h2 className="font-bold mb-1">Time to file: voice vs typed</h2>
          <p className="text-xs text-ink/50 mb-4">{tf.note}</p>
          <div className="grid grid-cols-2 gap-3 text-center">
            <div className="rounded-2xl bg-accent-wash p-4"><div className="text-3xl font-extrabold text-accent-dark">{tf.voice.avgSeconds ?? '—'}{tf.voice.avgSeconds !== null && 's'}</div><div className="text-sm font-semibold">Voice</div><div className="text-xs text-ink/50">n = {tf.voice.n}</div></div>
            <div className="rounded-2xl bg-ink/5 p-4"><div className="text-3xl font-extrabold">{tf.typed.avgSeconds ?? '—'}{tf.typed.avgSeconds !== null && 's'}</div><div className="text-sm font-semibold">Typed</div><div className="text-xs text-ink/50">n = {tf.typed.n}</div></div>
          </div>
          {(tf.voice.n < 5 || tf.typed.n < 5) && <p className="text-xs text-warn font-semibold mt-3">Small sample so far. Do not quote this as a result until n is larger.</p>}
        </section>
      </div>
    </div>
  );
}
