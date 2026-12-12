// Officer console (/officer). Batch 4: real accounts with bearer-token sessions.
// SIMULATED: there is no real GCC integration; the console is labelled as such.
import { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, RefreshCw, Clock, AlertTriangle, CheckCircle2, Users, ArrowLeft, LogOut, ScrollText, Bell, Download, Navigation, ExternalLink } from 'lucide-react';
import api from '@/api/client';
import Timeline from './Timeline';

const LEVELS = { 1: 'Junction Engineer', 2: 'Assistant Engineer', 3: 'Executive Engineer', 4: 'Zonal Officer' };
const CAT = { POTHOLE: '🛣️ Pothole', GARBAGE: '🗑️ Garbage', STREETLIGHT: '💡 Streetlight' };

const loadSession = () => {
  try {
    const raw = sessionStorage.getItem('cl.officer');
    if (!raw) return null;
    const s = JSON.parse(raw);
    return s && s.token && s.officer ? s : null;
  } catch { return null; }
};

export default function OfficerConsole() {
  const [session, setSession] = useState(loadSession);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [rows, setRows] = useState([]);
  const [filters, setFilters] = useState({ level: '', category: '', status: 'open', q: '' });
  const [openId, setOpenId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('complaints');
  const [audit, setAudit] = useState(null);
  const [outbox, setOutbox] = useState(null);

  const token = session?.token || null;
  const officer = session?.officer || null;
  const isAdmin = officer?.level === 'admin';

  const load = useCallback(async (t = token) => {
    if (!t) return;
    try {
      const r = await api.officerListToken(t, filters);
      setRows(r.complaints); setMsg('');
    } catch (e) {
      if (e.code === 'BAD_TOKEN' || e.code === 'ACCOUNT_DISABLED' || e.status === 401) {
        setSession(null);
        try { sessionStorage.removeItem('cl.officer'); } catch { /* ignore */ }
        setMsg('Session expired. Please sign in again.');
      } else {
        setMsg('Could not reach the server.');
      }
    }
  }, [token, filters]);

  useEffect(() => { if (token && tab === 'complaints') load(); /* eslint-disable-next-line */ }, [filters, tab]);
  useEffect(() => {
    if (!token || tab !== 'complaints') return undefined;
    const t = setInterval(() => load(), 10000);
    return () => clearInterval(t);
  }, [token, tab, load]);

  useEffect(() => {
    if (tab !== 'audit' || !isAdmin || !token) return;
    api.officerAudit(token).then((r) => setAudit(r.entries || [])).catch(() => setAudit(null));
  }, [tab, isAdmin, token]);

  useEffect(() => {
    if (tab !== 'outbox' || !token) return;
    api.officerNotifications(token).then((r) => setOutbox(r.notifications || [])).catch(() => setOutbox(null));
  }, [tab, token]);

  const login = async (e) => {
    e.preventDefault();
    setBusy(true); setMsg('');
    try {
      const r = await api.officerLogin(username.trim(), password);
      const s = { token: r.token, officer: r.officer };
      setSession(s);
      try { sessionStorage.setItem('cl.officer', JSON.stringify(s)); } catch { /* ignore */ }
      setPassword('');
    } catch (err) {
      if (err.code === 'LOCKED_OUT') setMsg('Too many failed attempts. Try again in 15 minutes.');
      else if (err.code === 'BAD_CREDENTIALS') setMsg('Wrong username or password.');
      else setMsg('Could not reach the server.');
    } finally { setBusy(false); }
  };

  const logout = () => {
    setSession(null); setRows([]); setOpenId(null); setDetail(null); setTab('complaints'); setAudit(null);
    try { sessionStorage.removeItem('cl.officer'); } catch { /* ignore */ }
  };

  const downloadCsv = () => {
    try {
      const t0 = token;
      fetch('/api/officer/export.csv', { headers: { Authorization: `Bearer ${t0}` } })
        .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.blob(); })
        .then((b) => {
          const url = URL.createObjectURL(b);
          const a = document.createElement('a');
          a.href = url; a.download = 'civicladder-complaints.csv';
          document.body.appendChild(a); a.click(); a.remove();
          URL.revokeObjectURL(url);
        })
        .catch(() => setMsg('Could not download the CSV.'));
    } catch { setMsg('Could not download the CSV.'); }
  };

  const open = async (id) => {
    if (openId === id) { setOpenId(null); return; }
    setOpenId(id); setNote('');
    try { setDetail(await api.getComplaint(id, 'en')); } catch { setDetail(null); }
  };
  const act = async (fn) => {
    setBusy(true);
    try { await fn(); await load(); if (openId) setDetail(await api.getComplaint(openId, 'en')); } catch { setMsg('Action failed. Try again.'); }
    finally { setBusy(false); }
  };

  if (!session) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-cream">
        <form className="card p-8 w-full max-w-sm text-center" onSubmit={login}>
          <ShieldCheck className="mx-auto text-accent mb-3" size={36} />
          <h1 className="text-xl font-extrabold mb-1">Officer console</h1>
          <p className="text-sm text-ink/60 mb-5">Sign in with your officer account. Demo accounts: <span className="font-mono font-bold">officer1</span>–<span className="font-mono font-bold">officer4</span>, <span className="font-mono font-bold">admin</span> (password from DEMO_PASSWORD; labelled demo).</p>
          <input type="text" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username" aria-label="Username" autoComplete="username" className="w-full rounded-2xl border border-ink/15 px-4 py-3 mb-3" />
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" aria-label="Password" autoComplete="current-password" className="w-full rounded-2xl border border-ink/15 px-4 py-3 mb-3" />
          {msg && <p className="text-danger text-sm font-semibold mb-3" role="alert">{msg}</p>}
          <button className="btn-primary w-full" type="submit" disabled={busy || !username.trim() || !password}>{busy ? 'Signing in…' : 'Sign in'}</button>
          <a href="/" className="block mt-4 text-sm text-accent-dark underline">Back to the resident app</a>
        </form>
      </div>
    );
  }

  const sel = 'rounded-xl border border-ink/15 bg-white px-3 py-2 text-sm min-h-[40px]';
  return (
    <div className="min-h-screen bg-cream">
      <div className="bg-warn-wash border-b border-warn/30 text-warn text-sm font-semibold text-center py-2 px-4">SIMULATED officer console. No real city officers are connected.</div>
      <div className="max-w-5xl mx-auto p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h1 className="text-2xl font-extrabold flex items-center gap-2"><ShieldCheck className="text-accent" /> Officer console</h1>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold rounded-full bg-accent-wash text-accent-dark px-3 py-1.5" title={`Signed in as ${officer.username}`}>
              {officer.name} · {officer.level === 'admin' ? 'Admin' : `Level ${officer.level}`}
            </span>
            <button type="button" className="btn-secondary text-sm !min-h-[40px] inline-flex items-center gap-1" onClick={logout}><LogOut size={14} /> Sign out</button>
            <a href="/" className="btn-secondary text-sm !min-h-[40px] inline-flex items-center gap-1"><ArrowLeft size={14} /> App</a>
            <button type="button" className="btn-secondary text-sm !min-h-[40px] inline-flex items-center gap-1" onClick={downloadCsv} title="Download the complaints you can see as a CSV file"><Download size={14} /> CSV</button>
            <button type="button" className="btn-secondary text-sm !min-h-[40px]" onClick={() => (tab === 'audit' ? api.officerAudit(token).then((r) => setAudit(r.entries || [])) : load())} aria-label="Refresh"><RefreshCw size={16} /></button>
          </div>
        </div>

        <div className="flex gap-2 mb-4" role="tablist" aria-label="Console sections">
          <button type="button" role="tab" aria-selected={tab === 'complaints'} className={`chip !min-h-[40px] ${tab === 'complaints' ? '!bg-accent-wash !border-accent !text-accent-dark font-bold' : ''}`} onClick={() => setTab('complaints')}>Complaints</button>
          <button type="button" role="tab" aria-selected={tab === 'outbox'} className={`chip !min-h-[40px] inline-flex items-center gap-1.5 ${tab === 'outbox' ? '!bg-accent-wash !border-accent !text-accent-dark font-bold' : ''}`} onClick={() => setTab('outbox')}>
            <Bell size={14} /> Outbox
          </button>
          {isAdmin && (
            <button type="button" role="tab" aria-selected={tab === 'audit'} className={`chip !min-h-[40px] inline-flex items-center gap-1.5 ${tab === 'audit' ? '!bg-accent-wash !border-accent !text-accent-dark font-bold' : ''}`} onClick={() => setTab('audit')}>
              <ScrollText size={14} /> Audit log
            </button>
          )}
        </div>

        {tab === 'outbox' && (
          <div className="card p-4 sm:p-5">
            <h2 className="font-extrabold mb-1">Notifications outbox</h2>
            <p className="text-xs text-ink/50 mb-3">SIMULATED messages (SMS/email). Every escalation, acknowledgement, resolution and reopen is stored here{isAdmin ? '' : ' for your level'}.</p>
            {!outbox && <p className="text-sm text-ink/60">Loading…</p>}
            {outbox && outbox.length === 0 && <p className="text-sm text-ink/60">No messages yet.</p>}
            {outbox && outbox.length > 0 && (
              <ul className="divide-y divide-ink/10 text-sm">
                {outbox.map((n) => (
                  <li key={n.id} className="py-2 flex flex-wrap gap-x-3 gap-y-1 items-baseline">
                    <span className="font-mono text-xs text-ink/50 w-40 shrink-0">{new Date(n.created_at).toLocaleString('en-IN')}</span>
                    <span className="text-[11px] font-bold uppercase rounded-full bg-ink/5 px-2 py-0.5 shrink-0">{n.channel}</span>
                    <span className="text-[11px] font-bold rounded-full bg-accent-wash text-accent-dark px-2 py-0.5 shrink-0" title="Who the message is for">{n.recipient_role === 'resident' ? 'resident' : `level ${n.recipient_role}`}</span>
                    {n.complaint_id && <span className="font-mono text-xs font-bold text-accent-dark shrink-0">{n.complaint_id}</span>}
                    <span className="text-ink/70 flex-1">{n.message}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {tab === 'audit' && isAdmin && (
          <div className="card p-4 sm:p-5">
            <h2 className="font-extrabold mb-3">Audit log <span className="text-xs font-semibold text-ink/50">(admin only)</span></h2>
            {!audit && <p className="text-sm text-ink/60">Loading…</p>}
            {audit && audit.length === 0 && <p className="text-sm text-ink/60">No entries yet.</p>}
            {audit && audit.length > 0 && (
              <ul className="divide-y divide-ink/10 text-sm">
                {audit.map((a) => (
                  <li key={a.id} className="py-2 flex flex-wrap gap-x-3 gap-y-1 items-baseline">
                    <span className="font-mono text-xs text-ink/50 w-40 shrink-0">{new Date(a.at).toLocaleString('en-IN')}</span>
                    <span className="font-bold text-accent-dark w-24 shrink-0">{a.actor}</span>
                    <span className={`font-semibold w-28 shrink-0 ${a.action === 'LOGIN_FAIL' ? 'text-danger' : ''}`}>{a.action}</span>
                    <span className="text-ink/70 flex-1">{a.complaint_id ? `${a.complaint_id} — ` : ''}{a.detail || ''}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {tab === 'complaints' && (
          <>
            <div className="flex flex-wrap gap-2 mb-4">
              <select className={sel} value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })} aria-label="Status"><option value="open">Open</option><option value="resolved">Resolved</option><option value="">All</option></select>
              {!isAdmin && <span className="text-xs font-semibold rounded-full bg-ink/5 text-ink/60 px-3 py-2 self-center">Only level {officer.level} complaints are visible to you</span>}
              <select className={sel} value={filters.level} onChange={(e) => setFilters({ ...filters, level: e.target.value })} aria-label="Level" disabled={!isAdmin}><option value="">All levels</option>{[1, 2, 3, 4].map((l) => <option key={l} value={l}>Level {l}: {LEVELS[l]}</option>)}</select>
              <select className={sel} value={filters.category} onChange={(e) => setFilters({ ...filters, category: e.target.value })} aria-label="Category"><option value="">All categories</option>{Object.keys(CAT).map((c) => <option key={c} value={c}>{CAT[c]}</option>)}</select>
              <input className={`${sel} flex-1 min-w-[160px]`} placeholder="Search locality" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} aria-label="Search locality" />
            </div>
            {msg && <p className="text-danger text-sm font-semibold mb-3" role="alert">{msg}</p>}
            <p className="text-xs text-ink/50 mb-2">{rows.length} complaints. Sorted: overdue first, then priority (severity + neighbours supporting + sensitive place + level).</p>

            <ul className="space-y-3">
              {rows.length === 0 && <li className="card p-6 text-center text-ink/60">Nothing matches these filters{isAdmin ? '' : ` at level ${officer.level}` }.</li>}
              {rows.map((c) => (
                <li key={c.id} className="card overflow-hidden">
                  <button type="button" onClick={() => open(c.id)} className="w-full text-left p-4 sm:p-5 flex flex-wrap items-center gap-x-4 gap-y-2" aria-expanded={openId === c.id}>
                    <span className="font-extrabold text-accent-dark w-20">{c.id}</span>
                    <span className="font-semibold min-w-[110px]">{CAT[c.category]}</span>
                    <span className="flex-1 min-w-[140px] text-ink/80">{c.location_text}{c.city !== 'Chennai' ? `, ${c.city}` : ''}</span>
                    <span className="text-xs font-bold rounded-full bg-ink/5 px-2.5 py-1">L{c.current_level} {LEVELS[c.current_level]}</span>
                    {c.overdue && <span className="text-xs font-bold rounded-full bg-danger-wash text-danger px-2.5 py-1 inline-flex items-center gap-1"><AlertTriangle size={12} /> Overdue</span>}
                    {c.status === 'RESOLVED' && <span className="text-xs font-bold rounded-full bg-success-wash text-success px-2.5 py-1 inline-flex items-center gap-1"><CheckCircle2 size={12} /> {c.verified === 1 ? 'Resident confirmed' : 'Awaiting resident'}</span>}
                    {c.reopen_count > 0 && <span className="text-xs font-bold rounded-full bg-warn-wash text-warn px-2.5 py-1">Reopened ×{c.reopen_count}</span>}
                    {c.support_count > 0 && <span className="text-xs font-bold rounded-full bg-accent-wash text-accent-dark px-2.5 py-1 inline-flex items-center gap-1"><Users size={12} /> {c.support_count + 1} reporters</span>}
                    {c.lat != null && c.lng != null && <span className="text-xs font-bold rounded-full bg-success-wash text-success px-2.5 py-1 inline-flex items-center gap-1" title={`GPS: ${c.lat}, ${c.lng}`}><Navigation size={12} /> GPS</span>}
                    {c.is_demo === 1 && <span className="text-xs font-semibold rounded-full border border-ink/20 text-ink/50 px-2 py-0.5">sample data</span>}
                    <span className="text-xs text-ink/50 ml-auto">priority {c.priority}</span>
                  </button>
                  {openId === c.id && detail && detail.id === c.id && (
                    <div className="border-t border-ink/10 p-4 sm:p-5 bg-cream/60 space-y-4">
                      <p className="text-sm text-ink/70">“{detail.original_text}”</p>
                      {detail.lat != null && detail.lng != null && (
                        <p className="text-sm inline-flex items-center gap-2">
                          <Navigation size={14} className="text-success" />
                          <span className="font-semibold">GPS fix:</span> {detail.lat}, {detail.lng}
                          <a
                            href={`https://www.openstreetmap.org/?mlat=${detail.lat}&mlon=${detail.lng}#map=18/${detail.lat}/${detail.lng}`}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="inline-flex items-center gap-1 text-accent-dark font-semibold underline underline-offset-4"
                          >
                            <ExternalLink size={13} /> Open in OpenStreetMap
                          </a>
                        </p>
                      )}
                      <Timeline events={detail.events} title="History" />
                      {detail.status !== 'RESOLVED' ? (
                        <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                          <button type="button" disabled={busy || !!detail.ack_at} className="btn-secondary text-sm" onClick={() => act(() => api.officerAckToken(token, c.id))}>{detail.ack_at ? 'Acknowledged' : 'Acknowledge'}</button>
                          <input className={`${sel} flex-1`} placeholder="Resolution note (what was done)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} aria-label="Resolution note" />
                          <button type="button" disabled={busy} className="btn-primary text-sm" onClick={() => act(() => api.officerResolveToken(token, c.id, note))}>Resolve</button>
                          <span className="inline-flex gap-1" title="Demo only: move this complaint's clock forward">
                            <Clock size={16} className="text-ink/40 self-center" />
                            {[1, 3, 7].map((d) => <button key={d} type="button" disabled={busy} className="chip !min-h-[36px] !px-3" onClick={() => act(() => api.advanceComplaint(c.id, d))}>+{d}d</button>)}
                          </span>
                        </div>
                      ) : <p className="text-sm text-ink/60">Resolved{detail.resolution_note ? `: ${detail.resolution_note}` : ''}. {detail.verified === 1 ? 'The resident confirmed it is fixed.' : 'Waiting for the resident to confirm.'}</p>}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
