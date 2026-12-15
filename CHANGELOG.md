# Changelog

Format follows [Keep a Changelog](https://keepachangelog.com). Versions follow semver.

## [Unreleased]

### Added
- Guard prompts are structured and branded (`🔐 𝗞𝗘𝗬𝗣𝗘𝗘𝗞 · ⚠️ HIGH RISK`). One short line leads with the tool and target (`Bash → .env.local`), then what kind of secret it is, any keys (redacted) and the effect, so you can decide without reading the command.
- Optional external sign-off: `KEYPEEK_APPROVER` names a command that is given the redacted risk on stdin and answers allow, deny or ask. If it times out (`KEYPEEK_APPROVER_TIMEOUT`, default 120 s) or fails, the guard falls back to asking you. keypeek itself stays offline. See `examples/approver-slack.sh`.

- `keypeek-ui`, an optional second plugin in the marketplace (`plugins/keypeek-ui`). It shows guard asks as a card: a pane in the desktop app, a line under the tool's row, and a card above the terminal's permission prompt. It is display only and reads keypeek's redacted reason, never the tool's input.

### Changed
- The PreToolUse hook timeout is now 150 s, so an approver has time to answer.

## [0.3.0] - 2026-12-08

### Added
- **Live guard** (`keypeek guard`): Claude Code hooks, registered by the plugin (`hooks/hooks.json`), that act while the agent works. They ask before an agent reads `.env` or shell history files, dumps the environment or prints a secret-named variable, warn when tool output contains a key, and block prompts that contain a key. Read-only, offline, fail open, redacted previews only.
- Guard also asks before a `Write`, `Edit` or `MultiEdit` that would put a key into a file, and prints one summary at the end of a session listing any key that appeared in its transcript.
- `keypeek precommit`: blocks a git commit whose added lines contain a key (file, line, provider and preview only). Fails open if git is unavailable.
- **Credential files** surface: `~/.aws/credentials`, `.npmrc`, `.pypirc`, `.netrc`, Docker, kubeconfig, `gh` and gcloud files, keys pasted into Claude, Cursor, Codex and Gemini configs, project `.mcp.json` and `.npmrc` files, private keys in `~/.ssh` that have no passphrase, and `.pem` or `.key` private-key files without a passphrase.
- **Certificates**: reports `.pem`, `.crt` and `.cer` files that are expired or expire within 30 days. Low severity, not scored, parsed locally.
- **Personal data** surface: payment cards (Luhn), IBANs, Aadhaar, PAN and US SSNs in agent transcripts and in CSV, TSV, SQL and NDJSON files. Masked previews only; fingerprints are salted per run so a number cannot be recovered from them.
- 17 more key formats: npm, PyPI, OpenRouter, xAI, Groq, Perplexity, Replicate, GitLab, SendGrid, Twilio, Shopify, DigitalOcean, Databricks, Supabase, Linear, Google OAuth secrets and Telegram bot tokens.
- `keypeek --badge`: prints a shareable score card as SVG to stdout. Grade, score and counts only; no paths, previews or provider names.
- GitHub Action (`action.yml`): fails a job when a checkout contains a `.env` file with a real key. Inputs: `path`, `fail-on`, `version`. Not part of the npm package.

### Changed
- Score caps rebalanced to make room for the new surfaces (transcripts 30, history 20, credential files 10, personal data 5). Certificates are reported but not scored.
- OpenRouter keys are no longer reported as OpenAI.

### Fixed
- `keypeek --json | jq` no longer truncates large output at the 64 KB pipe size.

## [0.2.1] - 2026-11-19

### Added
- Listing metadata for the MCP registry (`mcpName` in package.json, `server.json`).
- The Claude Code plugin now also registers the `keypeek mcp` server (`.mcp.json`).

## [0.2.0] - 2026-11-19

### Added
- `keypeek mcp`: a read-only MCP server (stdio, no dependencies) with one tool, `audit_secret_exposure`. Counts only by default; file paths with `details: true`; never values, previews or fingerprints.
- `docs/agents.md`: setup for Codex, other MCP clients and an `AGENTS.md` snippet.
- Claude Code plugin: a `keypeek` skill and a `/keypeek:audit` command (install with `/plugin marketplace add Evalogical-Inc/keypeek`). The plugin files live in the repository and are not part of the npm package.
- Website link in the package metadata and README.

### Fixed
- An unknown flag (for example a typo like `--verison`) now prints a one-line message and exits with code 2 instead of a raw error.

## [0.1.1] - 2026-11-18

### Added
- Scanning status line on terminals, so a slow scan on a large home folder no longer looks frozen. It goes to stderr and only on a terminal, so `--json` and piped output are unchanged.

### Changed
- README rewritten around the story, with how-it-works, a verify-it-yourself section, comparison and FAQ.
- New logo and banner.

## [0.1.0] - 2026-11-17

First version. Read-only audit of agent transcripts, shell history, `.env` files and process environment.

### Added
- 0-100 score and grade, capped per surface.
- Terminal report with score bar, severity summary, aligned columns, `~` paths, width-aware truncation, per-section row cap and next steps.
- `--json`, `--all`, `--path`, `--no-history`, `--fail-on`, `--version`.
- Never prints a full secret, no network, zero runtime dependencies.
- Runbook, contributing guide, security policy, CI on Ubuntu and macOS (Node 20 and 22).
