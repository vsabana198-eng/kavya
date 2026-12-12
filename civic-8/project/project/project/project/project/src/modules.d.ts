// Minimal ambient declarations for the two plain-JS modules App.tsx depends on.
// The real behaviour lives in the .js files; these keep typecheck strict without
// rewriting working code.
declare module '@/offline/queue' {
  export interface QueueItem {
    id: string;
    type: string;
    payload: Record<string, unknown>;
    lang: string;
    request_id: string | null;
    queuedAt: string;
    attempts: number;
  }
  export interface FlushResult {
    done: boolean;
    removed: { id: string; error?: string }[];
    stopped: unknown;
  }
  export interface Queue {
    load(): QueueItem[];
    enqueue(action: Partial<QueueItem>): QueueItem;
    remove(id: string): void;
    count(): number;
    clear(): void;
    flush(executor: (action: QueueItem) => Promise<void>): Promise<FlushResult>;
  }
  export function createQueue(storage?: unknown): Queue;
  const _default: typeof createQueue;
  export default _default;
}

declare module '@/api/connection' {
  export interface ConnectionHandle {
    start(): void;
    stop(): void;
    secondsUntilRetry(): number;
    onOnline(fn: () => void): () => void;
  }
  export function createConnection(opts: {
    healthCheck: () => Promise<unknown>;
    onState: (s: 'online' | 'waking' | 'offline') => void;
  }): ConnectionHandle;
  const _default: typeof createConnection;
  export default _default;
}
