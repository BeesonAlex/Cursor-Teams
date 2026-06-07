import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { platform } from "node:os";
import type { FrameBackend, PaneHandle } from "./backend.js";
import { InlineFrameBackend } from "./inline.js";

const execFileAsync = promisify(execFile);

/**
 * Plain-terminal backend: when there's no multiplexer, each teammate opens in
 * its OWN terminal window so you can arrange them however you like.
 */
export class WindowsFrameBackend implements FrameBackend {
  readonly name = "terminal";
  private inline = new InlineFrameBackend();
  /** Maps teammate id -> macOS Terminal window id for close(). */
  private windowIds = new Map<string, number>();

  async ensureTeamSession(_cwd: string): Promise<void> {}

  async split(title: string): Promise<PaneHandle> {
    return { id: randomUUID(), backend: this.name, ref: title };
  }

  async runViewer(
    teammateId: string,
    socketPath: string,
    role: string,
  ): Promise<PaneHandle> {
    const cmd = `cursor-teams view ${teammateId}; exit`;
    const env = { ...process.env, CURSOR_TEAMS_SOCKET: socketPath };
    const windowId = await this.launchTerminal(cmd, env, role);

    if (windowId === null) {
      return this.inline.runViewer(teammateId, socketPath, role);
    }

    this.windowIds.set(teammateId, windowId);
    return { id: teammateId, backend: this.name, ref: String(windowId) };
  }

  async close(handle: PaneHandle): Promise<void> {
    const os = platform();
    if (os !== "darwin" || !handle.ref) return;

    const windowId = Number(handle.ref);
    if (!Number.isFinite(windowId)) return;

    this.windowIds.delete(handle.id);
    const script = `
      tell application "Terminal"
        try
          close window id ${windowId}
        end try
      end tell
    `;
    await execFileAsync("osascript", ["-e", script]).catch(() => {});
  }

  private escapeAppleScript(value: string): string {
    return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  }

  private async launchTerminal(
    command: string,
    env: NodeJS.ProcessEnv,
    title: string,
  ): Promise<number | null> {
    const os = platform();

    try {
      if (os === "darwin") {
        const socketExport = `export CURSOR_TEAMS_SOCKET='${env.CURSOR_TEAMS_SOCKET}';`;
        const fullCommand = this.escapeAppleScript(`${socketExport} ${command}`);
        const tabTitle = this.escapeAppleScript(`cursor-teams: ${title}`);

        const script = `
          tell application "Terminal"
            set newTab to do script "${fullCommand}"
            set custom title of newTab to "${tabTitle}"
            set winId to id of front window
            activate
            return winId
          end tell
        `;

        const { stdout } = await execFileAsync("osascript", ["-e", script]);
        const windowId = Number(stdout.trim());
        return Number.isFinite(windowId) ? windowId : null;
      }

      if (os === "linux") {
        const child = spawn(
          "x-terminal-emulator",
          [
            "-e",
            "bash",
            "-lc",
            `export CURSOR_TEAMS_SOCKET='${env.CURSOR_TEAMS_SOCKET}'; ${command}`,
          ],
          { env, detached: true, stdio: "ignore" },
        );
        child.unref();
        return 0;
      }

      if (os === "win32") {
        spawn(
          "cmd.exe",
          [
            "/c",
            "start",
            title,
            "cmd",
            "/c",
            `set CURSOR_TEAMS_SOCKET=${env.CURSOR_TEAMS_SOCKET} && ${command}`,
          ],
          { env, detached: true, stdio: "ignore" },
        ).unref();
        return 0;
      }
    } catch {
      return null;
    }

    return null;
  }
}
