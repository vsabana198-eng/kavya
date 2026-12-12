// StepIndicator: 1 Speak -> 2 Confirm -> 3 Track.
import { makeT } from '@/i18n';

export default function StepIndicator({ step, lang }) {
  const t = makeT(lang);
  const steps = [
    { n: 1, key: 'speak' },
    { n: 2, key: 'confirm' },
    { n: 3, key: 'track' },
  ];
  return (
    <div className="flex items-center justify-center gap-2 sm:gap-4" role="list" aria-label="Progress">
      {steps.map(({ n, key }, i) => {
        const active = step === n;
        const done = step > n;
        return (
          <div key={key} className="flex items-center gap-2 sm:gap-4">
            {i > 0 && <div className={`w-8 sm:w-14 h-px ${done ? 'bg-accent' : 'bg-ink/20'}`} />}
            <div
              role="listitem"
              className={[
                'flex items-center gap-2 rounded-full pl-1.5 pr-3.5 py-1.5 text-sm font-semibold transition-all duration-200',
                active ? 'bg-accent text-white shadow-soft' : done ? 'text-accent-dark bg-accent-wash' : 'text-ink/45 bg-white/60',
              ].join(' ')}
            >
              <span
                className={[
                  'w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold',
                  active ? 'bg-white/25 text-white' : done ? 'bg-accent text-white' : 'bg-ink/10 text-ink/50',
                ].join(' ')}
              >
                {n}
              </span>
              <span>{t(`steps.${key}`)}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
