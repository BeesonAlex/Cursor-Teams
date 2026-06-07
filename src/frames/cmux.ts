import type { FrameBackend, PaneHandle } from "./backend.js";
import {
  resolveSeparateDirection,
  resolveStackDirection,
  type SplitDirection,
} from "./detect.js";
import { CmuxRpcClient, pickId } from "./cmux-rpc.js";

/**
 * cmux layout for a team:
 *
 *   +----------------+----------------+
 *   |                |   teammate 1   |
 *   |                +----------------+
 *   |  orchestrator  |   teammate 2   |
 *   |   (untouched)  +----------------+
 *   |                |   teammate 3   |
 *   +----------------+----------------+
 *
 * Teammates live in the SAME workspace as the leader. The first teammate peels
 * a split off the leader's surface (default: to the right); each subsequent
 * teammate stacks under the previous one (default: down). The leader's own
 * surface is never reused, so its transcript stays put.
 */
export class CmuxFrameBackend implements FrameBackend {
  readonly name = "cmux";
  private readonly rpc: CmuxRpcClient;
  private workspaceId?: string;
  /** The leader's surface — anchor we split the first teammate from. */
  private orchestratorSurfaceId?: string;
  /** Most recently created teammate surface — next teammate stacks under it. */
  private lastTeammateSurfaceId?: string;

  constructor(private readonly socketPath: string) {
    this.rpc = new CmuxRpcClient(socketPath);
  }

  async ensureTeamSession(_cwd: string): Promise<void> {
    if (this.workspaceId && this.orchestratorSurfaceId) return;

    const caller: Record<string, string> = {};
    if (process.env.CMUX_WORKSPACE_ID) {
      caller.workspace_id = process.env.CMUX_WORKSPACE_ID;
    }
    if (process.env.CMUX_SURFACE_ID) {
      caller.surface_id = process.env.CMUX_SURFACE_ID;
    }

    // system.identify resolves the leader's window/workspace/focused surface.
    const identity = await this.rpc
      .request(
        "system.identify",
        Object.keys(caller).length ? { caller } : {},
      )
      .catch(() => ({}) as Record<string, unknown>);

    this.workspaceId =
      pickId(identity, "workspace_id", "workspace_ref") ??
      process.env.CMUX_WORKSPACE_ID ??
      (await this.resolveCurrentWorkspace());

    if (!this.workspaceId) {
      throw new Error("cmux: could not resolve the current workspace");
    }

    const focused =
      (identity.focused as Record<string, unknown> | undefined) ?? {};
    this.orchestratorSurfaceId =
      pickId(focused, "surface_id", "surface_ref") ??
      process.env.CMUX_SURFACE_ID ??
      (await this.resolveFirstSurface(this.workspaceId));

    if (!this.orchestratorSurfaceId) {
      throw new Error("cmux: could not resolve the leader's surface to split from");
    }
  }

  private async resolveCurrentWorkspace(): Promise<string | undefined> {
    const current = await this.rpc
      .request("workspace.current")
      .catch(() => ({}) as Record<string, unknown>);
    const id = pickId(current, "workspace_id", "workspace_ref", "id");
    if (id) return id;

    const listed = await this.rpc
      .request("workspace.list")
      .catch(() => ({}) as Record<string, unknown>);
    const workspaces = Array.isArray(listed.workspaces)
      ? (listed.workspaces as Record<string, unknown>[])
      : [];
    const selected = workspaces.find((w) => w.selected === true) ?? workspaces[0];
    return selected ? pickId(selected, "id", "ref", "workspace_id") : undefined;
  }

  private async resolveFirstSurface(
    workspaceId: string,
  ): Promise<string | undefined> {
    const surfaces = await this.rpc
      .request("surface.list", { workspace_id: workspaceId })
      .catch(() => ({}) as Record<string, unknown>);
    const list = Array.isArray(surfaces.surfaces)
      ? (surfaces.surfaces as Record<string, unknown>[])
      : [];
    return list[0]
      ? pickId(list[0], "surface_id", "surface_ref", "id")
      : undefined;
  }

  private async splitFrom(
    sourceSurfaceId: string,
    direction: SplitDirection,
  ): Promise<string> {
    const result = await this.rpc.request("surface.split", {
      surface_id: sourceSurfaceId,
      workspace_id: this.workspaceId,
      direction,
    });
    const surfaceId =
      pickId(result, "surface_id", "surface_ref", "id") ??
      pickId(
        (result.surface as Record<string, unknown>) ?? {},
        "surface_id",
        "surface_ref",
        "id",
      );
    if (!surfaceId) {
      throw new Error("cmux surface.split did not return a surface id");
    }
    return surfaceId;
  }

  async split(_title: string): Promise<PaneHandle> {
    if (!this.orchestratorSurfaceId) {
      throw new Error("cmux team session not initialized");
    }
    const source = this.lastTeammateSurfaceId ?? this.orchestratorSurfaceId;
    const direction = this.lastTeammateSurfaceId
      ? resolveStackDirection()
      : resolveSeparateDirection();
    const surfaceId = await this.splitFrom(source, direction);
    this.lastTeammateSurfaceId = surfaceId;
    return { id: surfaceId, backend: this.name, ref: surfaceId };
  }

  async runViewer(
    teammateId: string,
    socketPath: string,
    role: string,
  ): Promise<PaneHandle> {
    const pane = await this.split(`cursor-teams: ${role}`);

    const cmd = `export CURSOR_TEAMS_SOCKET='${socketPath}'; cursor-teams view ${teammateId}`;
    await this.rpc.request("surface.send_text", {
      workspace_id: this.workspaceId,
      surface_id: pane.ref,
      text: `${cmd}\n`,
    });

    // surface.rename does not exist in the cmux API; tabs are renamed via tab.action.
    await this.rpc
      .request("tab.action", {
        workspace_id: this.workspaceId,
        surface_id: pane.ref,
        action: "rename",
        title: `cursor-teams: ${role}`,
      })
      .catch(() => {});

    return pane;
  }

  async close(handle: PaneHandle): Promise<void> {
    if (!handle.ref) return;
    await this.rpc
      .request("surface.close", {
        workspace_id: this.workspaceId,
        surface_id: handle.ref,
      })
      .catch(() => {});
  }
}
