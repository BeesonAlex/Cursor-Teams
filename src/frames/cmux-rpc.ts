import { connect } from "node:net";
import { randomUUID } from "node:crypto";

export interface CmuxRpcResponse {
  id: string;
  ok?: boolean;
  result?: Record<string, unknown>;
  error?: string | { message?: string };
}

export class CmuxRpcClient {
  constructor(private readonly socketPath: string) {}

  async request(
    method: string,
    params?: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const id = randomUUID();
    const request = JSON.stringify({ id, method, params: params ?? {} });

    return new Promise((resolve, reject) => {
      const socket = connect(this.socketPath);
      let buffer = "";

      const fail = (err: Error) => {
        socket.removeAllListeners();
        socket.destroy();
        reject(err);
      };

      const timer = setTimeout(
        () => fail(new Error(`cmux RPC timeout: ${method}`)),
        10_000,
      );

      socket.on("connect", () => {
        socket.write(request + "\n");
      });

      socket.on("data", (chunk: Buffer) => {
        buffer += chunk.toString("utf8");
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const response = JSON.parse(line) as CmuxRpcResponse;
            if (response.id !== id) continue;
            clearTimeout(timer);
            socket.end();
            if (response.ok === false) {
              const message =
                typeof response.error === "string"
                  ? response.error
                  : response.error?.message ?? `cmux RPC failed: ${method}`;
              reject(new Error(message));
              return;
            }
            resolve(response.result ?? {});
          } catch {
            // continue
          }
        }
      });

      socket.on("error", (err) => {
        clearTimeout(timer);
        fail(err);
      });
    });
  }
}

export function pickId(
  result: Record<string, unknown>,
  ...keys: string[]
): string | undefined {
  for (const key of keys) {
    const value = result[key];
    if (typeof value === "string" && value.length > 0) return value;
  }
  return undefined;
}
