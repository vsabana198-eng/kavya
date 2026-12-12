// "Was it fixed?" — shown when an officer marks a complaint resolved. Answer by tap or by voice.
import { useState } from 'react';
import { CheckCircle2, XCircle, Mic } from 'lucide-react';
import voiceAdapter from '@/voice/voiceAdapter';
import api from '@/api/client';

export default function VerifyCard({ complaint, onUpdated, onToast }) {
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  if (!complaint || complaint.status !== 'RESOLVED' || complaint.verified !== null) return null;

  const send = async (fixed) => {
    setBusy(true);
    try {
      const updated = await api.verifyComplaint(complaint.id, fixed);
      voiceAdapter.speak(fixed ? 'Thank you. Marked fixed and closed.' : 'Sorry about that. I have reopened it and reset the deadline.', 'en');
      onUpdated(updated);
    } catch { onToast('Could not save your answer. Please try again.'); }
    finally { setBusy(false); }
  };

  const byVoice = async () => {
    await voiceAdapter.speakAsync('Was it fixed? Say yes or no.', 'en');
    setListening(true);
    voiceAdapter.listen({
      lang: 'en',
      onFinal: async (text, alts) => {
        setListening(false);
        try {
          const r = await api.interpret(text, 'en', [], alts, { state: 'verify' });
          if (r.command?.type === 'fixed') send(r.command.value);
          else onToast('I did not catch that. Please tap Yes or No.');
        } catch { onToast('Could not reach the server. Please tap Yes or No.'); }
      },
      onError: () => { setListening(false); onToast('I did not hear you. Please tap Yes or No.'); },
    });
  };

  return (
    <div className="card p-6 border-2 border-accent/40 bg-accent-wash/60 animate-fade-up" role="region" aria-label="Was it fixed?">
      <h3 className="text-lg font-extrabold mb-1">Was it fixed?</h3>
      <p className="text-sm text-ink/70 mb-4">
        The officer marked this resolved{complaint.resolution_note ? <>: <span className="italic">“{complaint.resolution_note}”</span></> : '.'} Only you can confirm. If it is not fixed, we reopen it and restart the deadline.
      </p>
      <div className="flex flex-col sm:flex-row gap-3">
        <button type="button" disabled={busy} onClick={() => send(true)} className="btn-primary flex-1 inline-flex items-center justify-center gap-2"><CheckCircle2 size={18} /> Yes, it is fixed</button>
        <button type="button" disabled={busy} onClick={() => send(false)} className="btn-secondary flex-1 inline-flex items-center justify-center gap-2"><XCircle size={18} /> No, still a problem</button>
        <button type="button" disabled={busy || listening} onClick={byVoice} className="btn-secondary inline-flex items-center justify-center gap-2" aria-label="Answer by voice"><Mic size={18} /> {listening ? 'Listening…' : 'Answer by voice'}</button>
      </div>
    </div>
  );
}
