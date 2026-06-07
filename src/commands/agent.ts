import { spawn } from "node:child_process";
import { platform } from "node:os";
import {
  isCmuxEnvironment,
  probeCmuxSocket,
  resolveCmuxSocketPath,
} from "../frames/detect.js";

function findCursorAgent(): string {
  return process.env.CURSOR_AGENT_BIN ?? "cursor-agent";
}

async function resolveCmuxSocket(): Promise<string | null> {
  const path = resolveCmuxSocketPath();
  if (!path) return null;
  if (isCmuxEnvironment() || (await probeCmuxSocket(path))) return path;
  return null;
}

export async function runAgent(forwardedArgs: string[]): Promise<void> {
  const os = platform();
  let args = [...forwardedArgs];
  const env: NodeJS.ProcessEnv = { ...process.env };

  const tmuxCompat = args[0] === "--tmux-compat";
  if (tmuxCompat) {
    args = args.slice(1);
    env.CURSOR_TEAMS_FRAME = "tmux";
    if (isCmuxEnvironment()) {
      env.TMUX = env.TMUX ?? "/tmp/cmux-tmux-compat.sock";
      if (process.env.CMUX_SURFACE_ID) {
        env.TMUX_PANE = process.env.CMUX_SURFACE_ID;
      }
    }
    console.error(
      "[cursor-teams] --tmux-compat: using tmux backend (cmux shim path when inside cmux).",
    );
  } else {
    const cmuxSocket = await resolveCmuxSocket();
    if (cmuxSocket) {
      env.CURSOR_TEAMS_FRAME = "cmux";
      env.CMUX_SOCKET_PATH = cmuxSocket;
      console.error(
        `[cursor-teams] Launching cursor-agent with cmux backend (socket: ${cmuxSocket})`,
      );
    } else if (isCmuxEnvironment()) {
      console.error(
        "[cursor-teams] cmux environment detected but socket API is unreachable.",
      );
      console.error(
        "  Enable Socket API in cmux Settings, restart cmux, then retry.",
      );
      console.error(
        "  Teammates will fall back to native terminal windows until fixed.",
      );
    } else if (os === "darwin" || os === "linux" || os === "win32") {
      env.CURSOR_TEAMS_FRAME = env.CURSOR_TEAMS_FRAME ?? "terminal";
    }
  }

  const bin = findCursorAgent();
  const child = spawn(bin, args, {
    env,
    stdio: "inherit",
  });

  child.on("error", (err) => {
    console.error(
      `Failed to launch ${bin}: ${err.message}\nIs cursor-agent on your PATH?`,
    );
    process.exit(1);
  });

  child.on("exit", (code, signal) => {
    if (signal) process.kill(process.pid, signal);
    process.exit(code ?? 0);
  });
}
