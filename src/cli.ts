import { runInit } from "./commands/init.js";
import { runSetup } from "./commands/setup.js";
import { runMcp } from "./mcp/server.js";
import { runView } from "./commands/view.js";
import { runDoctor } from "./commands/doctor.js";
import { runAgent } from "./commands/agent.js";

const USAGE = `cursor-teams — agent teams for Cursor CLI

Usage:
  cursor-teams setup            Save teammate API key to ~/.cursor/api-key (once)
  cursor-teams init [dir]       Drop .cursor config into a workspace (wires MCP auth)
  cursor-teams agent [...args]  Launch cursor-agent with cmux/terminal viewer env configured
  cursor-teams doctor           Diagnose frame backend selection (cmux/tmux/terminal)
  cursor-teams mcp              Start the teams MCP server (stdio)
  cursor-teams view <id>        Render a teammate's streamed transcript

Quick start (per project):
  export CURSOR_API_KEY="crsr_..."   # once, in this terminal
  cursor-teams init                  # saves key + writes .cursor/mcp.json
  cursor-teams agent                 # inside cmux: spawns teammates as split panes

Environment:
  CURSOR_API_KEY              User API key (read by setup/init, then saved to file)
  CURSOR_API_KEY_FILE         Path to a file containing the API key
  CURSOR_TEAMS_SESSION        Optional session id (default: random UUID)
  CURSOR_TEAMS_FRAME          Force viewer backend: cmux, tmux, terminal, inline
  CURSOR_TEAMS_SPLIT_DIRECTION  How teammates stack: down (default) or right
  CURSOR_TEAMS_SEPARATE_DIRECTION  Teammate column vs leader: right (default), left, up, down
  CMUX_SOCKET_PATH            cmux control socket (auto-set by cmux; /tmp/cmux.sock)
  CMUX_SOCKET_MODE            Only when launching outside cmux — set to allowAll
  TMUX                        tmux backend (auto-detected when server is reachable)

Auth note:
  cursor-agent login covers the leader only. Teammates need a User API Key.
  init wires .cursor/mcp.json so the MCP server gets the key even when agent
  is launched from the Cursor UI (which does not load ~/.zshrc).
`;

async function main(): Promise<void> {
  const [, , command, ...args] = process.argv;

  switch (command) {
    case "setup":
      await runSetup();
      break;
    case "init":
      await runInit(args[0] ?? process.cwd());
      break;
    case "agent":
      await runAgent(args);
      break;
    case "doctor":
      await runDoctor();
      break;
    case "mcp":
      await runMcp();
      break;
    case "view": {
      const id = args[0];
      if (!id) {
        console.error("Usage: cursor-teams view <teammate-id>");
        process.exit(1);
      }
      await runView(id);
      break;
    }
    case undefined:
    case "help":
    case "--help":
    case "-h":
      console.log(USAGE);
      break;
    default:
      console.error(`Unknown command: ${command}\n`);
      console.log(USAGE);
      process.exit(1);
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(message);
  process.exit(1);
});
