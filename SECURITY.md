# Security Policy

## Reporting a Vulnerability

If you discover a security issue in cursor-teams, please report it responsibly:

1. **Do not** open a public GitHub issue for security-sensitive findings.
2. Email the maintainer or open a [GitHub Security Advisory](https://github.com/alexbeeson/cursor-teams/security/advisories/new) (preferred when available).
3. Include steps to reproduce, affected versions, and impact if known.

We will acknowledge receipt and work on a fix. Please allow reasonable time before public disclosure.

## API Key Handling

cursor-teams uses a **Cursor User API Key** (`CURSOR_API_KEY`) to spawn teammate agents via `@cursor/sdk`.

- **Never commit API keys** to git, issue comments, or pull requests.
- Store keys in environment variables or `~/.cursor/api-key` (created by `cursor-teams setup` / `cursor-teams init`).
- Add `~/.cursor/api-key` and `.env` files to your personal ignore rules if you copy keys locally.
- Rotate keys immediately if one is exposed.

The MIT license for this repository covers **cursor-teams code only**, not `@cursor/sdk` or Cursor's services. Teammate spawning is subject to [Cursor's Terms of Service](https://cursor.com/terms).

## Local Unix Socket Exposure

Each teammate streams transcripts over a **local Unix domain socket** on your machine. On shared or multi-user systems:

- Other local users with sufficient filesystem permissions may be able to read socket paths under `/tmp` or project directories.
- Run cursor-teams only on machines you trust, or restrict directory permissions on `.cursor/teams/` and temp socket paths.
- Do not expose socket paths in public logs or screenshots.

## What Not to Commit

- `~/.cursor/api-key` or any file containing `crsr_…` keys
- `.env` files with secrets
- Session artifacts under `.cursor/teams/` that may contain sensitive project context (project `.gitignore` should cover these)
