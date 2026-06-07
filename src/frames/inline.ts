import { randomUUID } from "node:crypto";
import type { FrameBackend, PaneHandle } from "./backend.js";

/**
 * Fallback when no terminal backend is available.
 * Transcript events are printed inline by TeamManager via onInlineEvent.
 */
export class InlineFrameBackend implements FrameBackend {
  readonly name = "inline";

  async split(title: string): Promise<PaneHandle> {
    return { id: randomUUID(), backend: this.name, ref: title };
  }

  async runViewer(
    teammateId: string,
    _socketPath: string,
    role: string,
  ): Promise<PaneHandle> {
    return { id: teammateId, backend: this.name, ref: role };
  }

  async close(_handle: PaneHandle): Promise<void> {
    // no-op
  }
}
