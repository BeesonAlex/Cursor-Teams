import { randomUUID } from "node:crypto";
import { writeFileSync, unlinkSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { SDKCustomTool } from "@cursor/sdk";
import type { TeamConfig } from "../config.js";
import { socketPathForTeammate } from "../config.js";
import {
  detectFrameBackend,
  createInlineFallback,
  type FrameBackend,
} from "../frames/backend.js";
import { isCmuxEnvironment, resolveCmuxSocketPath } from "../frames/detect.js";
import * as driver from "../sdk/driver.js";
import { TranscriptSocketServer } from "../transport/socket.js";
import type {
  AsyncRunResult,
  PeerActivity,
  TeamMode,
  TranscriptEvent,
} from "../types.js";
import { Teammate } from "./teammate.js";

interface TeammateRecord {
  id: string;
  role: string;
  model: string;
  systemPrompt: string;
  agentId: string;
}

interface SessionManifest {
  sessionId: string;
  teammates: TeammateRecord[];
}

const MAX_PEER_DEPTH = 2;

export class TeamManager {
  private teammates = new Map<string, Teammate>();
  private readonly framePromise: Promise<FrameBackend>;
  private store: driver.LocalAgentStore;
  private disposed = false;
  private teamMode: TeamMode = "waterfall";
  private leadActivity: PeerActivity[] = [];
  private peerDepth = 0;
  private cmuxWarningShown = false;

  constructor(private readonly config: TeamConfig) {
    this.framePromise = detectFrameBackend();
    this.store = driver.createStore(config.storeDir);
  }

  private frameBackend: FrameBackend | null = null;

  private async frame(): Promise<FrameBackend> {
    if (!this.frameBackend) {
      this.frameBackend = await this.framePromise;
    }
    return this.frameBackend;
  }

  private manifestPath(): string {
    return join(this.config.stateDir, "manifest.json");
  }

  private saveManifest(): void {
    const manifest: SessionManifest = {
      sessionId: this.config.sessionId,
      teammates: [...this.teammates.values()].map((t) => ({
        id: t.id,
        role: t.role,
        model: t.model,
        systemPrompt: t.systemPrompt,
        agentId: t.agent.agentId,
      })),
    };
    writeFileSync(this.manifestPath(), JSON.stringify(manifest, null, 2));
  }

  private clearManifest(): void {
    const path = this.manifestPath();
    if (existsSync(path)) unlinkSync(path);
  }

  private cmuxSocketWarning(): string | undefined {
    if (!isCmuxEnvironment() || resolveCmuxSocketPath()) return undefined;
    return (
      "Detected cmux but its socket API is unreachable — enable the Socket API in " +
      "cmux Settings and restart cmux, or run `cursor-teams agent` instead of " +
      "`cursor-agent` inside cmux. No automation mode is needed when launched from cmux."
    );
  }

  private warnCmuxOnce(): void {
    const note = this.cmuxSocketWarning();
    if (!note || this.cmuxWarningShown) return;
    this.cmuxWarningShown = true;
    process.stderr.write(`[cursor-teams] ${note}\n`);
  }

  private usesInlineTranscript(teammate: Teammate): boolean {
    return teammate.pane?.backend === "inline";
  }

  private emitInline(event: TranscriptEvent): void {
    const prefix = event.role ? `[${event.role}]` : "[team]";
    const line = `${prefix} ${event.type}: ${event.text}`;
    process.stderr.write(line + "\n");
  }

  private broadcast(teammate: Teammate, event: TranscriptEvent): void {
    teammate.emit(event);
    if (this.usesInlineTranscript(teammate)) {
      this.emitInline(event);
    }
  }

  private broadcastToBoth(
    a: Teammate,
    b: Teammate,
    event: TranscriptEvent,
  ): void {
    this.broadcast(a, event);
    this.broadcast(b, { ...event, role: event.role ?? b.role });
  }

  private recordPeerActivity(entry: PeerActivity): void {
    this.leadActivity.push(entry);
  }

  private drainLeadActivity(): PeerActivity[] {
    const activity = [...this.leadActivity];
    this.leadActivity = [];
    return activity;
  }

  private ccPeerExchange(
    from: Teammate,
    to: Teammate,
    direction: "message" | "reply",
    body: string,
  ): void {
    const label =
      direction === "message"
        ? `${from.role} -> ${to.role}`
        : `${to.role} -> ${from.role}`;
    const prefix = direction === "message" ? ">" : "<";
    const event: TranscriptEvent = {
      type: "system",
      text: `[${label}] ${prefix} ${body}`,
      timestamp: Date.now(),
    };
    this.broadcastToBoth(from, to, event);
    this.recordPeerActivity({
      from_id: from.id,
      from_role: from.role,
      to_id: to.id,
      to_role: to.role,
      direction,
      body,
      timestamp: Date.now(),
    });
  }

  private buildTeammateCustomTools(
    callerId: string,
  ): Record<string, SDKCustomTool> {
    return {
      list_teammates: {
        description:
          "List other active teammates (id, role, model, status) and the current team mode.",
        inputSchema: { type: "object", properties: {} },
        execute: async () => {
          const peers = [...this.teammates.values()]
            .filter((t) => t.id !== callerId)
            .map((t) => ({
              id: t.id,
              role: t.role,
              model: t.model,
              status: t.status,
            }));
          return JSON.stringify({
            teammates: peers,
            team_mode: this.teamMode,
          });
        },
      },
      message_teammate: {
        description:
          "Send a message to another teammate. Works in parallel team mode only. The lead orchestrator is copied on all exchanges.",
        inputSchema: {
          type: "object",
          properties: {
            to: { type: "string", description: "Target teammate id" },
            body: { type: "string", description: "Message body" },
            wait: {
              type: "boolean",
              description:
                "If true, block until the teammate replies (default true)",
            },
          },
          required: ["to", "body"],
        },
        execute: async (args) =>
          this.handlePeerMessage({
            fromId: callerId,
            to: String(args.to ?? ""),
            body: String(args.body ?? ""),
            wait: args.wait !== false,
          }),
      },
    };
  }

  async spawnTeammate(opts: {
    role: string;
    model: string;
    systemPrompt: string;
  }): Promise<{
    teammate_id: string;
    viewer: string;
    viewer_note?: string;
    team_mode: TeamMode;
  }> {
    this.warnCmuxOnce();
    const id = randomUUID().slice(0, 8);
    const socketPath = socketPathForTeammate(this.config.sessionId, id);
    const socket = new TranscriptSocketServer(socketPath);
    await socket.start();

    const agent = await driver.spawnAgent({
      apiKey: this.config.apiKey,
      model: opts.model,
      cwd: this.config.cwd,
      store: this.store,
      name: `cursor-teams:${opts.role}`,
      authContext: "teammate-spawn",
      teammate: { id, role: opts.role },
      customTools: this.buildTeammateCustomTools(id),
    });

    const teammate = new Teammate({
      id,
      role: opts.role,
      model: opts.model,
      systemPrompt: opts.systemPrompt,
      agent,
      socket,
      socketPath,
    });

    const frame = await this.frame();
    let viewerLabel = frame.name;
    let viewerNote: string | undefined = this.cmuxSocketWarning();

    try {
      if (frame.ensureTeamSession) {
        await frame.ensureTeamSession(this.config.cwd);
      }
      teammate.pane = await frame.runViewer(id, socketPath, opts.role);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      const fallback = createInlineFallback();
      teammate.pane = await fallback.runViewer(id, socketPath, opts.role);
      viewerLabel = "inline";
      viewerNote =
        `Could not open a "${frame.name}" pane (${reason}); falling back to ` +
        `inline transcript on the MCP server's stderr. ` +
        `Tip: run \`cursor-teams agent\` inside cmux, or \`cursor-teams doctor\` to diagnose.`;
      process.stderr.write(`[cursor-teams] ${viewerNote}\n`);
    }

    if (viewerNote && viewerLabel === "terminal" && isCmuxEnvironment()) {
      process.stderr.write(`[cursor-teams] ${viewerNote}\n`);
    }

    this.teammates.set(id, teammate);
    this.saveManifest();

    this.broadcast(teammate, {
      type: "system",
      role: opts.role,
      text:
        `Teammate spawned (model: ${opts.model}, viewer: ${viewerLabel}, mode: ${this.teamMode})` +
        (viewerNote ? ` — ${viewerNote}` : ""),
      timestamp: Date.now(),
    });

    return {
      teammate_id: id,
      viewer: viewerLabel,
      team_mode: this.teamMode,
      ...(viewerNote ? { viewer_note: viewerNote } : {}),
    };
  }

  setTeamMode(mode: TeamMode): { team_mode: TeamMode } {
    this.teamMode = mode;
    for (const teammate of this.teammates.values()) {
      this.broadcast(teammate, {
        type: "system",
        role: teammate.role,
        text: `Team mode set to ${mode}`,
        timestamp: Date.now(),
      });
    }
    return { team_mode: this.teamMode };
  }

  teamActivity(): { activity: PeerActivity[] } {
    return { activity: this.drainLeadActivity() };
  }

  async handlePeerMessage(opts: {
    fromId: string;
    to: string;
    body: string;
    wait: boolean;
  }): Promise<string> {
    if (this.teamMode === "waterfall") {
      return (
        "Team is in waterfall mode — ask the lead orchestrator to relay your message " +
        "or request parallel mode via set_team_mode."
      );
    }

    if (this.peerDepth >= MAX_PEER_DEPTH) {
      return (
        "Peer message depth limit reached. Ask the lead orchestrator to continue the thread."
      );
    }

    const from = this.teammates.get(opts.fromId);
    if (!from) return "Unknown sender teammate.";

    const to = this.teammates.get(opts.to);
    if (!to) return `Unknown teammate: ${opts.to}`;
    if (from.id === to.id) return "Cannot message yourself.";

    try {
      this.assertTeammateIdle(to);
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }

    this.peerDepth++;
    try {
      this.ccPeerExchange(from, to, "message", opts.body);

      if (opts.wait) {
        const result = await this.executeRun(to, opts.body, {
          fromPeer: { id: from.id, role: from.role },
        });
        const reply = result.text ?? "";
        if (reply) {
          this.ccPeerExchange(to, from, "reply", reply);
        }
        return reply;
      }

      await this.dispatchAsync(to, opts.body, {
        fromPeer: { id: from.id, role: from.role },
        onComplete: (result) => {
          const reply = result.text ?? "";
          if (reply) {
            this.ccPeerExchange(to, from, "reply", reply);
          }
        },
      });

      return "Message dispatched to teammate.";
    } finally {
      this.peerDepth--;
    }
  }

  private resolveBody(teammate: Teammate, body: string): string {
    if (!teammate.primed && teammate.systemPrompt) {
      teammate.primed = true;
      return `${teammate.systemPrompt}\n\n---\n\n${body}`;
    }
    return body;
  }

  private formatInboundBody(
    body: string,
    fromPeer?: { id: string; role: string },
  ): string {
    if (!fromPeer) return body;
    return (
      `[Message from teammate ${fromPeer.role} (${fromPeer.id})]\n\n${body}`
    );
  }

  private async executeRun(
    teammate: Teammate,
    body: string,
    opts?: { fromPeer?: { id: string; role: string } },
  ): Promise<AsyncRunResult> {
    teammate.status = "running";
    const inbound = this.formatInboundBody(body, opts?.fromPeer);
    const message = this.resolveBody(teammate, inbound);
    const displayRole = opts?.fromPeer
      ? `${opts.fromPeer.role} -> ${teammate.role}`
      : teammate.role;

    this.broadcast(teammate, {
      type: "user",
      role: displayRole,
      text: body,
      timestamp: Date.now(),
    });

    const run = await driver.send(teammate.agent, message, {
      authContext: "teammate-message",
      teammate: { id: teammate.id, role: teammate.role },
    });
    teammate.currentRun = run;

    const streamPromise = driver.streamRun(run, (event) => {
      this.broadcast(teammate, event);
    }, teammate.role);

    const [waitResult] = await Promise.all([driver.waitText(run), streamPromise]);

    teammate.currentRun = null;
    teammate.status = waitResult.status === "error" ? "error" : "idle";

    return {
      teammateId: teammate.id,
      role: teammate.role,
      runId: run.id,
      status: waitResult.status,
      text: waitResult.text,
      error: waitResult.status === "error" ? "run failed" : undefined,
    };
  }

  private async dispatchAsync(
    teammate: Teammate,
    body: string,
    opts?: {
      fromPeer?: { id: string; role: string };
      onComplete?: (result: AsyncRunResult) => void;
    },
  ): Promise<{ run_id: string }> {
    teammate.status = "running";
    const inbound = this.formatInboundBody(body, opts?.fromPeer);
    const message = this.resolveBody(teammate, inbound);
    const displayRole = opts?.fromPeer
      ? `${opts.fromPeer.role} -> ${teammate.role}`
      : teammate.role;

    this.broadcast(teammate, {
      type: "user",
      role: displayRole,
      text: body,
      timestamp: Date.now(),
    });

    const run = await driver.send(teammate.agent, message, {
      authContext: "teammate-message",
      teammate: { id: teammate.id, role: teammate.role },
    });
    teammate.currentRun = run;

    const pending: Teammate["pendingAsync"][number] = {
      runId: run.id,
      settled: false,
      result: undefined,
      promise: Promise.resolve({
        teammateId: teammate.id,
        role: teammate.role,
        runId: run.id,
        status: "error" as const,
      }),
    };

    pending.promise = (async (): Promise<AsyncRunResult> => {
      try {
        const streamPromise = driver.streamRun(
          run,
          (event) => this.broadcast(teammate, event),
          teammate.role,
        );
        const [waitResult] = await Promise.all([
          driver.waitText(run),
          streamPromise,
        ]);
        teammate.currentRun = null;
        teammate.status =
          waitResult.status === "error" ? "error" : "idle";
        const result: AsyncRunResult = {
          teammateId: teammate.id,
          role: teammate.role,
          runId: run.id,
          status: waitResult.status,
          text: waitResult.text,
          error:
            waitResult.status === "error" ? "run failed" : undefined,
        };
        pending.settled = true;
        pending.result = result;
        opts?.onComplete?.(result);
        return result;
      } catch (err: unknown) {
        teammate.currentRun = null;
        teammate.status = "error";
        const result: AsyncRunResult = {
          teammateId: teammate.id,
          role: teammate.role,
          runId: run.id,
          status: "error",
          error: err instanceof Error ? err.message : String(err),
        };
        pending.settled = true;
        pending.result = result;
        return result;
      }
    })();

    teammate.pendingAsync.push(pending);
    return { run_id: run.id };
  }

  private assertTeammateIdle(teammate: Teammate): void {
    if (teammate.status === "running") {
      throw new Error(
        `Teammate "${teammate.role}" (${teammate.id}) is already running. ` +
          "Wait for the current run to finish (poll/collect or wait:true) before sending another message.",
      );
    }
  }

  async messageTeammate(opts: {
    to: string;
    body: string;
    wait: boolean;
  }): Promise<unknown> {
    const teammate = this.teammates.get(opts.to);
    if (!teammate) {
      throw new Error(`Unknown teammate: ${opts.to}`);
    }

    this.assertTeammateIdle(teammate);

    if (opts.wait) {
      const result = await this.executeRun(teammate, opts.body);
      return {
        teammate_id: result.teammateId,
        role: result.role,
        run_id: result.runId,
        status: result.status,
        text: result.text ?? "",
      };
    }

    const { run_id } = await this.dispatchAsync(teammate, opts.body);
    return {
      teammate_id: teammate.id,
      role: teammate.role,
      run_id,
      status: "dispatched",
    };
  }

  poll(): { results: AsyncRunResult[]; peer_activity?: PeerActivity[] } {
    const results: AsyncRunResult[] = [];
    for (const teammate of this.teammates.values()) {
      for (const pending of teammate.pendingAsync) {
        if (pending.settled && pending.result) {
          results.push(pending.result);
        }
      }
      teammate.pendingAsync = teammate.pendingAsync.filter(
        (p) => !p.settled,
      );
    }
    const activity = this.drainLeadActivity();
    return {
      results,
      ...(activity.length ? { peer_activity: activity } : {}),
    };
  }

  async collect(): Promise<{
    results: AsyncRunResult[];
    peer_activity?: PeerActivity[];
  }> {
    const allPending: Promise<AsyncRunResult>[] = [];
    for (const teammate of this.teammates.values()) {
      for (const pending of teammate.pendingAsync) {
        allPending.push(pending.promise);
      }
    }

    const results = await Promise.all(allPending);

    for (const teammate of this.teammates.values()) {
      teammate.pendingAsync = [];
    }

    const activity = this.drainLeadActivity();
    return {
      results,
      ...(activity.length ? { peer_activity: activity } : {}),
    };
  }

  listTeammates(): {
    team_mode: TeamMode;
    teammates: Array<{
      id: string;
      role: string;
      model: string;
      status: string;
      agent_id: string;
    }>;
  } {
    return {
      team_mode: this.teamMode,
      teammates: [...this.teammates.values()].map((t) => ({
        id: t.id,
        role: t.role,
        model: t.model,
        status: t.status,
        agent_id: t.agent.agentId,
      })),
    };
  }

  async disband(): Promise<{ disbanded: number }> {
    const count = this.teammates.size;
    await this.dispose();
    return { disbanded: count };
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;

    for (const teammate of this.teammates.values()) {
      if (teammate.currentRun) {
        await driver.cancelRun(teammate.currentRun).catch(() => {});
      }

      for (const pending of teammate.pendingAsync) {
        void pending.promise.catch(() => {});
      }

      if (teammate.pane) {
        const frame = await this.frame();
        await frame.close(teammate.pane).catch(() => {});
      }

      await teammate.socket.close().catch(() => {});
      await driver.dispose(teammate.agent).catch(() => {});
      teammate.status = "disposed";
    }

    this.teammates.clear();
    this.leadActivity = [];
    this.clearManifest();
  }
}
