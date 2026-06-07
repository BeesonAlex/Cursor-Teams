import { existsSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { homedir } from "node:os";
import { join } from "node:path";

const execFileAsync = promisify(execFile);

const SOCKET_NAMES = [
  "cmux.sock",
  "cmux-debug.sock",
  "cmux-nightly.sock",
  "cmux-staging.sock",
];

/**
 * Candidate cmux socket paths, evaluated fresh each call so a late-set
 * CMUX_SOCKET_PATH is honored. Modern cmux stores the socket under the OS app
 * data dir (e.g. macOS `~/Library/Application Support/cmux/cmux.sock`); older
 * builds used `/tmp`. We probe both so the MCP server finds it even when it
 * did not inherit CMUX_SOCKET_PATH from the launching shell.
 */
function cmuxSocketCandidates(): string[] {
  const home = homedir();
  const appSupport = join(home, "Library", "Application Support", "cmux");
  const xdgData = process.env.XDG_DATA_HOME
    ? join(process.env.XDG_DATA_HOME, "cmux")
    : join(home, ".local", "share", "cmux");

  const candidates: (string | undefined)[] = [process.env.CMUX_SOCKET_PATH];
  for (const name of SOCKET_NAMES) {
    candidates.push(join(appSupport, name));
    candidates.push(join(xdgData, name));
    candidates.push(join("/tmp", name));
  }
  return candidates.filter((path): path is string => Boolean(path));
}

export const TEAM_WINDOW_TITLE = "cursor-teams";

export function resolveCmuxSocketPath(): string | null {
  for (const path of cmuxSocketCandidates()) {
    if (existsSync(path)) return path;
  }
  return null;
}

export async function probeCmuxSocket(socketPath: string): Promise<boolean> {
  try {
    const { connect } = await import("node:net");
    return await new Promise((resolve) => {
      const socket = connect(socketPath);
      const request = JSON.stringify({
        id: "cursor-teams-probe",
        method: "workspace.list",
        params: {},
      });

      let buffer = "";
      const finish = (ok: boolean) => {
        socket.removeAllListeners();
        socket.destroy();
        resolve(ok);
      };

      const timer = setTimeout(() => finish(false), 2000);

      socket.on("connect", () => {
        socket.write(request + "\n");
      });

      socket.on("data", (chunk: Buffer) => {
        buffer += chunk.toString("utf8");
        for (const line of buffer.split("\n")) {
          if (!line.trim()) continue;
          try {
            const response = JSON.parse(line) as { id?: string; ok?: boolean };
            if (response.id === "cursor-teams-probe") {
              clearTimeout(timer);
              finish(response.ok !== false);
              return;
            }
          } catch {
            // keep reading
          }
        }
      });

      socket.on("error", () => {
        clearTimeout(timer);
        finish(false);
      });
    });
  } catch {
    return false;
  }
}

export async function isTmuxAvailable(): Promise<boolean> {
  if (process.env.TMUX) return true;
  try {
    await execFileAsync("tmux", ["display-message", "-p", "#{session_name}"], {
      env: process.env,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * True when the MCP process is running inside (a descendant of) a cmux surface.
 * cmux injects these into every terminal it owns, so they're inherited by the
 * cursor-agent leader and the MCP child it spawns — no manual env setup needed.
 */
export function isCmuxEnvironment(): boolean {
  return Boolean(
    process.env.CMUX_WORKSPACE_ID ||
      process.env.CMUX_SURFACE_ID ||
      process.env.CMUX_SOCKET_PATH,
  );
}

export type SplitDirection = "left" | "right" | "up" | "down";

function normalizeDirection(
  value: string | undefined,
  fallback: SplitDirection,
): SplitDirection {
  switch (value?.toLowerCase()) {
    case "left":
      return "left";
    case "right":
    case "horizontal":
      return "right";
    case "up":
      return "up";
    case "down":
    case "vertical":
      return "down";
    default:
      return fallback;
  }
}

/**
 * Direction used to peel the teammate area off the orchestrator's surface
 * (first teammate only). Default `right`: teammates sit beside the leader.
 */
export function resolveSeparateDirection(): SplitDirection {
  return normalizeDirection(process.env.CURSOR_TEAMS_SEPARATE_DIRECTION, "right");
}

/**
 * Direction used to stack each subsequent teammate relative to the previous
 * one. Default `down`: teammates stack vertically so you can watch them all.
 */
export function resolveStackDirection(): SplitDirection {
  return normalizeDirection(process.env.CURSOR_TEAMS_SPLIT_DIRECTION, "down");
}
