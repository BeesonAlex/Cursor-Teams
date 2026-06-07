export type TranscriptEventType =
  | "user"
  | "assistant"
  | "thinking"
  | "tool_call"
  | "status"
  | "task"
  | "system"
  | "error";

export interface TranscriptEvent {
  type: TranscriptEventType;
  role?: string;
  text: string;
  meta?: Record<string, unknown>;
  timestamp: number;
}

export type TeammateStatus = "idle" | "running" | "error" | "disposed";

export interface AsyncRunResult {
  teammateId: string;
  role: string;
  runId: string;
  status: "finished" | "error" | "cancelled";
  text?: string;
  error?: string;
}

export type TeamMode = "waterfall" | "parallel";

export interface PeerActivity {
  from_id: string;
  from_role: string;
  to_id: string;
  to_role: string;
  direction: "message" | "reply";
  body: string;
  timestamp: number;
}
