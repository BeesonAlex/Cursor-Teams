# 👥 Cursor Teams (open source, unaffiliated)

**Agent teams** for the Cursor CLI. One interactive leader orchestrates ephemeral sub-agents — each with its own model and system prompt — while you watch their live transcripts in split panes beside your session.

## ✨ Why cursor-teams

Most agent workflows hide sub-agents behind a single chat thread. cursor-teams makes the team **visible**: when the leader spawns specialists, each teammate gets its own pane streaming its transcript in real time. You can watch a researcher map the codebase while a coder implements and a reviewer audits — all at once, in the same workspace.

**Orchestration in one session.** You only talk to the leader. The leader delegates via MCP tools, chooses how teammates collaborate, and synthesizes results back to you. Two coordination modes are built in:

## Disclaimer

- **Not affiliated with Anysphere or Cursor.** cursor-teams is an independent open-source project.
- **Teammates require `@cursor/sdk`, a Cursor User API Key, and acceptance of [Cursor's Terms of Service](https://cursor.com/terms).** This repo orchestrates agents; it does not replace Cursor's authentication or billing.
- **The MIT license applies to cursor-teams source code only**, not to `@cursor/sdk` or Cursor's hosted services.

| Mode | When to use | What you see |
| --- | --- | --- |
| **Waterfall** (default) | Serial handoffs — research → design → implement → review. Each step depends on the last. | Teammates work one after another; only the leader routes messages. Panes show each specialist's progress as they take their turn. |
| **Parallel** | Independent workstreams — e.g. schema migration + handler refactor at the same time. | Teammates can **message each other directly**. The leader is CC'd on every exchange via `team_activity` / `poll`, so you can watch them discuss, negotiate, and coordinate while still steering overall direction. |

Both modes run under a single leader session. Switch mid-task with `set_team_mode` — start waterfall for discovery, flip to parallel once subtasks are independent.

**Why watch agents talk?** Debugging multi-agent work is easier when you can see *who* said *what*, not just the leader's summary. Peer exchanges surface assumptions, disagreements, and blind spots early. Parallel panes also make async work tangible: fire off three teammates, glance at their panes, and know who's stuck without polling the leader.

## ⚙️ How it works

```
You (one chat) → cursor-agent (leader)
                    ↓ MCP tools (spawn, message, poll, disband, …)
                  cursor-teams MCP server (stdio)
                    ↓ @cursor/sdk
                  Teammate agents (one per role, own model + system prompt)
                    ↓ Unix socket (NDJSON transcript stream)
                  cursor-teams view <id>  →  live pane (cmux / tmux / terminal)
```

1. **Leader** — Your interactive `cursor-agent` session. It reads the `teams` skill and calls cursor-teams MCP tools to manage the roster.
2. **MCP server** — Spawned automatically by cursor-agent from `.cursor/mcp.json`. Holds session state, routes messages, enforces team mode, and opens viewer panes.
3. **Teammates** — Ephemeral sub-agents created via `@cursor/sdk`. Each gets a focused system prompt, shares the project `cwd`, and persists under `.cursor/teams/`.
4. **Viewers** — On spawn, cursor-teams starts `cursor-teams view <id>` in a split pane (or separate window). Transcripts stream over a local Unix socket so panes update live.

If a viewer cannot open, cursor-teams **does not fail silently** — it falls back to inline stderr transcripts and reports the reason in the `spawn_teammate` result (`viewer` + `viewer_note`).

### Default layout

Teammates appear beside the leader and stack vertically so you can watch several at once:

```
+----------------+----------------+
|                |   teammate 1   |
|                +----------------+
|  orchestrator  |   teammate 2   |
|                +----------------+
|                |   teammate 3   |
+----------------+----------------+
```

Tune with `CURSOR_TEAMS_SEPARATE_DIRECTION` (default `right`) and `CURSOR_TEAMS_SPLIT_DIRECTION` (default `down`).

## 🚀 Quick start

### 1. Install cursor-teams

```bash
git clone https://github.com/alexbeeson/cursor-teams.git
cd cursor-teams
npm install && npm run build
npm link                    # puts `cursor-teams` on your PATH
```

Or, once published: `npm install -g cursor-teams`

Requires **Node.js ≥ 20**, **cursor-agent** on your PATH, and **cursor-agent login** for the leader.

### 2. Authenticate (two layers)

| Layer | Who | How |
| --- | --- | --- |
| **Leader** | Your interactive `cursor-agent` | `cursor-agent login` (browser OAuth) |
| **Teammates** | Sub-agents spawned by cursor-teams | User API Key → `CURSOR_API_KEY` |

CLI login covers the leader only. Teammates use `@cursor/sdk`, which requires a [User API Key](https://cursor.com/dashboard) (Integrations → API Keys).

```bash
export CURSOR_API_KEY="crsr_..."   # once, in this terminal
cursor-teams setup                 # optional: save to ~/.cursor/api-key only
```

### 3. Enable in a project

```bash
cd ~/my-project
cursor-teams init                  # writes .cursor/mcp.json + teams skill + wires API key
```

`init` saves the key to `~/.cursor/api-key` and sets `CURSOR_API_KEY_FILE` in `.cursor/mcp.json` so the MCP server gets credentials even when cursor-agent is launched from the Cursor UI (which does not load `~/.zshrc`).

Restart cursor-agent. In agent, `/mcp list` should show **8 tools** for `cursor-teams`.

### 4. Launch and go

**Inside cmux (recommended):**

```bash
cursor-teams agent                 # instead of cursor-agent
```

**Anywhere else:**

```bash
cursor-agent                       # teammates open in separate terminal windows
# or force a backend — see Frame backends below
```

Talk to the leader normally. Example prompts:

```
Use agent teams: spawn a researcher to map the auth flow, then a coder to add tests.
```

```
Run the API migration in parallel — one teammate on schema, one on handlers.
```

```
Spawn a reviewer teammate and have them audit src/payments/ for security issues.
```

When the leader spawns teammates, panes appear automatically. When done, the leader calls `disband()` to tear down the team and close panes.

## 🖥️ Frame backends — how-to

When a teammate spawns, cursor-teams opens a **live transcript viewer**. Auto-detection order:

| Priority | Backend | Best for |
| --- | --- | --- |
| 1 | **cmux** | Split panes in the same workspace as the leader (recommended) |
| 2 | **tmux** | Dedicated `cursor-teams` window with stacked panes *(untested)* |
| 3 | **terminal** | One native window per teammate (macOS Terminal, Linux, Windows) |
| 4 | **inline** | stderr in the MCP process (last-resort fallback) |

Run `cursor-teams doctor` anytime to see which backend will be selected and why.

### cmux (recommended)

cmux keeps the leader and all teammates in one workspace. The leader's pane stays untouched; teammates peel off to the side and stack vertically.

**Setup:**

1. Enable the **Socket API** in cmux Settings and restart cmux.
2. Open your project in cmux.
3. Run **`cursor-teams agent`** instead of `cursor-agent`.

When the MCP server runs inside cmux, it inherits `CMUX_WORKSPACE_ID`, `CMUX_SURFACE_ID`, and `CMUX_SOCKET_PATH` — **no automation mode or extra env vars needed** in the common case.

Socket locations (probed automatically):

- `~/Library/Application Support/cmux/cmux.sock` (macOS)
- `~/.local/share/cmux/cmux.sock` (Linux)
- `/tmp/cmux.sock` (and debug/nightly/staging variants)

**Launching from outside cmux** (e.g. the Cursor IDE): restart cmux with `CMUX_SOCKET_MODE=allowAll`, then re-run `cursor-teams init` so `.cursor/mcp.json` bakes in the socket path.

**Verify:**

```bash
cursor-teams doctor
# cmux_environment: true, socket_reachable: true, selected_backend: cmux
```

**Force cmux:**

```bash
export CURSOR_TEAMS_FRAME=cmux
export CMUX_SOCKET_PATH=/path/to/cmux.sock   # if auto-detection misses it
```

### tmux *(untested)*

If cmux is unavailable but tmux is, cursor-teams opens a dedicated window named `cursor-teams` and stacks teammate panes vertically there. The leader stays in its original window.

**Setup:**

1. Start your leader inside tmux (or ensure a tmux server is reachable).
2. Optionally force the backend:

```bash
export CURSOR_TEAMS_FRAME=tmux
cursor-agent
```

**cmux + tmux shim:** cmux can expose a tmux-compatible socket. If you prefer that path:

```bash
cursor-teams agent --tmux-compat
```

This sets `CURSOR_TEAMS_FRAME=tmux` and, when inside cmux, wires `TMUX` to cmux's compat socket.

> **Note:** The tmux backend is implemented but **has not been thoroughly tested** across environments. If panes misbehave, try cmux or fall back to the terminal backend. Please report issues.

### terminal (native windows)

When no multiplexer is detected, each teammate opens in **its own native terminal window** — one window per sub-agent, each running `cursor-teams view <id>`.

**Setup:**

Works out of the box on macOS, Linux, and Windows. `cursor-teams agent` defaults to this when cmux is not found:

```bash
cursor-teams agent                 # sets CURSOR_TEAMS_FRAME=terminal when no cmux socket
# or
export CURSOR_TEAMS_FRAME=terminal
cursor-agent
```

**Tips:**

- Arrange windows on a second monitor to watch the whole team.
- On macOS, windows are titled `cursor-teams: <role>` and close automatically on `disband()`.
- If window launch fails (permissions, missing terminal emulator), cursor-teams falls back to **inline** stderr transcripts.

**Verify:**

```bash
cursor-teams doctor
# selected_backend: terminal
```

### Tuning layout (all backends)

```bash
export CURSOR_TEAMS_SPLIT_DIRECTION=down      # how teammates stack (default down)
export CURSOR_TEAMS_SEPARATE_DIRECTION=right  # teammate column vs leader (default right)
export CURSOR_TEAMS_FRAME=cmux                # force: cmux | tmux | terminal | inline
```

## 📋 Day-to-day workflow

You only type to the leader. When a task benefits from specialists, the leader will:

1. **`spawn_teammate`** — create a researcher, coder, reviewer, etc. (each with role, model, system prompt)
2. **`set_team_mode`** — `waterfall` (serial, leader routes all messages) or `parallel` (teammates may message each other; leader is CC'd)
3. **`message_teammate`** — delegate work (`wait: true` blocks for a reply; `wait: false` dispatches async)
4. **`team_activity` / `poll` / `collect`** — gather async results and peer-to-peer exchanges
5. **`disband`** — clean up teammates and close viewer panes/windows

### Useful commands

```bash
cursor-teams setup          # save API key to ~/.cursor/api-key (once)
cursor-teams init [dir]     # drop config into a workspace (wires MCP auth)
cursor-teams agent [...]   # launch cursor-agent with viewer env configured
cursor-teams doctor         # diagnose frame backend selection
cursor-teams mcp            # start MCP server (cursor-agent does this automatically)
cursor-teams view <id>      # render a teammate pane (launched automatically on spawn)
cursor-agent status         # check leader auth
```

## 🔌 MCP tools (leader contract)

| Tool | Args | Returns |
| --- | --- | --- |
| `spawn_teammate` | `{ role, model, systemPrompt }` | `{ teammate_id, viewer, team_mode }` |
| `message_teammate` | `{ to, body, wait }` | Text (wait) or dispatch ack (async) |
| `set_team_mode` | `{ mode: "waterfall" \| "parallel" }` | `{ team_mode }` |
| `team_activity` | — | Peer-to-peer exchanges since last read |
| `poll` | — | Settled async results + optional `peer_activity` |
| `collect` | — | All async results + optional `peer_activity` |
| `list_teammates` | — | Active teammates + `team_mode` |
| `disband` | — | Tear down team and close viewer panes/windows |

## 🏗️ Architecture

You talk to one leader. The leader calls the MCP tools above; the MCP server spawns teammates and opens a live pane for each. **`set_team_mode` switches between waterfall and parallel at any time** — same session, same roster.

```mermaid
flowchart TB
  User([You]) --> Leader[cursor-agent leader]
  Leader --> MCP[cursor-teams MCP]
  MCP --> Teammates[Teammates]
  Teammates --> Panes[Live panes]

  Leader -->|set_team_mode| Mode{team mode}
  Mode -->|waterfall| WF[Leader routes all messages]
  Mode -->|parallel| PR[Teammates message each other]
  WF --> Teammates
  PR --> Teammates
  PR -->|team_activity| Leader
```

## 🤝 Sharing with other developers

They do **not** need to clone cursor-teams into every project.

**Option A — global install (once published):**

```bash
npm install -g cursor-teams
export CURSOR_API_KEY="crsr_..."
cursor-agent login
cd their-project && cursor-teams init
```

**Option B — clone and link:**

```bash
git clone https://github.com/alexbeeson/cursor-teams.git
cd cursor-teams && npm install && npm run build && npm link
export CURSOR_API_KEY="crsr_..."
cursor-agent login
cd their-project && cursor-teams init
```

| What | Per-project | Global (once) |
| --- | --- | --- |
| `cursor-teams init` | `.cursor/mcp.json` + skill | — |
| `CURSOR_API_KEY` | — | shell or `~/.cursor/api-key` via setup/init |
| `cursor-agent login` | — | `~/.cursor/` |
| MCP registration | `.cursor/mcp.json` | can also use `~/.cursor/mcp.json` |

## 🔧 Environment

| Variable | Required | Description |
| --- | --- | --- |
| `CURSOR_API_KEY` | Yes* | User API key for teammates |
| `CURSOR_API_KEY_FILE` | Alt | Path to file containing the key (set by `init`) |
| `CURSOR_TEAMS_SESSION` | No | Session id (default: random UUID) |
| `CURSOR_TEAMS_SOCKET` | No | Socket path for `view` (set automatically per teammate) |
| `CURSOR_TEAMS_FRAME` | No | Force backend: `cmux`, `tmux`, `terminal`, `inline` |
| `CURSOR_TEAMS_SPLIT_DIRECTION` | No | Stack direction: `down` (default) or `right` |
| `CURSOR_TEAMS_SEPARATE_DIRECTION` | No | Teammate column vs leader: `right` (default), `left`, `up`, `down` |
| `CMUX_SOCKET_PATH` | No | cmux control socket (auto-set by cmux / `init`) |
| `CMUX_SOCKET_MODE` | No | Set `allowAll` when launching leader from outside cmux |
| `CMUX_WORKSPACE_ID` / `CMUX_SURFACE_ID` | No | Auto-set by cmux; anchor teammates to leader's workspace |
| `TMUX` | No | Set when inside tmux (auto-detected when possible) |

\*One of `CURSOR_API_KEY` or `CURSOR_API_KEY_FILE` is required for teammate spawning.

## 🛠️ Development

```bash
npm install
npm run build
npm run typecheck
npm run smoke
```

## License

MIT
