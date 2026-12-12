// Connection manager: tracks online/offline/waking so the header can show one status chip.
// States:
//   online — navigator.onLine and /api/health answers
//   waking — server not answering yet; polling with backoff 5s -> 30s
//   offline — navigator.onLine is false

const POLL_MIN_MS = 5000;
const POLL_MAX_MS = 30000;

export function createConnection({ healthCheck, onState } = {}) {
  const check = healthCheck || (() => Promise.resolve());
  const notify = onState || (() => {});

  let state = typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'waking';
  let timer = null;
  let delay = POLL_MIN_MS;
  let stopped = false;
  let onlineHandlers = [];

  const setState = (s) => {
    if (state !== s) {
      state = s;
      notify(s);
    }
  };

  async function poll() {
    if (stopped) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setState('offline');
      delay = POLL_MIN_MS;
      timer = setTimeout(poll, delay);
      return;
    }
    try {
      await check();
      delay = POLL_MIN_MS;
      if (state !== 'online') {
        const wasDown = state === 'waking' || state === 'offline';
        setState('online');
        if (wasDown) onlineHandlers.forEach((f) => { try { f(); } catch { /* ignore */ } });
      }
    } catch {
      setState('waking');
      delay = Math.min(delay * 1.5, POLL_MAX_MS);
    }
    if (!stopped) timer = setTimeout(poll, delay);
  }

  return {
    start() {
      stopped = false;
      if (typeof window !== 'undefined') {
        window.addEventListener('online', poll);
        window.addEventListener('offline', () => setState('offline'));
      }
      poll();
    },
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
    state() {
      return state;
    },
    secondsUntilRetry() {
      return Math.max(1, Math.round(delay / 1000));
    },
    onOnline(f) {
      onlineHandlers.push(f);
      return () => { onlineHandlers = onlineHandlers.filter((x) => x !== f); };
    },
  };
}

export default createConnection;
