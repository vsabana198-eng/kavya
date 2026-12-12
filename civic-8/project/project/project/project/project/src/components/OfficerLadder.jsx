// Officer Ladder: the signature 4-rung vertical escalation visual.
import { Check, AlertTriangle } from 'lucide-react';
import { friendlyDate, countdown, makeT } from '@/i18n';

export default function OfficerLadder({ complaint, lang }) {
  const t = makeT(lang);
  const levels = [1, 2, 3, 4];
  const escalations = Array.isArray(complaint?.escalations) ? complaint.escalations : [];
  const resolved = complaint?.status === 'RESOLVED';
  const current = complaint?.current_level ?? 1;

  return (
    <div className="card p-5 sm:p-6" aria-label={t('officerLadder')}>
      <div className="flex items-center justify-between gap-3 mb-5">
        <h3 className="text-lg font-bold">{t('officerLadder')}</h3>
        <StatusBadge status={complaint.status} overdue={complaint.overdue} lang={lang} />
      </div>

      <div className="relative">
        {levels.slice().reverse().map((level) => {
          const isPassed = resolved || level < current;
          const isCurrent = !resolved && level === current;
          const esc = escalations.filter((e) => e.from_level === level);
          return (
            <div key={level} className="flex gap-4">
              {/* rail */}
              <div className="flex flex-col items-center">
                <div
                  className={[
                    'w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm border-2 transition-all duration-200 shrink-0',
                    isPassed ? 'bg-success-wash border-success text-success' :
                    isCurrent ? 'bg-accent text-white border-accent shadow-soft' :
                    'bg-white border-ink/15 text-ink/40',
                  ].join(' ')}
                  aria-current={isCurrent ? 'step' : undefined}
                >
                  {isPassed ? <Check size={18} strokeWidth={3} /> : `L${level}`}
                </div>
                {level !== 1 && <div className="w-0.5 flex-1 min-h-[26px] bg-ink/10" />}
              </div>
              {/* label */}
              <div className="pb-5 flex-1 min-w-0">
                <div className={`font-semibold ${isCurrent ? 'text-accent-dark' : isPassed ? 'text-ink' : 'text-ink/50'}`}>
                  {t(`level${level}`)}
                </div>
                <div className="text-sm text-ink/60">
                  {t('level')} {level} of 4
                </div>
                {isCurrent && !resolved && (
                  <div className="mt-2 text-sm">
                    {complaint.overdue ? (
                      <span className="inline-flex items-center gap-1.5 text-warn font-semibold">
                        <AlertTriangle size={15} /> {t('overdue')}
                      </span>
                    ) : (
                      <span className="text-accent-dark font-semibold">
                        {t('timeLeft')}: {countdown(complaint.msToDeadline ?? 0)}
                      </span>
                    )}
                    <span className="text-ink/60"> · {t('deadline')}: {friendlyDate(complaint.level_deadline, lang)}</span>
                  </div>
                )}
                {isPassed && esc.length > 0 && (
                  <div className="mt-1 text-xs text-ink/50">
                    {esc.map((e) => (
                      <div key={e.id}>{friendlyDate(e.occurred_at, lang)} — {t('deadlineMissed', { n: e.from_level })}</div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {escalations.length > 0 && (
        <div className="mt-2 pt-3 border-t border-ink/10 text-xs text-ink/60">
          {escalations.map((e) => (
            <div key={e.id} className="py-0.5">
              {t('escalatedFrom', { from: e.from_level, to: e.to_level })} · {friendlyDate(e.occurred_at, lang)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function StatusBadge({ status, overdue, lang }) {
  const t = makeT(lang);
  const base = 'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold';
  if (status === 'RESOLVED') return <span className={`${base} bg-success-wash text-success`}>{t('statusResolved')}</span>;
  if (overdue || status === 'ESCALATED') return <span className={`${base} bg-warn-wash text-warn`}>{t('statusEscalated')}</span>;
  return <span className={`${base} bg-accent-wash text-accent-dark`}>{t('statusOpen')}</span>;
}
