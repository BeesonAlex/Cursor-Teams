import { z } from "zod";
import type { TeamManager } from "../teams/manager.js";

export const spawnTeammateSchema = {
  role: z.string().describe("Role name for the teammate (e.g. researcher, coder)"),
  model: z.string().describe("Model id for this teammate (e.g. composer-2.5)"),
  systemPrompt: z.string().describe("System prompt defining the teammate's behavior"),
};

export const messageTeammateSchema = {
  to: z.string().describe("Teammate id from spawn_teammate"),
  body: z.string().describe("Message body to send to the teammate"),
  wait: z
    .boolean()
    .describe(
      "If true, block until the teammate's run finishes and return its text. If false, dispatch async.",
    ),
};

export const setTeamModeSchema = {
  mode: z
    .enum(["waterfall", "parallel"])
    .describe(
      "waterfall: only the lead routes messages (default). parallel: teammates may message each other directly (lead is CC'd).",
    ),
};

export function registerTeamTools(
  server: {
    tool: (
      name: string,
      description: string,
      schema: Record<string, z.ZodType>,
      handler: (args: Record<string, unknown>) => Promise<unknown>,
    ) => void;
  },
  manager: TeamManager,
): void {
  server.tool(
    "spawn_teammate",
    "Spawn a new teammate sub-agent with its own model and system prompt. Opens a pane viewer for its transcript.",
    spawnTeammateSchema,
    async (args) =>
      manager.spawnTeammate({
        role: args.role as string,
        model: args.model as string,
        systemPrompt: args.systemPrompt as string,
      }),
  );

  server.tool(
    "message_teammate",
    "Send a message to a teammate (@mention primitive). wait:true blocks until done; wait:false dispatches async.",
    messageTeammateSchema,
    async (args) =>
      manager.messageTeammate({
        to: args.to as string,
        body: args.body as string,
        wait: args.wait as boolean,
      }),
  );

  server.tool(
    "set_team_mode",
    "Set team collaboration mode. waterfall = lead routes all messages; parallel = teammates may message each other (lead is CC'd on every exchange).",
    setTeamModeSchema,
    async (args) =>
      manager.setTeamMode(args.mode as "waterfall" | "parallel"),
  );

  server.tool(
    "team_activity",
    "Return peer-to-peer exchanges between teammates since the last poll/team_activity call. Use to monitor and steer cross-talk.",
    {},
    async () => manager.teamActivity(),
  );

  server.tool(
    "poll",
    "Non-blocking check for async teammate results that have settled since the last poll. Also returns peer_activity when teammates messaged each other.",
    {},
    async () => manager.poll(),
  );

  server.tool(
    "collect",
    "Block until all outstanding async teammate runs settle, then return all results. Also returns peer_activity when applicable.",
    {},
    async () => manager.collect(),
  );

  server.tool(
    "list_teammates",
    "List all active teammates with their id, role, model, status, and current team_mode.",
    {},
    async () => manager.listTeammates(),
  );

  server.tool(
    "disband",
    "Dispose all teammates, close panes, and clean up the team session.",
    {},
    async () => manager.disband(),
  );
}
