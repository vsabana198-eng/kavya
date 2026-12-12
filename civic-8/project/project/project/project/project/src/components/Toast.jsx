// DemoControls resolve button extension lives in App via prop; Toast is shared UI.
import { useEffect } from 'react';

export default function Toast({ toast, onDone }) {
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(onDone, 3500);
    return () => clearTimeout(timer);
  }, [toast, onDone]);

  if (!toast) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 max-w-[92vw] animate-fade-up"
    >
      <div className="bg-ink text-cream text-sm font-semibold rounded-2xl px-5 py-3.5 shadow-lift">
        {toast}
      </div>
    </div>
  );
}
