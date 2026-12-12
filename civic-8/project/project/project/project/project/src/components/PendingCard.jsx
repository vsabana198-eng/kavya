// PendingCard: "Waiting to send" summary of offline-queued actions, with a Send now button.
import { CloudUpload } from 'lucide-react';

export default function PendingCard({ count, label, sendNowLabel, onSendNow, onOpen }) {
  if (!count) return null;
  return (
    <div className="mb-4 rounded-2xl bg-warn-wash border border-warn/30 text-warn px-4 py-3 text-sm font-semibold flex items-center justify-between gap-3 animate-fade-up" role="status">
      <button type="button" onClick={onOpen} className="text-left min-w-0">
        <span className="inline-flex items-center gap-2">
          <CloudUpload size={16} className="shrink-0" />
          {count === 1 ? label : `${count} ${label.toLowerCase()}`}
        </span>
      </button>
      <button type="button" onClick={onSendNow} className="underline underline-offset-4 shrink-0 font-bold hover:text-warn/80">
        {sendNowLabel}
      </button>
    </div>
  );
}
