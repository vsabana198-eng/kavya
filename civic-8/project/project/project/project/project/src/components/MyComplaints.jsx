// MyComplaints: list of this device's complaint IDs (localStorage) with status badges.
import { useEffect, useState } from 'react';
import { ClipboardList, ChevronRight, Clock } from 'lucide-react';
import { getComplaints } from '@/api/client';
import { makeT, friendlyDate } from '@/i18n';
import { StatusBadge } from './OfficerLadder';

export default function MyComplaints({ ids, lang, onOpen, queuedCount = 0 }) {
  const t = makeT(lang);
  const [complaints, setComplaints] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!ids.length) {
      setComplaints([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    getComplaints(ids, lang)
      .then((res) => { if (!cancelled) setComplaints(res.complaints || []); })
      .catch(() => { if (!cancelled) setComplaints([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids.join(',')]);

  return (
    <section className="card p-5 sm:p-6" aria-label={t('myComplaints')}>
      <h3 className="flex items-center gap-2 text-lg font-bold mb-4">
        <ClipboardList size={20} className="text-accent" /> {t('myComplaints')}
        {ids.length > 0 && <span className="text-sm font-semibold text-ink/40">({ids.length})</span>}
        {queuedCount > 0 && (
          <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-warn-wash border border-warn/40 px-2.5 py-0.5 text-xs font-bold text-warn" title={t('waitingToSend')}>
            <Clock size={12} /> {queuedCount} {t('waitingShort')}
          </span>
        )}
      </h3>

      {ids.length === 0 ? (
        <p className="text-ink/55 text-[15px]">{t('emptyComplaints')}</p>
      ) : loading ? (
        <p className="text-ink/50 text-sm">{t('loading')}</p>
      ) : (
        <ul className="divide-y divide-ink/10">
          {complaints.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => onOpen(c.id)}
                className="w-full flex items-center justify-between gap-3 py-3.5 px-1 min-h-[56px] text-left hover:bg-accent-wash/50 rounded-xl px-3 transition-colors duration-150"
              >
                <div className="min-w-0">
                  <div className="font-bold text-ink">{c.id}</div>
                  <div className="text-sm text-ink/60 truncate">
                    {t(`category${c.category}`)} · {c.location_text} · {friendlyDate(c.created_at, lang)}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <StatusBadge status={c.status} overdue={c.overdue} lang={lang} />
                  <ChevronRight size={18} className="text-ink/40" />
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
