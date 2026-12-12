// Scripted "microphone + speaker" for testing the hands-free loop without a browser.
// globalThis.__hf = { script: [utterances], said: [app lines] }
export default {
  speakAsync: async (text) => { globalThis.__hf.said.push(text); return true; },
  speak: () => true,
  stop: () => {},
  listen({ onFinal, onError, onInterim }) {
    const next = globalThis.__hf.script.shift();
    setTimeout(() => {
      if (next === undefined || next === '<silence>') return onError('no-speech');
      onInterim && onInterim(next);
      onFinal(next, [next]);
    }, 0);
    return () => {};
  },
  hasVoice: () => true, onVoicesChanged: () => () => {}, isSupported: () => true, recognitionSupported: () => true,
};
