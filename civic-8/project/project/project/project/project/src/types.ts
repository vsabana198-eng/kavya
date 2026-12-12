// Shared view-layer types for the complaint data the API returns and the app renders.
// The server's `shape()` adds these runtime fields on top of the raw DB row.

export interface Complaint {
  id: string;
  category: string;
  location_text: string;
  city: string;
  severity: string;
  original_text: string;
  lang: string;
  summary_en: string;
  status: string;
  current_level: number;
  level_deadline: string;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  input_mode: string | null;
  time_to_file_ms: number | null;
  support_count: number;
  verified: number | null;
  is_demo: number;
  resolution_note: string | null;
  reopen_count: number;
  ack_at: string | null;
  lat: number | null;
  lng: number | null;
  client_id: string | null;
  request_id: string | null;
  // from shape()
  overdue: boolean;
  msToDeadline: number;
  area: string;
  priority: number;
  simulatedNow: string;
  // from complaintView()
  levels?: number[];
  escalations?: TimelineEvent[];
  events?: TimelineEvent[];
  // from the create/retry path
  replay?: boolean;
  alreadySupported?: boolean;
}

export interface TimelineEvent {
  id?: number;
  complaint_id?: string;
  from_level: number;
  to_level: number;
  kind: string;
  reason: string;
  occurred_at: string;
}

export interface DuplicateInfo {
  id: string;
  location_text: string;
  support_count: number;
  created_at: string;
  is_demo: number;
  exact: boolean;
}

// The draft the confirm screen shows before filing.
export interface Draft {
  category: string;
  locationText: string;
  city: string;
  severity: string;
  heardAs?: string;
  usedAlternativeIndex?: number;
  needsLocation?: boolean;
  duplicates?: DuplicateInfo[];
  rawText?: string;
  also?: string[];
}

// An offline-queued action, mirroring src/offline/queue.js.
export interface QueueAction {
  id: string;
  type: 'create' | 'support' | 'verify' | string;
  payload: Record<string, unknown> & { id?: string; clientId?: string; fixed?: boolean };
  lang: string;
  request_id: string | null;
  queuedAt: string;
  attempts: number;
}
