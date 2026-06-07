import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  AuthenticationError,
  CursorAgentError,
} from "@cursor/sdk";

export type AuthContext = "mcp-startup" | "teammate-spawn" | "teammate-message";

export interface CliLoginStatus {
  loggedIn: boolean;
  email?: string;
}

export interface ResolvedCredentials {
  apiKey: string;
  source: "CURSOR_API_KEY" | "CURSOR_API_KEY_FILE";
}

/** Expand a leading `~` or `~/` to the user's home directory. */
export function expandPath(path: string): string {
  if (path === "~") return homedir();
  if (path.startsWith("~/")) return join(homedir(), path.slice(2));
  return path;
}

/**
 * Resolver chain for teammate API credentials.
 * 1. CURSOR_API_KEY environment variable
 * 2. CURSOR_API_KEY_FILE — path to a file containing the key (not written by cursor-teams)
 *
 * CLI browser login (cursor-agent login) does NOT satisfy this chain — the @cursor/sdk
 * runtime requires a User API Key, separate from the leader's OAuth session.
 */
export function resolveCredentials(): ResolvedCredentials | undefined {
  const fromEnv = process.env.CURSOR_API_KEY?.trim();
  if (fromEnv) {
    return { apiKey: fromEnv, source: "CURSOR_API_KEY" };
  }

  const keyFileRaw = process.env.CURSOR_API_KEY_FILE?.trim();
  if (keyFileRaw) {
    const keyFile = expandPath(keyFileRaw);
    if (!existsSync(keyFile)) return undefined;
    const fromFile = readFileSync(keyFile, "utf8").trim();
    if (fromFile) {
      return { apiKey: fromFile, source: "CURSOR_API_KEY_FILE" };
    }
  }

  return undefined;
}

/** Detect CLI browser login (for error hints only — not used as an API key source). */
export function detectCliLogin(): CliLoginStatus {
  const configPath = join(homedir(), ".cursor", "cli-config.json");
  if (!existsSync(configPath)) {
    return { loggedIn: false };
  }

  try {
    const config = JSON.parse(readFileSync(configPath, "utf8")) as {
      authInfo?: { email?: string };
    };
    if (config.authInfo?.email) {
      return { loggedIn: true, email: config.authInfo.email };
    }
  } catch {
    // ignore
  }

  return { loggedIn: false };
}

export function requireCredentials(context: AuthContext): ResolvedCredentials {
  const resolved = resolveCredentials();
  if (resolved) return resolved;
  throw new TeamsAuthError(context);
}

export function isAuthRelatedError(err: unknown): boolean {
  if (err instanceof AuthenticationError) return true;
  if (err instanceof TeamsAuthError) return true;
  if (err instanceof CursorAgentError) {
    const msg = err.message.toLowerCase();
    return (
      msg.includes("api key") ||
      msg.includes("authentication") ||
      msg.includes("unauthorized") ||
      msg.includes("invalid key")
    );
  }
  if (err instanceof Error) {
    const msg = err.message.toLowerCase();
    return msg.includes("api key") || msg.includes("authentication");
  }
  return false;
}

export function wrapSdkError(
  err: unknown,
  context: AuthContext,
  teammate?: { id: string; role: string },
): Error {
  if (isAuthRelatedError(err)) {
    return new TeamsAuthError(context, err, teammate);
  }
  return err instanceof Error ? err : new Error(String(err));
}

export class TeamsAuthError extends Error {
  readonly context: AuthContext;
  readonly teammate?: { id: string; role: string };

  constructor(
    context: AuthContext,
    cause?: unknown,
    teammate?: { id: string; role: string },
  ) {
    super(formatAuthHelp(context, cause, teammate));
    this.name = "TeamsAuthError";
    this.context = context;
    this.teammate = teammate;
    if (cause instanceof Error) {
      this.cause = cause;
    }
  }
}

export function formatAuthHelp(
  context: AuthContext,
  cause?: unknown,
  teammate?: { id: string; role: string },
): string {
  const cli = detectCliLogin();
  const lines: string[] = [];

  if (context === "mcp-startup") {
    lines.push("cursor-teams could not start: no API credentials found for teammate agents.");
  } else if (context === "teammate-spawn") {
    lines.push(
      teammate
        ? `Failed to spawn teammate "${teammate.role}" (${teammate.id}): authentication required.`
        : "Failed to spawn teammate: authentication required.",
    );
  } else {
    lines.push(
      teammate
        ? `Failed to message teammate "${teammate.role}" (${teammate.id}): authentication required.`
        : "Failed to message teammate: authentication required.",
    );
  }

  lines.push("");
  lines.push("Authentication has two separate layers:");
  lines.push("  • Leader (you, cursor-agent): uses browser login — run `cursor-agent login`");
  lines.push("  • Teammates (@cursor/sdk): require a User API Key — NOT the same as browser login");
  lines.push("");

  if (cli.loggedIn) {
    lines.push(
      `Detected CLI login as ${cli.email}. That covers the leader only; teammates still need CURSOR_API_KEY.`,
    );
    lines.push("");
  }

  lines.push("To fix — set the key once, then wire MCP (works from Cursor UI too):");
  lines.push("");
  lines.push('    export CURSOR_API_KEY="crsr_..."   # generate at cursor.com/dashboard → Integrations');
  lines.push("    cursor-teams init                  # saves ~/.cursor/api-key + updates .cursor/mcp.json");
  lines.push("");
  lines.push("Or save globally first: cursor-teams setup, then cursor-teams init in your project.");
  lines.push("");
  lines.push("Restart cursor-agent after init. Check /mcp list — cursor-teams should show 8 tools.");

  if (cause instanceof Error && cause.message && !(cause instanceof TeamsAuthError)) {
    lines.push("");
    lines.push(`Underlying error: ${cause.message}`);
  }

  return lines.join("\n");
}
