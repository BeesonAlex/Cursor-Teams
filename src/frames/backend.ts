import { CmuxFrameBackend } from "./cmux.js";
import { InlineFrameBackend } from "./inline.js";
import { TmuxFrameBackend } from "./tmux.js";
import { WindowsFrameBackend } from "./windows.js";
import {
  isCmuxEnvironment,
  isTmuxAvailable,
  probeCmuxSocket,
  resolveCmuxSocketPath,
} from "./detect.js";

export interface PaneHandle {
  id: string;
  backend: string;
  /** Opaque handle for close() — pane id, surface id, etc. */
  ref?: string;
}

export interface FrameBackend {
  readonly name: string;
  /** Create or focus the shared team container (workspace/window). */
  ensureTeamSession?(cwd: string): Promise<void>;
  split(title: string): Promise<PaneHandle>;
  runViewer(
    teammateId: string,
    socketPath: string,
    role: string,
  ): Promise<PaneHandle>;
  close(handle: PaneHandle): Promise<void>;
}

export async function detectFrameBackend(): Promise<FrameBackend> {
  const forced = process.env.CURSOR_TEAMS_FRAME?.toLowerCase();
  if (forced === "inline") return new InlineFrameBackend();
  if (forced === "terminal" || forced === "windows") {
    return new WindowsFrameBackend();
  }
  if (forced === "tmux") return new TmuxFrameBackend();

  const cmuxSocket = resolveCmuxSocketPath();
  if (cmuxSocket && (forced === "cmux" || !forced)) {
    // When we're a descendant of a cmux surface, cmux's default "cmux-only"
    // socket mode already accepts us — no automation mode, no probe needed.
    // Otherwise (e.g. launched from the Cursor UI) we probe to confirm the
    // socket is reachable before committing to it.
    if (forced === "cmux" || isCmuxEnvironment() || (await probeCmuxSocket(cmuxSocket))) {
      return new CmuxFrameBackend(cmuxSocket);
    }
  }

  if (forced === "cmux") {
    throw new Error(
      "CURSOR_TEAMS_FRAME=cmux but no reachable cmux socket was found. " +
        "Start cmux, or set CMUX_SOCKET_PATH / CMUX_SOCKET_MODE=automation.",
    );
  }

  if (!forced && (await isTmuxAvailable())) {
    return new TmuxFrameBackend();
  }

  // Last resort that is still *visible*: open native terminal windows.
  return new WindowsFrameBackend();
}

export function createInlineFallback(): FrameBackend {
  return new InlineFrameBackend();
}
