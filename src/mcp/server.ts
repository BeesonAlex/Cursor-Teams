import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { TeamsAuthError } from "../auth/credentials.js";
import { loadConfig } from "../config.js";
import { TeamManager } from "../teams/manager.js";
import { registerTeamTools } from "./tools.js";

export async function runMcp(): Promise<void> {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    const message =
      err instanceof TeamsAuthError
        ? err.message
        : err instanceof Error
          ? err.message
          : String(err);
    // stderr only — stdout is reserved for MCP protocol
    console.error(message);
    process.exit(1);
  }

  const manager = new TeamManager(config);

  const server = new McpServer({
    name: "cursor-teams",
    version: "0.1.0",
  });

  registerTeamTools(
    {
      tool: (name, description, schema, handler) => {
        server.tool(name, description, schema, async (args) => {
          try {
            const result = await handler(args);
            return {
              content: [
                {
                  type: "text" as const,
                  text: JSON.stringify(result, null, 2),
                },
              ],
            };
          } catch (err: unknown) {
            const message = err instanceof Error ? err.message : String(err);
            return {
              content: [{ type: "text" as const, text: message }],
              isError: true,
            };
          }
        });
      },
    },
    manager,
  );

  const cleanup = async () => {
    await manager.dispose();
    process.exit(0);
  };

  process.stdin.on("end", () => void cleanup());
  process.on("SIGINT", () => void cleanup());
  process.on("SIGTERM", () => void cleanup());

  const transport = new StdioServerTransport();
  await server.connect(transport);
}
