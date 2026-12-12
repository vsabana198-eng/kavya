// StatusView: full status for one complaint (used by voice status answers and My complaints).
import { useEffect, useState } from 'react';
import { ArrowLeft, Timer } from 'lucide-react';
import OfficerLadder from './OfficerLadder';
import { getComplaint } from '@/api/client';
import VerifyCard from './VerifyCard';
import Timeline from './Timeline';
import { makeT } from '@/i18n';

export default function StatusView({ complaintId, lang, onBack, initialComplaint, onToast = () => {} }) {
  const t = makeT(lang);
  const [complaint, setComplaint] = useState(initialComplaint || null);
  const [loading, setLoading] = useState(!initialComplaint);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    if (initialComplaint && initialComplaint.id === complaintId) {
      setComplaint(initialComplaint);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    getComplaint(complaintId, lang)
      .then((c) => { if (!cancelled) setComplaint(c); })
      .catch(() => { if (!cancelled) setError(true); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [complaintId, initialComplaint]);

  if (loading) return <div className="card p-8 text-center text-ink/60 animate-fade-up">{t('loading')}</div>;

  if (error || !complaint) {
    return (
      <div className="card p-8 text-center animate-fade-up" role="alert">
        <p className="text-ink/70 mb-4">{t('notFound')}</p>
        <button type="button" onClick={onBack} className="btn-secondary">{t('back')}</button>
      </div>
    );
  }

  return (
    <div className="animate-fade-up space-y-5">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-2 text-accent-dark font-semibold min-h-[44px] hover:text-accent">
        <ArrowLeft size={18} /> {t('back')}
      </button>
      <div className="card p-6 sm:p-8 text-center">
        <div className="text-xs font-semibold uppercase tracking-widest text-ink/50">{t('complaintId')}</div>
        <div className="text-3xl sm:text-4xl font-extrabold text-ink my-2">{complaint.id}</div>
        <div className="text-ink/70 text-[15px]">
          {t(`category${complaint.category}`)} · {complaint.location_text}
        </div>
        <div className="text-sm text-ink/60 mt-1">
          {t('deadline')}: <span className="font-semibold text-ink">{new Date(complaint.level_deadline).toLocaleString(lang === 'ta' ? 'ta-IN' : 'en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })}</span>
        </div>
        {complaint.deadline_reason && (
          <div className="inline-flex items-center gap-1.5 mt-3 mr-2 bg-warn-wash text-warn rounded-full px-3 py-1 text-xs font-bold" title="Deadline shortened for a high-priority location or strong resident support">
            <Timer size={13} /> Shortened: {complaint.deadline_reason}
          </div>
        )}
        {complaint.is_demo === 1 && <div className="inline-flex mt-3 mr-2 border border-ink/20 text-ink/55 rounded-full px-3 py-1 text-xs font-semibold">Sample data</div>}
        {complaint.support_count > 0 && <div className="inline-flex mt-3 mr-2 bg-accent-wash text-accent-dark rounded-full px-3 py-1 text-xs font-bold">{complaint.support_count + 1} people reported this</div>}
        {complaint.reopen_count > 0 && <div className="inline-flex mt-3 mr-2 bg-warn-wash text-warn rounded-full px-3 py-1 text-xs font-bold">Reopened ×{complaint.reopen_count}</div>}
        {complaint.status === 'RESOLVED' && (
          <div className="inline-flex mt-3 bg-success-wash text-success rounded-full px-4 py-1.5 text-sm font-bold">
            {t('statusResolved')}
          </div>
        )}
      </div>
      <VerifyCard complaint={complaint} onUpdated={setComplaint} onToast={onToast} />
      <OfficerLadder complaint={complaint} lang={lang} />
      <Timeline events={complaint.events} />
    </div>
  );
}
