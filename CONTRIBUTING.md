# Contributing to cursor-teams

Thanks for your interest in improving cursor-teams!

## Development Setup

```bash
git clone https://github.com/alexbeeson/cursor-teams.git
cd cursor-teams
npm install
npm run build
npm run typecheck
npm run smoke
```

Requires **Node.js ≥ 20**.

## Pull Requests

- Keep changes focused; describe the problem and solution in the PR.
- Run `npm run typecheck`, `npm run build`, and `npm run smoke` before opening a PR.
- Follow existing code style and conventions in the repo.

## Security

- **Do not include API keys** (`CURSOR_API_KEY`, `crsr_…` tokens) in commits, PRs, or issue comments.
- See [SECURITY.md](./SECURITY.md) for vulnerability reporting and key handling.

## Live Teammate Testing

CI smoke tests do not spawn real SDK agents. To verify teammate spawning locally:

1. Set `CURSOR_API_KEY` in your environment.
2. Run `cursor-teams init` in a test project and launch via `cursor-agent` or `cursor-teams agent`.
