import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { requireCredentials } from "./auth/credentials.js";

export interface TeamConfig {
  apiKey: string;
  apiKeySource: "CURSOR_API_KEY" | "CURSOR_API_KEY_FILE";
  cwd: string;
  sessionId: string;
  stateDir: string;
  storeDir: string;
  socketsDir: string;
}

export function resolveSessionId(): string {
  return process.env.CURSOR_TEAMS_SESSION ?? randomUUID();
}

export function resolveStateDir(cwd: string, sessionId: string): string {
  return join(cwd, ".cursor", "teams", sessionId);
}

export function loadConfig(cwd: string = process.cwd()): TeamConfig {
  const creds = requireCredentials("mcp-startup");
  const sessionId = resolveSessionId();
  const stateDir = resolveStateDir(cwd, sessionId);
  const storeDir = join(stateDir, "store");
  const socketsDir = join(stateDir, "sockets");

  mkdirSync(storeDir, { recursive: true });
  mkdirSync(socketsDir, { recursive: true });

  return {
    apiKey: creds.apiKey,
    apiKeySource: creds.source,
    cwd,
    sessionId,
    stateDir,
    storeDir,
    socketsDir,
  };
}

/** macOS sun_path is capped at ~104 chars; project paths can exceed that. */
export function teammateSocketPath(
  sessionId: string,
  teammateId: string,
): string {
  return join("/tmp", "cursor-teams", sessionId.slice(0, 8), `${teammateId}.sock`);
}

export function socketPathForTeammate(
  sessionId: string,
  teammateId: string,
): string {
  const path = teammateSocketPath(sessionId, teammateId);
  mkdirSync(join("/tmp", "cursor-teams", sessionId.slice(0, 8)), {
    recursive: true,
  });
  return path;
}
