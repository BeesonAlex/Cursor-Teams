import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  resolveStateDir,
  resolveSessionId,
  teammateSocketPath,
} from "../config.js";
import { connectTranscriptSocket } from "../transport/socket.js";
import type { TranscriptEvent, TranscriptEventType } from "../types.js";

const STREAM_TYPES = new Set<TranscriptEventType>(["assistant", "thinking"]);

class StreamRenderer {
  private currentType: TranscriptEventType | null = null;
  private currentRole = "";
  private accumulated = "";
  private prefixPrinted = false;

  flush(): void {
    if (this.prefixPrinted) {
      process.stdout.write("\n");
    }
    this.currentType = null;
    this.currentRole = "";
    this.accumulated = "";
    this.prefixPrinted = false;
  }

  private rolePrefix(event: TranscriptEvent): string {
    const role = event.role ? `[${event.role}]` : "";
    if (event.type === "thinking") return `${role} (thinking) `;
    return `${role} `;
  }

  private writeStreamDelta(event: TranscriptEvent): void {
    const text = event.text;
    if (!text) return;

    if (
      this.currentType !== event.type ||
      this.currentRole !== (event.role ?? "")
    ) {
      this.flush();
      this.currentType = event.type;
      this.currentRole = event.role ?? "";
      process.stdout.write(this.rolePrefix(event));
      this.prefixPrinted = true;
      this.accumulated = "";
    }

    let delta = text;
    if (this.accumulated && text.startsWith(this.accumulated)) {
      delta = text.slice(this.accumulated.length);
    }
    if (delta) {
      process.stdout.write(delta);
      this.accumulated = text.startsWith(this.accumulated)
        ? text
        : this.accumulated + delta;
    }
  }

  private formatLine(event: TranscriptEvent): string {
    const role = event.role ? `[${event.role}]` : "";
    switch (event.type) {
      case "assistant":
        return `${role} ${event.text}`;
      case "thinking":
        return `${role} (thinking) ${event.text}`;
      case "tool_call":
        return `${role} ${event.text}`;
      case "user":
        return `${role} > ${event.text}`;
      case "status":
      case "task":
      case "system":
        return `${role} -- ${event.text}`;
      case "error":
        return `${role} !! ${event.text}`;
      default:
        return `${role} ${event.text}`;
    }
  }

  render(event: TranscriptEvent): void {
    if (STREAM_TYPES.has(event.type)) {
      this.writeStreamDelta(event);
      return;
    }

    this.flush();
    process.stdout.write(this.formatLine(event) + "\n");
  }
}

function resolveSocketPath(teammateId: string): string {
  if (process.env.CURSOR_TEAMS_SOCKET) {
    return process.env.CURSOR_TEAMS_SOCKET;
  }

  const sessionId = resolveSessionId();
  const tmpPath = teammateSocketPath(sessionId, teammateId);
  if (existsSync(tmpPath)) return tmpPath;

  const legacyPath = join(
    resolveStateDir(process.cwd(), sessionId),
    "sockets",
    `${teammateId}.sock`,
  );
  if (existsSync(legacyPath)) return legacyPath;

  throw new Error(
    `Socket not found for teammate ${teammateId}. Set CURSOR_TEAMS_SOCKET or run from the same session.`,
  );
}

export async function runView(teammateId: string): Promise<void> {
  const socketPath = resolveSocketPath(teammateId);
  const renderer = new StreamRenderer();

  process.stdout.write(`cursor-teams view: ${teammateId}\n`);
  process.stdout.write(`socket: ${socketPath}\n`);
  process.stdout.write("---\n");

  let exiting = false;
  const exit = (code = 0) => {
    if (exiting) return;
    exiting = true;
    renderer.flush();
    process.exit(code);
  };

  const disconnect = await connectTranscriptSocket(
    socketPath,
    (event) => renderer.render(event),
    () => exit(0),
  );

  process.on("SIGINT", () => {
    disconnect();
    exit(0);
  });
}
