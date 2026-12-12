// SuccessCard: huge complaint ID, friendly deadline, copy button, ladder.
import { useState } from 'react';
import { Copy, Check, PartyPopper, Timer } from 'lucide-react';
import OfficerLadder from './OfficerLadder';
import { friendlyDate, makeT } from '@/i18n';

export default function SuccessCard({ complaint, lang }) {
  const t = makeT(lang);
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(complaint.id);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard unavailable (e.g. http) — ignore
    }
  };

  return (
    <div className="animate-fade-up space-y-5">
      <div className="card p-6 sm:p-8 text-center" aria-live="polite">
        <div className="inline-flex items-center gap-2 bg-success-wash text-success rounded-full px-4 py-1.5 text-sm font-bold mb-4">
          <PartyPopper size={16} /> {t('registered')}
        </div>
        <div className="text-xs font-semibold uppercase tracking-widest text-ink/50">{t('complaintId')}</div>
        <div className="text-4xl sm:text-5xl font-extrabold text-accent-dark tracking-wide my-3">{complaint.id}</div>
        <div className="text-ink/70 text-[15px]">
          {t('expectedBy')} <span className="font-bold text-ink">{friendlyDate(complaint.level_deadline, lang)}</span>
        </div>
        {complaint.deadline_reason && (
          <div className="inline-flex items-center gap-1.5 mt-3 bg-warn-wash text-warn rounded-full px-3 py-1 text-xs font-bold" title="Deadline shortened for a high-priority location or strong resident support">
            <Timer size={13} /> Shortened: {complaint.deadline_reason}
          </div>
        )}
        <button type="button" onClick={copy} className="btn-secondary mt-5 inline-flex items-center gap-2 text-sm min-h-[44px]">
          {copied ? <Check size={17} /> : <Copy size={17} />}
          {copied ? t('copied') : t('copyId')}
        </button>
      </div>

      <OfficerLadder complaint={complaint} lang={lang} />
    </div>
  );
}
