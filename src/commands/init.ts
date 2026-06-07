import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ensureApiKeyFile } from "../auth/key-file.js";
import {
  isCmuxEnvironment,
  resolveCmuxSocketPath,
} from "../frames/detect.js";

function assetsDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const distAssets = join(here, "assets");
  if (existsSync(distAssets)) return distAssets;
  return join(here, "..", "assets");
}

/** Absolute path to this CLI — reliable when cursor-agent PATH differs from your shell. */
function resolveCliCommand(): string {
  return fileURLToPath(import.meta.url);
}

function buildCursorTeamsMcpEntry(apiKeyFile: string): {
  entry: Record<string, unknown>;
  cmuxSocket: string | null;
} {
  const env: Record<string, string> = {
    CURSOR_API_KEY_FILE: apiKeyFile,
  };

  // Bake the cmux socket into the MCP env so the server connects regardless of
  // how cursor-agent is launched (the IDE/GUI does not inherit the shell's
  // CMUX_SOCKET_PATH). Only when cmux is actually present.
  const cmuxSocket =
    isCmuxEnvironment() || resolveCmuxSocketPath()
      ? resolveCmuxSocketPath()
      : null;
  if (cmuxSocket) {
    env.CMUX_SOCKET_PATH = cmuxSocket;
    env.CURSOR_TEAMS_FRAME = "cmux";
  }

  return {
    entry: {
      command: resolveCliCommand(),
      args: ["mcp"],
      env,
    },
    cmuxSocket,
  };
}

function mergeMcpConfig(
  mcpPath: string,
  entry: Record<string, unknown>,
): void {
  let config: { mcpServers?: Record<string, unknown> };

  if (existsSync(mcpPath)) {
    config = JSON.parse(readFileSync(mcpPath, "utf8")) as {
      mcpServers?: Record<string, unknown>;
    };
    config.mcpServers = {
      ...config.mcpServers,
      "cursor-teams": {
        ...(config.mcpServers?.["cursor-teams"] as Record<string, unknown>),
        ...entry,
      },
    };
    writeFileSync(mcpPath, JSON.stringify(config, null, 2) + "\n");
    console.log(`Updated cursor-teams in ${mcpPath}`);
  } else {
    config = { mcpServers: { "cursor-teams": entry } };
    writeFileSync(mcpPath, JSON.stringify(config, null, 2) + "\n");
    console.log(`Wrote ${mcpPath}`);
  }
}

export async function runInit(targetDir: string): Promise<void> {
  const resolved = join(targetDir);
  const cursorDir = join(resolved, ".cursor");
  const skillsDir = join(cursorDir, "skills", "teams");
  const mcpPath = join(cursorDir, "mcp.json");
  const skillPath = join(skillsDir, "SKILL.md");

  mkdirSync(skillsDir, { recursive: true });

  const keyResult = ensureApiKeyFile();
  if (keyResult.created) {
    console.log(
      `Saved teammate API key to ${keyResult.path} (from CURSOR_API_KEY in this shell)`,
    );
  } else {
    console.log(`Teammate API key: ${keyResult.path}`);
  }

  const assets = assetsDir();
  copyFileSync(join(assets, "SKILL.md"), skillPath);
  console.log(`Wrote ${skillPath}`);

  const { entry, cmuxSocket } = buildCursorTeamsMcpEntry(keyResult.path);
  mergeMcpConfig(mcpPath, entry);

  if (cmuxSocket) {
    console.log(
      `Detected cmux — teammates will open as split panes (socket: ${cmuxSocket}).`,
    );
  } else {
    console.log(
      "No cmux socket detected — teammates will open in separate terminal windows. " +
        "Enable the cmux Socket API and re-run init for split panes.",
    );
  }

  console.log("\nDone. Restart cursor-agent to pick up the MCP server and skill.");
  console.log(
    "In agent, run /mcp list — cursor-teams should show 8 tools.",
  );
}
