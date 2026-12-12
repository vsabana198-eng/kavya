// CivicLadder — voice-first civic complaint app for Chennai.
// One screen, one obvious action: Speak -> Confirm -> Track.
import { useState, useEffect, useRef, useCallback } from 'react';
import { ListOrdered as LadderIcon, Keyboard, Headphones, Square, Volume2, Mic, Loader2, BarChart3, ShieldCheck } from 'lucide-react';

import MicOrb from '@/components/MicOrb';
import StepIndicator from '@/components/StepIndicator';
import ConfirmCard from '@/components/ConfirmCard';
import SuccessCard from '@/components/SuccessCard';
import StatusView from '@/components/StatusView';
import MyComplaints from '@/components/MyComplaints';
import DemoControls from '@/components/DemoControls';
import Toast from '@/components/Toast';
import PendingCard from '@/components/PendingCard';

import voiceAdapter from '@/voice/voiceAdapter';
import { startHandsFree } from '@/voice/handsFree';
import api from '@/api/client';
import { makeT, spellId } from '@/i18n';
import { createQueue } from '@/offline/queue';
import { createConnection } from '@/api/connection';
import type { Complaint, Draft, QueueAction } from '@/types';

const LANGS = ['en', 'ta'];
const MY_IDS_KEY = 'civicladder.myIds';

type View =
  | { name: 'speak' }
  | { name: 'confirm'; draft: Draft }
  | { name: 'success'; complaint: Complaint }
  | { name: 'status'; id: string; initialComplaint?: Complaint };

// Multi-issue: a pending follow-up draft ("you also mentioned garbage") pre-filled with
// the same location, offered after the first complaint is registered.
interface FollowUp { category: string; locationText: string; city: string; severity: string; }

// Errors from the API client carry a code (and sometimes extra fields).
interface ApiErrorLike { code?: string; existingId?: string; }
const asApiError = (e: unknown): ApiErrorLike => (e && typeof e === 'object' ? e as ApiErrorLike : {});

