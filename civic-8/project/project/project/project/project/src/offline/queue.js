// Offline action queue: a pure module with injectable storage so it can be unit-tested
// without a browser. Default storage is guarded localStorage.
//
// An action looks like:
//   { id, type: 'create' | 'support' | 'verify', payload, lang, request_id, queuedAt, attempts }
//
// Flush is strictly in order. Network errors / timeouts / 5xx / 429 stop the flush and
// keep the rest; permanent errors (400/404/409) remove the item and report it. Nothing
// is ever dropped silently.

const CAP = 20;
const KEY = 'civicladder.queue';

function defaultStorage() {
  const ok = () => {
    try { return typeof localStorage !== 'undefined' && localStorage !== null; } catch { return false; }
  };
  return {
    read: () => {
      if (!ok()) return [];
      try {
        const v = JSON.parse(localStorage.getItem(KEY) || '[]');
        return Array.isArray(v) ? v : [];
      } catch { return []; }
    },
    write: (items) => {
      if (!ok()) return;
      try { localStorage.setItem(KEY, JSON.stringify(items)); } catch { /* storage full/unavailable */ }
    },
  };
}

function makeId() {
  return 'q-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

export function createQueue(storage = defaultStorage()) {
  let items = storage.read();

  const save = () => storage.write(items);

  return {
    load() {
      items = storage.read();
      return items.slice();
    },
    enqueue(action) {
      if (items.length >= CAP) {
        const err = new Error('QUEUE_FULL');
        err.code = 'QUEUE_FULL';
        throw err;
      }
      const full = {
        id: action.id || makeId(),
        type: action.type,
        payload: action.payload,
        lang: action.lang || 'en',
        request_id: action.request_id || null,
        queuedAt: action.queuedAt || new Date().toISOString(),
        attempts: action.attempts || 0,
      };
      items.push(full);
      save();
      return full;
    },
    remove(id) {
      items = items.filter((a) => a.id !== id);
      save();
    },
    count() {
      return items.length;
    },
    clear() {
      items = [];
      save();
    },
    // executor(action) -> Promise. Resolves with {done, removed:[{id,error}], stopped:bool|Error}.
    // Re-enqueues remaining items on failure so a retry of the same action keeps its id.
    async flush(executor) {
      const removed = [];
      let stopped = null;
      while (items.length) {
        const action = items[0];
        try {
          await executor(action);
          items = items.slice(1);
          save();
          removed.push({ id: action.id });
        } catch (e) {
          const code = (e && e.code) || '';
          const status = e && e.status;
          const permanent = status === 400 || status === 404 || status === 409
            || code === 'BAD_CATEGORY' || code === 'BAD_SEVERITY' || code === 'BAD_LOCATION'
            || code === 'BAD_ORIGINAL_TEXT' || code === 'BAD_LANG' || code === 'BAD_REQUEST_ID'
            || code === 'BAD_COORDS' || code === 'NOT_FOUND' || code === 'ALREADY_FILED';
          if (permanent) {
            items = items.slice(1);
            save();
            removed.push({ id: action.id, error: code || (status ? `HTTP_${status}` : 'ERROR') });
          } else {
            // Transient (network/timeout/5xx/429): keep everything, stop in order.
            action.attempts = (action.attempts || 0) + 1;
            save();
            stopped = e;
            break;
          }
        }
      }
      return { done: !stopped, removed, stopped };
    },
  };
}

export default createQueue;
