// DemoControls: simulated time for the OPEN complaint only (never changes other people's complaints).
import { useState } from 'react';
import { ChevronDown, ChevronUp, Clock } from 'lucide-react';
import api from '@/api/client';

export default function DemoControls({ complaintId, onUpdated, onToast }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const act = async (fn) => {
    setBusy(true);
    try { onUpdated(await fn()); } catch { onToast('Could not update the demo. Please try again.'); } finally { setBusy(false); }
  };
  const advance = (days) => act(() => api.advanceComplaint(complaintId, days));
  const resolve = () => act(async () => { await api.resolveComplaint(complaintId, 'en'); return api.getComplaint(complaintId, 'en'); });

  return (
    <div className="card overflow-hidden">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="w-full flex items-center justify-between px-5 py-3.5 min-h-[48px] text-sm font-semibold text-ink/70 hover:text-accent-dark transition-colors">
        <span className="flex items-center gap-2"><Clock size={16} /> Demo controls</span>
        {open ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
      </button>
      {open && (
        <div className="px-5 pb-5 space-y-3">
          {complaintId ? (
            <>
              <p className="text-xs text-ink/55">Simulated time for <span className="font-bold">{complaintId}</span> only. Other complaints are not affected.</p>
              <div className="flex flex-wrap gap-2">
                {[1, 3, 7].map((d) => <button key={d} type="button" className="chip" disabled={busy} onClick={() => advance(d)}>+{d} day{d > 1 ? 's' : ''}</button>)}
                <button type="button" className="chip" disabled={busy} onClick={resolve}>Simulate officer resolves</button>
              </div>
            </>
          ) : <p className="text-sm text-ink/55">Open a complaint (file one or pick it from My complaints) to simulate time passing for it.</p>}
        </div>
      )}
    </div>
  );
}