export default function App() {
  const [lang, setLangState] = useState(() => {
    try { const v = localStorage.getItem('civicladder.lang'); return v === 'ta' ? 'ta' : 'en'; } catch { return 'en'; }
  });
  const setLang = useCallback((l: string) => {
    setLangState(l);
    try { localStorage.setItem('civicladder.lang', l); } catch { /* storage unavailable */ }
    voiceAdapter.stop();
    if (hfRef.current) { hfRef.current.stop(); hfRef.current = null; setHfActive(false); setHfPhase(null); }
  }, []);
  const [tamilVoice, setTamilVoice] = useState(true);
  useEffect(() => {
    const check = () => setTamilVoice(voiceAdapter.hasVoice('ta'));
    check();
    return voiceAdapter.onVoicesChanged(check);
  }, []);
  const t = makeT(lang);

  const [supported, setSupported] = useState(true);
  const [micError, setMicError] = useState<string | null>(null); // 'denied' | 'no-speech' | 'network' | ...
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [showTyped, setShowTyped] = useState(false);
  const [typedText, setTypedText] = useState('');

  const [view, setView] = useState<View>({ name: 'speak' });
  const [statusReply, setStatusReply] = useState<{ spoken: string; display: string } | null>(null);
  const [myIds, setMyIds] = useState(() => {
    try {
      const v = JSON.parse(localStorage.getItem(MY_IDS_KEY) || '[]');
      return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && /^CL-\d+$/.test(x)) : [];
    } catch { return []; }
  });
  const [pending, setPending] = useState<{ id: string }[]>([]); // resolved by an officer, awaiting 'was it fixed?'
  const [hfActive, setHfActive] = useState(false);
  const [hfPhase, setHfPhase] = useState<string | null>(null);
  const [hfLog, setHfLog] = useState<{ role: string; text: string }[]>([]);
  const [hfHeard, setHfHeard] = useState('');
  const [backendOk, setBackendOk] = useState<boolean | null>(null); // null = checking
  const [queueCount, setQueueCount] = useState(0);
  const [netState, setNetState] = useState<'online' | 'waking' | 'offline'>('online');
  const [wakingIn, setWakingIn] = useState(0);
  const [newVersionReady, setNewVersionReady] = useState(false);
  const [refreshWorker, setRefreshWorker] = useState<(() => void) | null>(null);
  const [followUp, setFollowUp] = useState<FollowUp | null>(null);

  const stopListenRef = useRef<(() => void) | null>(null);
  const hfRef = useRef<{ stop: () => void } | null>(null);
  const hfStartRef = useRef<number | null>(null);
  // How this complaint is being filed + when it started, for the real time-to-file metric.
  const filingRef = useRef<{ mode: string | null; startedAt: number | null }>({ mode: null, startedAt: null });
  // Request id for the complaint currently being filed; reused across retries.
  const pendingReqRef = useRef<string | null>(null);

  const showToast = useCallback((msg: string) => setToast(msg), []);

  const addMyId = useCallback((id: string) => {
    setMyIds((prev) => {
      const next = [id, ...prev.filter((x) => x !== id)].slice(0, 50);
      try { localStorage.setItem(MY_IDS_KEY, JSON.stringify(next)); } catch { /* storage full */ }
      return next;
    });
  }, []);

  const checkBackend = useCallback(() => {
    setBackendOk(null);
    api.health().then(() => setBackendOk(true)).catch(() => setBackendOk(false));
  }, []);

  useEffect(() => {
    setSupported(voiceAdapter.isSupported() && voiceAdapter.recognitionSupported());
    checkBackend();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- offline queue + connection ----------

  const queueRef = useRef<ReturnType<typeof createQueue> | null>(null);
  const flushTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const syncQueueCount = useCallback(() => {
    try { setQueueCount(queueRef.current ? queueRef.current.count() : 0); } catch { /* ignore */ }
  }, []);

  const flushQueue = useCallback(async () => {
    const q = queueRef.current;
    if (!q || !q.count()) return;
    const res = await q.flush(async (action: QueueAction) => {
      if (action.type === 'create') {
        const c = await api.createComplaint(action.payload, action.lang) as Complaint;
        addMyId(c.id);
        showToast(t('queuedSent', { id: c.id }));
      } else if (action.type === 'support') {
        await api.supportComplaint(action.payload.id as string, action.payload.clientId as string);
      } else if (action.type === 'verify') {
        await api.verifyComplaint(action.payload.id as string, action.payload.fixed as boolean);
      } else {
        const err: ApiErrorLike = Object.assign(new Error('BAD_ACTION'), { code: 'BAD_ACTION' }); throw err;
      }
    });
    syncQueueCount();
    if (res.removed.some((r: { id: string; error?: string }) => r.error)) {
      showToast(t('queuedProblem'));
    }
  }, [addMyId, showToast, t, syncQueueCount]);

  const netStateRef = useRef<string>('online');
  useEffect(() => { netStateRef.current = netState; }, [netState]);

  useEffect(() => {
    const q = createQueue();
    queueRef.current = q;
    syncQueueCount();

    const conn = createConnection({
      healthCheck: () => api.health(),
      onState: (s: 'online' | 'waking' | 'offline') => {
        setNetState(s);
        setWakingIn(s === 'waking' ? conn.secondsUntilRetry() : 0);
        setBackendOk(s === 'offline' ? false : null);
      },
    });
    conn.start();
    const wakeTick = setInterval(() => { if (netStateRef.current === 'waking') setWakingIn(conn.secondsUntilRetry()); }, 1000);

    const tryFlush = () => { if (navigator.onLine) flushQueue(); };
    const offOnline = conn.onOnline(tryFlush);
    window.addEventListener('online', tryFlush);
    flushTimerRef.current = setInterval(tryFlush, 15000);
    tryFlush(); // flush on start if there is anything queued and we are reachable

    // "New version, tap to refresh" from the service worker.
    const onSwUpdate = () => { setNewVersionReady(true); setRefreshWorker(() => () => window.location.reload()); };
    window.addEventListener('civicladder:sw-update', onSwUpdate);

    return () => {
      offOnline();
      conn.stop();
      window.removeEventListener('online', tryFlush);
      window.removeEventListener('civicladder:sw-update', onSwUpdate);
      clearInterval(wakeTick);
      if (flushTimerRef.current) clearInterval(flushTimerRef.current);
    };
  }, [flushQueue, syncQueueCount]);

  const enqueueAction = useCallback((type: string, payload: Record<string, unknown>, reqId: string | null) => {
    const q = queueRef.current;
    if (!q) return;
    try {
      q.enqueue({ type, payload, lang, request_id: reqId });
      syncQueueCount();
      const msg = t('queuedSaved');
      voiceAdapter.speak(msg, lang);
      showToast(msg);
    } catch (e) {
      if (e && (e as ApiErrorLike).code === 'QUEUE_FULL') showToast(t('queueFull'));
      else showToast(t('networkError'));
    }
  }, [lang, showToast, t, syncQueueCount]);

  // Map API errors to a friendly, accurate message (and flag a dead backend).
  const failMessage = useCallback((e: unknown) => {
    const code = asApiError(e)?.code;
    if (code === 'BACKEND_UNAVAILABLE' || code === 'NETWORK_ERROR' || code === 'TIMEOUT') setBackendOk(false);
    if (code === 'BACKEND_UNAVAILABLE') return t('backendUnavailable');
    if (code === 'TIMEOUT') return t('serverSlow');
    if (code === 'BAD_LOCATION') return t('locationMissing');
    return t('networkError');
  }, [t]);

  // ---------- the shared pipeline (voice and typed both end here) ----------

  const runPipeline = useCallback(async (text: string, alternatives: string[] = []) => {
    setBusy(true);
    setTranscript(text);
    try {
      const res = await api.interpret(text, lang, myIds, alternatives);
      if (res.intent === 'file' && res.draft) {
        voiceAdapter.speak(t('confirmTitle'), lang);
        api.logEvent('draft_shown', res.draft.confidence < 0.7 ? 'voice' : filingRef.current.mode, { category: res.draft.category, confidence: res.draft.confidence });
        setView({ name: 'confirm', draft: { ...res.draft, rawText: res.draft.heardAs && alternatives.length ? alternatives[res.draft.usedAlternativeIndex ?? 0] || text : text } });
      } else if (res.intent === 'status') {
        if (res.needId) {
          voiceAdapter.speak(t('askForId'), lang);
          setStatusReply({ spoken: t('askForId'), display: t('askForId') });
        } else if (res.notFound) {
          voiceAdapter.speak(t('notFound'), lang);
          setStatusReply({ spoken: t('notFound'), display: t('notFound') });
        } else if (res.complaint) {
          voiceAdapter.speak(res.spokenReply, lang);
          setStatusReply({ spoken: res.spokenReply, display: res.displayReply });
          setView({ name: 'status', id: res.complaint.id, initialComplaint: res.complaint });
        }
      } else {
        const msg = res.spokenReply || t('unknownReply');
        voiceAdapter.speak(msg, lang);
        setStatusReply({ spoken: msg, display: res.displayReply || msg });
      }
    } catch (e) {
      showToast(failMessage(e));
    } finally {
      setBusy(false);
    }
  }, [lang, myIds, t, showToast, failMessage]);

  // ---------- voice ----------

  const startListening = useCallback(() => {
    if (!supported) return;
    setMicError(null);
    setTranscript('');
    setStatusReply(null);
    filingRef.current = { mode: 'voice', startedAt: Date.now() };
    setListening(true);
    stopListenRef.current = voiceAdapter.listen({
      lang,
      onInterim: (text: string) => setTranscript(text),
      onFinal: (text: string, alternatives: string[]) => {
        setListening(false);
        runPipeline(text, alternatives || []);
      },
      onError: (err: string) => {
        setListening(false);
        api.logEvent('voice_error', 'voice', { error: err });
        if (err === 'not-allowed' || err === 'service-not-allowed') setMicError('denied');
        else if (err === 'no-speech') { setMicError('no-speech'); showToast(t('noSpeech')); }
        else if (err === 'network') showToast(t('networkError'));
        else if (err === 'aborted') { /* user stopped */ }
        else showToast(t('noSpeech'));
      },
    });
  }, [supported, lang, runPipeline, showToast, t]);

  const stopListening = useCallback(() => {
    if (stopListenRef.current) stopListenRef.current();
    stopListenRef.current = null;
    setListening(false);
  }, []);

  useEffect(() => () => { if (stopListenRef.current) stopListenRef.current(); if (hfRef.current) hfRef.current.stop(); voiceAdapter.stop(); }, []);

  // ---------- hands-free ----------

  const stopHandsFree = useCallback(() => {
    if (hfRef.current) { hfRef.current.stop(); hfRef.current = null; }
    setHfActive(false); setHfPhase(null); setHfHeard('');
  }, []);

  const myIdsRef = useRef<string[]>([]);
  useEffect(() => { myIdsRef.current = myIds; }, [myIds]);

  const startHF = useCallback(() => {
    const taOk = lang === 'ta' ? tamilVoice && voiceAdapter.recognitionSupported() : supported;
    if (!taOk || hfRef.current) return;
    stopListening();
    setHfLog([]); setHfHeard(''); setHfActive(true); setView({ name: 'speak' }); hfStartRef.current = null;
    hfRef.current = startHandsFree({
      lang,
      getIds: () => myIdsRef.current,
      onPhase: setHfPhase,
      onInterim: (t: string) => { if (!hfStartRef.current) hfStartRef.current = Date.now(); setHfHeard(t); },
      onLog: (role: string, text: string) => setHfLog((l) => [...l.slice(-3), { role, text }]),
      onDraft: (d: Draft | null) => {
        if (d) setView({ name: 'confirm', draft: d });
        else setView((v) => (v.name === 'confirm' ? { name: 'speak' } : v));
      },
      register: async (d: Draft) => {
        const started = hfStartRef.current;
        const c = await api.createComplaint({ category: d.category, location_text: d.locationText, city: d.city || 'Chennai', severity: d.severity, original_text: d.rawText || d.heardAs || d.locationText, input_mode: 'handsfree', ...(started ? { time_to_file_ms: Date.now() - started } : {}) }, lang) as Complaint;
        hfStartRef.current = null;
        addMyId(c.id);
        setView({ name: 'success', complaint: c });
        return c;
      },
      onExit: () => { hfRef.current = null; setHfActive(false); setHfPhase(null); setHfHeard(''); },
    });
  }, [supported, lang, tamilVoice, stopListening, addMyId]);

  // Complaints an officer marked resolved that the resident has not confirmed yet.
  useEffect(() => {
    if (!myIds.length) { setPending([]); return undefined; }
    let alive = true;
    const f = () => api.getComplaints(myIds.slice(0, 20), lang)
      .then((r: { complaints?: Complaint[] }) => { if (alive) setPending((r.complaints || []).filter((c: Complaint) => c.status === 'RESOLVED' && c.verified === null)); })
      .catch(() => {});
    f();
    const timer = setInterval(f, 15000);
    return () => { alive = false; clearInterval(timer); };
  }, [myIds, lang, view.name]);

  const supportDuplicate = useCallback(async (id: string) => {
    try {
      const r = await api.supportComplaint(id, api.clientId());
      showToast(r.alreadySupported ? `You already added your voice to ${id}.` : `Added your voice to ${id}. It now has higher priority.`);
      voiceAdapter.speak(r.alreadySupported ? 'You already supported that complaint.' : 'Done. I added your voice to the existing complaint.', lang);
      setView({ name: 'status', id, initialComplaint: r as Complaint });
    } catch (e) { showToast(failMessage(e)); }
  }, [lang, showToast, failMessage]);

  // ---------- registration ----------

  const friendlyDeadline = useCallback((iso: string) =>
    new Date(iso).toLocaleString(lang === 'ta' ? 'ta-IN' : 'en-IN', {
      weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true,
    }), [lang]);

  const registerComplaint = useCallback(async (payload: Record<string, unknown>) => {
    setBusy(true);
    try {
      const f = filingRef.current;
      api.logEvent('confirmed', f.mode || 'typed', { category: payload.category });
      const meta = f.mode ? { input_mode: f.mode, ...(f.startedAt ? { time_to_file_ms: Date.now() - f.startedAt } : {}) } : {};
      // One request_id per filing attempt: every retry (auto or manual, online or from the
      // offline queue) reuses it, so the server replays instead of creating a duplicate.
      const reqId = pendingReqRef.current || api.newRequestId();
      pendingReqRef.current = reqId;
      let complaint: Complaint | null;
      try {
        complaint = await api.createComplaint({ ...payload, ...meta, request_id: reqId }, lang) as Complaint;
    } catch (e) {
      const code = asApiError(e)?.code;
      const transient = code === 'NETWORK_ERROR' || code === 'TIMEOUT' || code === 'BACKEND_UNAVAILABLE';
        if (!transient) throw e;
        enqueueAction('create', { ...payload, ...meta, request_id: reqId }, reqId);
        filingRef.current = { mode: null, startedAt: null };
        resetToSpeak();
        return;
      }
      pendingReqRef.current = null;
      filingRef.current = { mode: null, startedAt: null };
      if (!complaint || !complaint.id) throw Object.assign(new Error('BACKEND_UNAVAILABLE'), { code: 'BACKEND_UNAVAILABLE' });
      addMyId(complaint.id);
      if (complaint.replay) {
        showToast(t('alreadyRegistered', { id: complaint.id }));
      }
      const spoken = t('registeredSpoken', { id: spellId(complaint.id, lang), date: friendlyDeadline(complaint.level_deadline) });
      voiceAdapter.speak(spoken, lang);
      // Multi-issue: remember the extra categories mentioned, with the same location,
      // so the success card can offer "file the garbage problem too?".
      const also = (view.name === 'confirm' ? view.draft.also : []) || [];
      if (also.length && payload.location_text) {
        setFollowUp({ category: also[0], locationText: String(payload.location_text), city: String(payload.city || 'Chennai'), severity: String(payload.severity || 'MEDIUM') });
      }
      setView({ name: 'success', complaint });
    } catch (e) {
      // Spam guards: point the user at the complaint they already filed.
      const err = asApiError(e);
      if (err?.code === 'ALREADY_FILED' && err?.existingId) {
        const id = err.existingId;
        showToast(t('alreadyFiledMsg', { id }));
        addMyId(id);
        try {
          const c = await api.getComplaint(id, lang) as Complaint;
          setView({ name: 'status', id, initialComplaint: c });
        } catch { setView({ name: 'status', id, initialComplaint: undefined }); }
        return;
      }
      if (err?.code === 'FILING_LIMIT') { showToast(t('filingLimit')); return; }
      showToast(failMessage(e));
    } finally {
      setBusy(false);
    }
  }, [lang, addMyId, showToast, t, failMessage, enqueueAction, friendlyDeadline, view.name]);

  const resetToSpeak = () => {
    setView({ name: 'speak' });
    setTranscript('');
    setStatusReply(null);
  };

  // A confirmed view abandoned without filing counts as a cancel for field accuracy.
  const cancelDraft = useCallback(() => {
    api.logEvent('cancelled', filingRef.current.mode || 'typed');
    filingRef.current = { mode: null, startedAt: null };
    resetToSpeak();
  }, []);

  const currentStep = view.name === 'speak' ? 1 : view.name === 'confirm' ? 2 : 3;

  return (
    <div className="min-h-screen flex flex-col">
      <Header lang={lang} setLang={setLang} t={t} />

      <main className="flex-1 w-full max-w-2xl mx-auto px-4 pb-16">
        <div className="sticky top-0 z-10 bg-cream/90 backdrop-blur py-3 -mx-4 px-4">
          <StepIndicator step={currentStep} lang={lang} />
        </div>

        <StatusChip state={netState} seconds={wakingIn} t={t} />

        {newVersionReady && refreshWorker && (
          <button type="button" onClick={refreshWorker} className="mb-4 w-full rounded-2xl bg-accent text-white px-4 py-3 text-sm font-bold animate-fade-up">
            {t('newVersion')}
          </button>
        )}

        {queueCount > 0 && (
          <PendingCard
            count={queueCount}
            label={t('waitingToSend')}
            sendNowLabel={t('sendNow')}
            onSendNow={flushQueue}
            onOpen={() => setView({ name: 'speak' })}
          />
        )}

        {hfActive && (
          <div className="mb-4 card p-4 border-2 border-accent/40 animate-fade-up" role="status" aria-live="polite">
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 font-bold text-accent-dark">
                {hfPhase === 'listening' ? <Mic size={18} className="animate-pulse" /> : hfPhase === 'speaking' ? <Volume2 size={18} /> : <Loader2 size={18} className="animate-spin" />}
                Hands-free: {hfPhase === 'listening' ? 'listening, speak now' : hfPhase === 'speaking' ? 'speaking' : 'thinking'}
              </span>
              <button type="button" onClick={stopHandsFree} className="btn-secondary !min-h-[40px] text-sm inline-flex items-center gap-1.5"><Square size={14} /> Stop</button>
            </div>
            {hfHeard && hfPhase === 'listening' && <p className="text-sm italic text-ink/70 mt-2">“{hfHeard}”</p>}
            {hfLog.length > 0 && <p className="text-sm text-ink/75 mt-2">{hfLog[hfLog.length - 1].role === 'app' ? hfLog[hfLog.length - 1].text : ''}</p>}
          </div>
        )}

        {pending.length > 0 && view.name !== 'status' && (
          <button type="button" onClick={() => setView({ name: 'status', id: pending[0].id, initialComplaint: undefined })} className="mb-4 w-full text-left rounded-2xl bg-accent-wash border border-accent/40 px-4 py-3 text-sm font-semibold text-accent-dark">
            {pending[0].id} was marked resolved. Was it fixed? Tap to answer{pending.length > 1 ? ` (${pending.length} waiting)` : ''}.
          </button>
        )}

        {backendOk === false && (
          <div className="mb-4 rounded-2xl bg-warn-wash border border-warn/30 text-warn px-4 py-3 text-sm font-semibold flex items-center justify-between gap-3" role="alert">
            <span>{t('backendUnavailable')}</span>
            <button type="button" onClick={checkBackend} className="underline underline-offset-4 shrink-0">{t('retry')}</button>
          </div>
        )}

        {lang === 'ta' && !tamilVoice && (
          <div className="mb-4 rounded-2xl bg-warn-wash border border-warn/30 text-warn px-4 py-3 text-sm font-semibold" role="status">
            {t('noTamilVoice')}
          </div>
        )}

        {/* voice support banner */}
        {!supported && (
          <div className="mb-4 rounded-2xl bg-warn-wash border border-warn/30 text-warn px-4 py-3 text-sm font-semibold" role="alert">
            {t('voiceUnsupported')}
          </div>
        )}
        {micError === 'denied' && (
          <div className="mb-4 rounded-2xl bg-danger-wash border border-danger/30 text-danger px-4 py-3 text-sm font-semibold" role="alert">
            {t('micDenied')}
          </div>
        )}

        {view.name === 'speak' && (
          <section className="animate-fade-up">
            <MicOrb
              listening={listening}
              onClick={listening ? stopListening : startListening}
              lang={lang}
              disabled={busy}
            />

            <div className="mt-4 min-h-[56px] text-center px-4" aria-live="polite">
              {transcript ? (
                <p className="text-[15px] text-ink/80 italic">“{transcript}”</p>
              ) : (
                <p className="text-sm text-ink/45">{t('transcriptPlaceholder')}</p>
              )}
            </div>

            <div className="mt-5 text-center">
              <button type="button" onClick={startHF} disabled={!supported || (lang === 'ta' && !tamilVoice) || busy || hfActive} className="btn-secondary inline-flex items-center gap-2">
                <Headphones size={18} /> Hands-free mode
              </button>
              <p className="text-xs text-ink/50 mt-2">{lang === 'ta' && !tamilVoice ? t('hf.taUnavailable') : lang === 'ta' ? 'Hands-free தமிழில் இயங்குகிறது.' : 'Talk to it like a call: it reads back, you say confirm or what to change.'}</p>
            </div>

            <div className="mt-5 text-center">
              <div className="text-xs font-semibold uppercase tracking-widest text-ink/45 mb-2.5">{t('tryThese')}</div>
              <div className="flex flex-col sm:flex-row sm:flex-wrap justify-center gap-2">
                {[t('example1'), t('example2'), t('example3')].map((ex) => (
                  <button key={ex} type="button" className="chip" disabled={busy} onClick={() => { filingRef.current = { mode: null, startedAt: null }; runPipeline(ex); }}>
                    “{ex}”
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-6 text-center">
              <button type="button" className="inline-flex items-center gap-1.5 text-accent-dark font-semibold underline underline-offset-4 min-h-[44px] hover:text-accent" onClick={() => setShowTyped((s) => !s)}>
                <Keyboard size={17} /> {t('typeInstead')}
              </button>
              {showTyped && (
                <form
                  className="mt-3 flex gap-2 max-w-md mx-auto animate-fade-up"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (typedText.trim() && !busy) { runPipeline(typedText.trim()); setTypedText(''); }
                  }}
                >
                  <input
                    type="text"
                    value={typedText}
                    onChange={(e) => { if (e.target.value && !typedText) filingRef.current = { mode: 'typed', startedAt: Date.now() }; setTypedText(e.target.value); }}
                    placeholder={t('typePlaceholder')}
                    aria-label={t('typeInstead')}
                    className="flex-1 rounded-2xl border border-ink/15 bg-white px-4 py-3 text-base min-h-[48px] focus:border-accent"
                  />
                  <button type="submit" disabled={busy || !typedText.trim()} className="btn-primary">{t('submitTyped')}</button>
                </form>
              )}
            </div>

            {statusReply && (
              <div className="mt-6 card p-5 text-center animate-fade-up" aria-live="polite">
                <p className="text-[15px] text-ink/80">{statusReply.display}</p>
              </div>
            )}
          </section>
        )}

        {view.name === 'confirm' && (
          <section className="mt-4">
            <ConfirmCard
              key={`${view.draft.category}|${view.draft.locationText}|${view.draft.severity}|${(view.draft.duplicates || []).length}`}
              draft={view.draft}
              onConfirm={(p: Record<string, unknown>) => { if (hfRef.current) stopHandsFree(); return registerComplaint(p); }}
              onFiled={(fields: string[]) => api.logEvent('draft_corrected', filingRef.current.mode || 'typed', { fields: fields.join(',') })}
              onSupport={supportDuplicate}
              onSpeakAgain={cancelDraft}
              busy={busy || backendOk === false}
              lang={lang}
            />
          </section>
        )}

        {view.name === 'success' && (
          <section className="mt-4">
            <SuccessCard complaint={view.complaint} lang={lang} />
            {followUp && (
              <div className="mt-4 card p-5 border-2 border-accent/40 animate-fade-up" role="status">
                <p className="text-sm font-semibold mb-3">{t('followUpAsk', { category: t(`category${followUp.category}`) })}</p>
                <div className="flex flex-col sm:flex-row gap-3">
                  <button
                    type="button"
                    className="btn-primary flex-1"
                    disabled={busy}
                    onClick={() => {
                      const fu = followUp; setFollowUp(null);
                      filingRef.current = { mode: null, startedAt: null };
                      setView({ name: 'confirm', draft: { intent: 'file', category: fu.category, locationText: fu.locationText, city: fu.city, severity: fu.severity, confidence: 1, needsLocation: false, duplicates: [], also: [], rawText: '' } as unknown as Draft });
                    }}
                  >
                    {t('followUpYes')}
                  </button>
                  <button type="button" className="btn-secondary flex-1" onClick={() => setFollowUp(null)}>{t('followUpNo')}</button>
                </div>
              </div>
            )}
            <div className="mt-5 text-center">
              <button type="button" onClick={resetToSpeak} className="btn-secondary">{t('tapAndSpeak')}</button>
            </div>
          </section>
        )}

        {view.name === 'status' && (
          <section className="mt-4">
            <StatusView
              complaintId={view.id}
              initialComplaint={view.initialComplaint}
              lang={lang}
              onBack={resetToSpeak}
              onToast={showToast}
            />
            {statusReply && (
              <div className="mt-5 card p-5 text-center" aria-live="polite">
                <p className="text-[15px] text-ink/80">{statusReply.display}</p>
              </div>
            )}
          </section>
        )}

        <div className="mt-8 space-y-4">
          <MyComplaints ids={myIds} lang={lang} queuedCount={queueCount} onOpen={(id: string) => { setStatusReply(null); setView({ name: 'status', id }); }} />
          <DemoControls
            complaintId={view.name === 'status' ? view.id : view.name === 'success' ? view.complaint.id : null}
            onUpdated={(c: Complaint) => setView((v) => (v.name === 'status' ? { ...v, initialComplaint: c } : v.name === 'success' ? { name: 'success', complaint: c } : v))}
            onToast={showToast}
          />
          <div className="flex justify-center gap-4 text-sm">
            <a href="/insights" className="inline-flex items-center gap-1.5 text-accent-dark font-semibold underline underline-offset-4"><BarChart3 size={15} /> Insights</a>
            <a href="/officer" className="inline-flex items-center gap-1.5 text-accent-dark font-semibold underline underline-offset-4"><ShieldCheck size={15} /> Officer console (simulated)</a>
          </div>
        </div>
      </main>

      <Toast toast={toast} onDone={() => setToast(null)} />
    </div>
  );
}

// Header status chip: online | waking (with retry countdown) | offline.
function StatusChip({ state, seconds, t }: { state: 'online' | 'waking' | 'offline'; seconds: number; t: (k: string, p?: Record<string, unknown>) => string }) {
  if (state === 'online') return null;
  const label = state === 'offline' ? t('youAreOffline') : t('serverWaking', { s: seconds || 5 });
  const cls = state === 'offline'
    ? 'bg-warn-wash border-warn/30 text-warn'
    : 'bg-ink/5 border-ink/15 text-ink/70';
  return (
    <div className={`mt-3 rounded-2xl border px-4 py-2.5 text-sm font-semibold text-center ${cls}`} role="status" aria-live="polite">
      {label}
    </div>
  );
}

// ---------- header ----------

function Header({ lang, setLang, t }: { lang: string; setLang: (l: string) => void; t: (k: string, p?: Record<string, unknown>) => string }) {
  return (
    <header className="w-full bg-white/70 backdrop-blur border-b border-ink/10">
      <div className="max-w-2xl mx-auto px-4 py-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-10 h-10 rounded-2xl bg-accent text-white flex items-center justify-center shrink-0" aria-hidden="true">
            <LadderIcon size={20} />
          </span>
          <div className="min-w-0">
            <h1 className="text-lg font-extrabold leading-tight truncate">{t('appName')}</h1>
            <p className="text-xs text-ink/55 leading-tight truncate">{t('tagline')}</p>
          </div>
        </div>
        <LanguageSelector lang={lang} setLang={setLang} t={t} />
      </div>
    </header>
  );
}

function LanguageSelector({ lang, setLang, t }: { lang: string; setLang: (l: string) => void; t: (k: string, p?: Record<string, unknown>) => string }) {
  return (
    <div
      className="flex rounded-full bg-ink/5 p-1 border border-ink/10 shrink-0"
      role="group"
      aria-label="Language"
    >
      {LANGS.map((l) => {
        const active = lang === l;
        const disabled = false; // Phase 2: Tamil enabled
        return (
          <button
            key={l}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            title={disabled ? t('langTaComingSoon') : undefined}
            onClick={() => !disabled && setLang(l)}
            className={[
              'px-3.5 py-1.5 rounded-full text-sm font-semibold transition-all duration-200 min-h-[36px]',
              active ? 'bg-accent text-white shadow-soft' : disabled ? 'text-ink/35 cursor-not-allowed' : 'text-ink/60 hover:text-accent-dark',
            ].join(' ')}
          >
            {l === 'en' ? t('langEn') : t('langTa')}
          </button>
        );
      })}
    </div>
  );
}
