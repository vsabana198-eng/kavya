// MicOrb: the large circular microphone button with pulsing ring and waveform.
import { Mic, Square } from 'lucide-react';
import { makeT } from '@/i18n';

export default function MicOrb({ listening, onClick, lang, disabled }) {
  const t = makeT(lang);
  return (
    <div className="flex flex-col items-center gap-5">
      <div className="relative flex items-center justify-center">
        {listening && (
          <>
            <span className="absolute w-[128px] h-[128px] rounded-full bg-accent/40 animate-pulse-ring" />
            <span className="absolute w-[128px] h-[128px] rounded-full bg-accent/25 animate-pulse-ring" style={{ animationDelay: '0.5s' }} />
          </>
        )}
        <button
          type="button"
          onClick={onClick}
          disabled={disabled}
          aria-label={listening ? t('tapToStop') : t('tapAndSpeak')}
          className={[
            'relative w-[128px] h-[128px] rounded-full flex flex-col items-center justify-center gap-1 transition-all duration-200',
            'shadow-lift active:scale-95 disabled:opacity-50',
            listening ? 'bg-danger text-white' : 'bg-accent text-white hover:bg-accent-dark',
          ].join(' ')}
        >
          {listening ? <Square size={30} fill="currentColor" /> : <Mic size={40} />}
        </button>
      </div>

      <div className="text-center min-h-[52px]">
        <div className={`text-lg font-bold ${listening ? 'text-accent-dark' : 'text-ink'}`}>
          {listening ? t('listening') : t('tapAndSpeak')}
        </div>
        {listening && (
          <div className="flex items-end justify-center gap-1 h-5 mt-1" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((i) => (
              <span
                key={i}
                className="w-1.5 h-5 rounded-full bg-accent animate-wave"
                style={{ animationDelay: `${i * 0.12}s` }}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
