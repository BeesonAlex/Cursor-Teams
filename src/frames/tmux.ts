import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { FrameBackend, PaneHandle } from "./backend.js";
import { TEAM_WINDOW_TITLE, resolveStackDirection } from "./detect.js";

const execFileAsync = promisify(execFile);

/**
 * tmux layout: teammates live in a dedicated `cursor-teams` window (separate
 * from the leader's window) and stack vertically — each new teammate splits
 * under the previous one so you can watch them all at once.
 */
export class TmuxFrameBackend implements FrameBackend {
  readonly name = "tmux";
  private windowReady = false;
  private viewerCount = 0;
  private lastPaneId?: string;

  private async tmux(...args: string[]): Promise<string> {
    const { stdout } = await execFileAsync("tmux", args, {
      env: process.env,
    });
    return stdout.trim();
  }

  /** Stacked teammates use a horizontal divider (`-v`); side-by-side uses `-h`. */
  private stackFlag(): string {
    const dir = resolveStackDirection();
    return dir === "left" || dir === "right" ? "-h" : "-v";
  }

  async ensureTeamSession(_cwd: string): Promise<void> {
    if (this.windowReady) return;

    const windows = await this.tmux("list-windows", "-F", "#{window_name}");
    if (!windows.split("\n").includes(TEAM_WINDOW_TITLE)) {
      await this.tmux("new-window", "-n", TEAM_WINDOW_TITLE);
    } else {
      await this.tmux("select-window", "-t", TEAM_WINDOW_TITLE);
    }

    this.windowReady = true;
  }

  async split(title: string): Promise<PaneHandle> {
    const target = this.lastPaneId ?? TEAM_WINDOW_TITLE;
    const paneId = await this.tmux(
      "split-window",
      this.stackFlag(),
      "-t",
      target,
      "-P",
      "-F",
      "#{pane_id}",
      "-n",
      title,
    );
    this.lastPaneId = paneId;
    return { id: paneId, backend: this.name, ref: paneId };
  }

  async runViewer(
    teammateId: string,
    socketPath: string,
    role: string,
  ): Promise<PaneHandle> {
    const title = `cursor-teams: ${role}`;
    let pane: PaneHandle;
    if (this.viewerCount === 0) {
      const paneId = (
        await this.tmux(
          "list-panes",
          "-t",
          TEAM_WINDOW_TITLE,
          "-F",
          "#{pane_id}",
        )
      ).split("\n")[0];
      pane = { id: paneId ?? "", backend: this.name, ref: paneId };
      this.lastPaneId = paneId;
    } else {
      pane = await this.split(title);
    }

    if (!pane.ref) {
      throw new Error("tmux could not resolve a pane for teammate viewer");
    }

    this.viewerCount += 1;

    const cmd = `export CURSOR_TEAMS_SOCKET='${socketPath}'; cursor-teams view ${teammateId}`;
    await this.tmux("select-window", "-t", TEAM_WINDOW_TITLE);
    await this.tmux("select-pane", "-t", pane.ref);
    await this.tmux("send-keys", "-t", pane.ref, cmd, "Enter");
    return pane;
  }

  async close(handle: PaneHandle): Promise<void> {
    if (handle.ref) {
      await this.tmux("kill-pane", "-t", handle.ref).catch(() => {});
      if (this.lastPaneId === handle.ref) this.lastPaneId = undefined;
      this.viewerCount = Math.max(0, this.viewerCount - 1);
    }
  }
}
