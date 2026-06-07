import { existsSync } from "node:fs";
import { platform } from "node:os";
import { detectFrameBackend } from "../frames/backend.js";
import {
  isCmuxEnvironment,
  isTmuxAvailable,
  probeCmuxSocket,
  resolveCmuxSocketPath,
} from "../frames/detect.js";

export async function runDoctor(): Promise<void> {
  const os = platform();
  const cmuxSocket = resolveCmuxSocketPath();
  const inCmux = isCmuxEnvironment();
  const socketExists = cmuxSocket ? existsSync(cmuxSocket) : false;
  const socketReachable = cmuxSocket ? await probeCmuxSocket(cmuxSocket) : false;
  const tmux = await isTmuxAvailable();
  const backend = await detectFrameBackend();

  const lines: string[] = [
    "cursor-teams doctor",
    "===================",
    `platform: ${os}`,
    `cmux_environment: ${inCmux}`,
    `CMUX_WORKSPACE_ID: ${process.env.CMUX_WORKSPACE_ID ?? "(unset)"}`,
    `CMUX_SURFACE_ID: ${process.env.CMUX_SURFACE_ID ?? "(unset)"}`,
    `CMUX_SOCKET_PATH: ${process.env.CMUX_SOCKET_PATH ?? "(unset)"}`,
    `resolved_socket: ${cmuxSocket ?? "(none)"}`,
    `socket_file_exists: ${socketExists}`,
    `socket_reachable: ${socketReachable}`,
    `tmux_available: ${tmux}`,
    `selected_backend: ${backend.name}`,
    "",
    "Remediation:",
  ];

  if (inCmux && !cmuxSocket) {
    lines.push(
      "- cmux detected but no socket file found. Enable the Socket API in cmux Settings and restart cmux.",
      "- When running inside cmux, default 'cmux processes only' mode is enough — automation mode is NOT required.",
      "- Prefer: cursor-teams agent   (instead of cursor-agent) to pin cmux pane spawning.",
    );
  } else if (inCmux && cmuxSocket && !socketReachable) {
    lines.push(
      `- Socket exists at ${cmuxSocket} but is not reachable from this process.`,
      "- Restart cmux after enabling the Socket API.",
      "- If launching from outside cmux (e.g. Cursor IDE), restart cmux with CMUX_SOCKET_MODE=allowAll.",
    );
  } else if (backend.name === "terminal") {
    lines.push(
      "- Teammates will open in separate native terminal windows.",
      "- For cmux split panes: run `cursor-teams agent` inside cmux with the socket API enabled.",
    );
  } else {
    lines.push(`- Backend ${backend.name} should open in-terminal viewers on spawn.`);
  }

  console.log(lines.join("\n"));
}
