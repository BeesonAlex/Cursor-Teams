import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { expandPath } from "./credentials.js";

export const DEFAULT_API_KEY_PATH = join(homedir(), ".cursor", "api-key");

export type ApiKeySource =
  | "existing-file"
  | "captured-from-env"
  | "env-file-path";

export interface EnsureApiKeyResult {
  path: string;
  source: ApiKeySource;
  created: boolean;
}

export class TeamsSetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TeamsSetupError";
  }
}

function readNonEmptyKeyFile(path: string): string | undefined {
  if (!existsSync(path)) return undefined;
  const content = readFileSync(path, "utf8").trim();
  return content || undefined;
}

function writeKeyFile(path: string, apiKey: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${apiKey}\n`, { mode: 0o600 });
  chmodSync(path, 0o600);
}

/**
 * Ensure a teammate API key file exists for MCP wiring.
 *
 * Resolution order:
 * 1. ~/.cursor/api-key (or preferredPath) if it already has a key
 * 2. CURSOR_API_KEY in the current process env → save to preferredPath
 * 3. CURSOR_API_KEY_FILE pointing at an existing non-empty file → use that path
 */
export function ensureApiKeyFile(
  preferredPath: string = DEFAULT_API_KEY_PATH,
): EnsureApiKeyResult {
  const existing = readNonEmptyKeyFile(preferredPath);
  if (existing) {
    return { path: preferredPath, source: "existing-file", created: false };
  }

  const fromEnv = process.env.CURSOR_API_KEY?.trim();
  if (fromEnv) {
    writeKeyFile(preferredPath, fromEnv);
    return { path: preferredPath, source: "captured-from-env", created: true };
  }

  const keyFileRaw = process.env.CURSOR_API_KEY_FILE?.trim();
  if (keyFileRaw) {
    const keyFile = expandPath(keyFileRaw);
    const fromFile = readNonEmptyKeyFile(keyFile);
    if (fromFile) {
      return { path: keyFile, source: "env-file-path", created: false };
    }
  }

  throw new TeamsSetupError(formatSetupHelp());
}

export function formatSetupHelp(): string {
  return [
    "No teammate API key found.",
    "",
    "The leader (cursor-agent) and teammates use separate auth. Teammates need a",
    "User API Key from https://cursor.com/dashboard → Integrations → API Keys.",
    "",
    "Set the key once, then run init (init saves it and wires .cursor/mcp.json):",
    "",
    '  export CURSOR_API_KEY="crsr_..."',
    "  cursor-teams init",
    "",
    "Or save the key globally first:",
    "",
    "  export CURSOR_API_KEY=\"crsr_...\"",
    "  cursor-teams setup",
    "  cursor-teams init",
    "",
    "Why export first? init captures CURSOR_API_KEY from your shell and writes",
    "~/.cursor/api-key, then points the MCP server at that file so agent works",
    "even when launched from the Cursor UI (which does not load ~/.zshrc).",
  ].join("\n");
}
