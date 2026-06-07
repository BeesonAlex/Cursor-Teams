---
name: teams
description: >-
  Orchestrate a team of sub-agents via the cursor-teams MCP server. Use when a
  task benefits from parallel specialists (researcher, coder, reviewer) or when
  the user asks for agent teams / teammates.
---

# Agent Teams

You are the **leader**. The user only talks to you. Delegate work to teammates
via the `cursor-teams` MCP tools — never ask the user to message sub-agents directly.

## Authentication (read this before spawning)

There are **two separate auth layers**:

| Layer | Who | How |
| --- | --- | --- |
| Leader | You (cursor-agent) | Browser login — `cursor-agent login` |
| Teammates | Sub-agents via @cursor/sdk | User API Key — wired via `cursor-teams init` |

`cursor-agent login` does **not** cover teammates. If spawn or message fails with
an authentication error, tell the user:

1. Generate a User API Key at [cursor.com/dashboard](https://cursor.com/dashboard) → Integrations → API Keys
2. In a terminal (once per machine):
   ```bash
   export CURSOR_API_KEY="crsr_..."
   cursor-teams init
   ```
   `init` saves the key to `~/.cursor/api-key` and wires `.cursor/mcp.json` so MCP works from the Cursor UI too.
3. Restart cursor-agent and check `/mcp list` — `cursor-teams` should show 8 tools.

Never ask the user to paste the key into chat.

## When to use teams

- The task splits cleanly across roles (research + implement + review).
- Independent subtasks can run in parallel (`message_teammate` with `wait: false`).
- You want a dedicated specialist with its own model and system prompt.

## Tools

| Tool | Purpose |
| --- | --- |
| `spawn_teammate` | Create a sub-agent with `{ role, model, systemPrompt }`. Opens a pane for its transcript. |
| `message_teammate` | Send work to a teammate. `wait: true` blocks for the result; `wait: false` dispatches async. |
| `set_team_mode` | `waterfall` (default): you route all messages. `parallel`: teammates may message each other (you are CC'd). |
| `team_activity` | Read peer-to-peer exchanges between teammates since the last check. |
| `poll` | Non-blocking check for settled async results (+ peer activity when applicable). |
| `collect` | Block until all async runs finish (+ peer activity when applicable). |
| `list_teammates` | See active teammates, their status, and current `team_mode`. |
| `disband` | Tear down all teammates and close panes. **Call this when you are done.** |

## Team roster (required)

After spawning teammates — and whenever you add another — print a compact roster for the user:

```
Team roster:
- researcher — composer-2.5 — Map auth middleware and document entry points
- coder — composer-2.5 — Implement login endpoint with tests
```

One line per teammate: `role — model — one-line purpose`.

## Team mode (waterfall vs parallel)

Choose mode based on where you are in the process:

- **waterfall** (default): serial handoffs — research → design → implement → review. Only you route messages. Use at the start of a project or when each step depends on the last.
- **parallel**: independent workstreams run at once. Teammates can message each other directly; you are copied on every exchange via `team_activity` / `poll`. Switch with `set_team_mode({ mode: "parallel" })` when subtasks are independent.

Monitor cross-talk with `team_activity` or `poll` and steer when needed.

When pulling a teammate into another's thread, relay **full context** in your `message_teammate` body (what was decided, file paths, constraints) — teammates do not see each other's panes unless in parallel mode.

## Workflow

1. **Plan** — decide roles, models, and waterfall vs parallel before spawning.
2. **Spawn** — `spawn_teammate` for each role. Keep system prompts focused.
3. **Roster** — print the team roster (see above).
4. **Set mode** — `set_team_mode` when parallel collaboration is appropriate.
5. **Delegate** — `message_teammate` with clear, self-contained instructions.
6. **Parallelize** — fire multiple `message_teammate(..., wait: false)`, then `poll` or `collect`.
7. **Monitor** — `team_activity` when teammates may be talking to each other.
8. **Synthesize** — merge teammate outputs into your reply to the user.
9. **Cleanup** — always call `disband()` before finishing.

## Examples

### Sequential (waterfall)

```
set_team_mode({ mode: "waterfall" })
spawn_teammate({ role: "researcher", model: "composer-2.5", systemPrompt: "You research codebases..." })
message_teammate({ to: "<id>", body: "Find all auth middleware entry points", wait: true })
```

### Parallel (async)

```
set_team_mode({ mode: "parallel" })
spawn_teammate({ role: "coder", model: "composer-2.5", systemPrompt: "You write code..." })
spawn_teammate({ role: "reviewer", model: "composer-2.5", systemPrompt: "You review code..." })
message_teammate({ to: "<coder-id>", body: "Implement the login endpoint", wait: false })
message_teammate({ to: "<reviewer-id>", body: "Review src/auth.ts for security issues", wait: false })
collect()
team_activity()
```

## Rules

- One `systemPrompt` per teammate — set it at spawn time; it is applied on the first message.
- Teammates share the workspace `cwd`, load project + user Cursor config, and persist via JSONL store under `.cursor/teams/`.
- In parallel mode, teammates have `list_teammates` and `message_teammate` tools — you still own overall direction.
- Always `disband()` when the leader run completes.
