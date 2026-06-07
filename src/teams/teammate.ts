import type { PaneHandle } from "../frames/backend.js";
import type { Run, SDKAgent } from "../sdk/driver.js";
import type { AsyncRunResult, TeammateStatus, TranscriptEvent } from "../types.js";
import type { TranscriptSocketServer } from "../transport/socket.js";

export interface PendingAsyncRun {
  runId: string;
  promise: Promise<AsyncRunResult>;
  settled: boolean;
  result: AsyncRunResult | undefined;
}

export class Teammate {
  readonly id: string;
  role: string;
  model: string;
  systemPrompt: string;
  primed = false;
  status: TeammateStatus = "idle";
  agent: SDKAgent;
  pane: PaneHandle | null = null;
  socket: TranscriptSocketServer;
  socketPath: string;
  currentRun: Run | null = null;
  pendingAsync: PendingAsyncRun[] = [];

  constructor(opts: {
    id: string;
    role: string;
    model: string;
    systemPrompt: string;
    agent: SDKAgent;
    socket: TranscriptSocketServer;
    socketPath: string;
  }) {
    this.id = opts.id;
    this.role = opts.role;
    this.model = opts.model;
    this.systemPrompt = opts.systemPrompt;
    this.agent = opts.agent;
    this.socket = opts.socket;
    this.socketPath = opts.socketPath;
  }

  emit(event: TranscriptEvent): void {
    this.socket.broadcast({ ...event, role: this.role });
  }
}
