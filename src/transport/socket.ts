import { createServer, type Server, type Socket } from "node:net";
import { unlinkSync, existsSync } from "node:fs";
import type { TranscriptEvent } from "../types.js";

export class TranscriptSocketServer {
  private server: Server | null = null;
  private clients = new Set<Socket>();
  private buffer: TranscriptEvent[] = [];

  constructor(private readonly socketPath: string) {}

  async start(): Promise<void> {
    if (existsSync(this.socketPath)) {
      unlinkSync(this.socketPath);
    }

    return new Promise((resolve, reject) => {
      const server = createServer((socket) => {
        this.clients.add(socket);
        for (const event of this.buffer) {
          socket.write(serializeEvent(event));
        }
        socket.on("close", () => this.clients.delete(socket));
        socket.on("error", () => this.clients.delete(socket));
      });

      server.on("error", reject);
      server.listen(this.socketPath, () => {
        this.server = server;
        resolve();
      });
    });
  }

  broadcast(event: TranscriptEvent): void {
    this.buffer.push(event);
    const line = serializeEvent(event);
    for (const client of this.clients) {
      client.write(line);
    }
  }

  async close(): Promise<void> {
    for (const client of this.clients) {
      client.end();
    }
    this.clients.clear();

    return new Promise((resolve) => {
      if (!this.server) {
        if (existsSync(this.socketPath)) unlinkSync(this.socketPath);
        resolve();
        return;
      }
      this.server.close(() => {
        if (existsSync(this.socketPath)) unlinkSync(this.socketPath);
        this.server = null;
        resolve();
      });
    });
  }
}

function serializeEvent(event: TranscriptEvent): string {
  return JSON.stringify(event) + "\n";
}

export async function connectTranscriptSocket(
  socketPath: string,
  onEvent: (event: TranscriptEvent) => void,
  onClose?: () => void,
): Promise<() => void> {
  const { connect } = await import("node:net");

  return new Promise((resolve, reject) => {
    const socket = connect(socketPath);
    let buffer = "";
    let closed = false;

    const finish = () => {
      if (closed) return;
      closed = true;
      onClose?.();
    };

    socket.on("connect", () => {
      resolve(() => socket.end());
    });

    socket.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const event = JSON.parse(line) as TranscriptEvent;
          onEvent(event);
        } catch {
          // skip malformed lines
        }
      }
    });

    socket.on("end", finish);
    socket.on("close", finish);
    socket.on("error", (err) => {
      if (closed) return;
      closed = true;
      reject(err);
    });
  });
}
