/**
 * SDK isolation boundary — the only module that imports @cursor/sdk.
 * Swap this module when the SDK reaches GA.
 */
import {
  Agent,
  JsonlLocalAgentStore,
  type LocalAgentStore,
  type Run,
  type SDKAgent,
  type SDKCustomTool,
  type SDKMessage,
  type SettingSource,
} from "@cursor/sdk";
import {
  type AuthContext,
  wrapSdkError,
} from "../auth/credentials.js";
import type { TranscriptEvent } from "../types.js";

/** Load project + user Cursor config (MCP, hooks, subagents) for teammates. */
const TEAMMATE_SETTING_SOURCES: SettingSource[] = ["project", "user"];

export type { SDKAgent, Run, LocalAgentStore };

export function createStore(dir: string): JsonlLocalAgentStore {
  return new JsonlLocalAgentStore(dir);
}

export interface SpawnAgentOptions {
  apiKey: string;
  model: string;
  cwd: string;
  store: LocalAgentStore;
  name?: string;
  authContext?: AuthContext;
  teammate?: { id: string; role: string };
  customTools?: Record<string, SDKCustomTool>;
}

export async function spawnAgent(
  options: SpawnAgentOptions,
): Promise<SDKAgent> {
  try {
    return await Agent.create({
      apiKey: options.apiKey,
      model: { id: options.model },
      name: options.name,
      local: {
        cwd: options.cwd,
        store: options.store,
        settingSources: TEAMMATE_SETTING_SOURCES,
        customTools: options.customTools,
      },
    });
  } catch (err) {
    throw wrapSdkError(
      err,
      options.authContext ?? "teammate-spawn",
      options.teammate,
    );
  }
}

export async function resumeAgent(
  agentId: string,
  options: {
    apiKey: string;
    store: LocalAgentStore;
    cwd: string;
    authContext?: AuthContext;
    teammate?: { id: string; role: string };
  },
): Promise<SDKAgent> {
  try {
    return await Agent.resume(agentId, {
      apiKey: options.apiKey,
      local: {
        cwd: options.cwd,
        store: options.store,
        settingSources: TEAMMATE_SETTING_SOURCES,
      },
    });
  } catch (err) {
    throw wrapSdkError(
      err,
      options.authContext ?? "teammate-spawn",
      options.teammate,
    );
  }
}

export async function send(
  agent: SDKAgent,
  body: string,
  opts?: { authContext?: AuthContext; teammate?: { id: string; role: string } },
): Promise<Run> {
  try {
    return await agent.send(body);
  } catch (err) {
    throw wrapSdkError(
      err,
      opts?.authContext ?? "teammate-message",
      opts?.teammate,
    );
  }
}

export function mapSdkMessage(
  event: SDKMessage,
  role?: string,
): TranscriptEvent | null {
  const timestamp = Date.now();

  switch (event.type) {
    case "assistant": {
      const text = event.message.content
        .filter((b): b is { type: "text"; text: string } => b.type === "text")
        .map((b) => b.text)
        .join("");
      if (!text) return null;
      return { type: "assistant", role, text, timestamp };
    }
    case "thinking":
      return { type: "thinking", role, text: event.text, timestamp };
    case "tool_call":
      return {
        type: "tool_call",
        role,
        text: `[${event.name}] ${event.status}`,
        meta: {
          callId: event.call_id,
          name: event.name,
          status: event.status,
        },
        timestamp,
      };
    case "status":
      return {
        type: "status",
        role,
        text: event.message ?? event.status,
        meta: { status: event.status },
        timestamp,
      };
    case "task":
      return {
        type: "task",
        role,
        text: event.text ?? event.status ?? "",
        timestamp,
      };
    case "user": {
      const text = event.message.content
        .filter((b): b is { type: "text"; text: string } => b.type === "text")
        .map((b) => b.text)
        .join("");
      if (!text) return null;
      return { type: "user", role, text, timestamp };
    }
    case "system":
      return {
        type: "system",
        role,
        text: event.subtype ?? "init",
        meta: { model: event.model, tools: event.tools },
        timestamp,
      };
    default:
      return null;
  }
}

export async function streamRun(
  run: Run,
  onEvent: (event: TranscriptEvent) => void,
  role?: string,
): Promise<void> {
  for await (const sdkEvent of run.stream()) {
    const mapped = mapSdkMessage(sdkEvent, role);
    if (mapped) onEvent(mapped);
  }
}

export async function waitText(run: Run): Promise<{
  status: "finished" | "error" | "cancelled";
  text?: string;
}> {
  const result = await run.wait();
  return {
    status: result.status,
    text: result.result,
  };
}

export async function cancelRun(run: Run): Promise<void> {
  if (run.supports("cancel")) {
    await run.cancel();
  }
}

export async function dispose(agent: SDKAgent): Promise<void> {
  await agent[Symbol.asyncDispose]();
}
