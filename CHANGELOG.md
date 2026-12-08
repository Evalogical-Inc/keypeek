# Changelog

Format follows [Keep a Changelog](https://keepachangelog.com). Versions follow semver.

## [Unreleased]

### Fixed
- `keypeek --json | jq` no longer truncates large output at the 64 KB pipe size.

### Added
- `keypeek --badge`: prints a shareable score card as SVG to stdout. Grade, score and counts only; no paths, previews or provider names.
- Certificates: reports `.pem`, `.crt` and `.cer` files that are expired or expire within 30 days (low severity, not scored, parsed locally). Private-key files (`.pem`, `.key`) without a passphrase are reported under credential files.
- Personal data surface: payment cards (Luhn), IBANs, Aadhaar, PAN and US SSNs in agent transcripts and in CSV, TSV, SQL and NDJSON files. Masked previews only; fingerprints are salted per run so a number cannot be recovered from them.
- Credential files surface now also covers project `.mcp.json` and `.npmrc` files, and reports private keys in `~/.ssh` that have no passphrase (protected keys are not reported, and no key material is read beyond its header).
- Guard v2: asks before a `Write`, `Edit` or `MultiEdit` that would put a key into a file, and prints one summary at the end of a session of any key that appeared in its transcript.
- `keypeek precommit`: blocks a git commit whose added lines contain a key (file, line, provider and preview only). Fails open if git is unavailable.
- Credential files surface: scans `~/.aws/credentials`, `.npmrc`, `.pypirc`, `.netrc`, Docker, kubeconfig, `gh` and gcloud files, and keys pasted into Claude, Cursor, Codex and Gemini configs. New npm and PyPI key formats.
- `keypeek guard`: Claude Code hook handler, registered by the plugin (`hooks/hooks.json`). Asks before an agent reads `.env` or shell history files, dumps the environment or prints a secret-named variable; warns when tool output contains a key; blocks prompts that contain a key. Read-only, offline, fails open, only redacted previews in its output.
- GitHub Action (`action.yml`): fails a job when a checkout contains a `.env` file with a real key. Inputs: `path`, `fail-on`, `version`. Not part of the npm package.

## [0.2.1] - 2026-11-19

### Added
- Credential files surface: scans `~/.aws/credentials`, `.npmrc`, `.pypirc`, `.netrc`, Docker, kubeconfig, `gh` and gcloud files, and keys pasted into Claude, Cursor, Codex and Gemini configs. New npm and PyPI key formats.
- Listing metadata for the MCP registry (`mcpName` in package.json, `server.json`).
- The Claude Code plugin now also registers the `keypeek mcp` server (`.mcp.json`).

## [0.2.0] - 2026-11-19

### Added
- Credential files surface: scans `~/.aws/credentials`, `.npmrc`, `.pypirc`, `.netrc`, Docker, kubeconfig, `gh` and gcloud files, and keys pasted into Claude, Cursor, Codex and Gemini configs. New npm and PyPI key formats.
- `keypeek mcp`: a read-only MCP server (stdio, no dependencies) with one tool, `audit_secret_exposure`. Counts only by default; file paths with `details: true`; never values, previews or fingerprints.
- `docs/agents.md`: setup for Codex, other MCP clients and an `AGENTS.md` snippet.
- Claude Code plugin: a `keypeek` skill and a `/keypeek:audit` command (install with `/plugin marketplace add Evalogical-Inc/keypeek`). The plugin files live in the repository and are not part of the npm package.
- Website link in the package metadata and README.

### Fixed
- An unknown flag (for example a typo like `--verison`) now prints a one-line message and exits with code 2 instead of a raw error.

## [0.1.1] - 2026-11-18

### Added
- Credential files surface: scans `~/.aws/credentials`, `.npmrc`, `.pypirc`, `.netrc`, Docker, kubeconfig, `gh` and gcloud files, and keys pasted into Claude, Cursor, Codex and Gemini configs. New npm and PyPI key formats.
- Scanning status line on terminals, so a slow scan on a large home folder no longer looks frozen. It goes to stderr and only on a terminal, so `--json` and piped output are unchanged.

### Changed
- README rewritten around the story, with how-it-works, a verify-it-yourself section, comparison and FAQ.
- New logo and banner.

## [0.1.0] - 2026-11-17

First version. Read-only audit of agent transcripts, shell history, `.env` files and process environment.

### Added
- Credential files surface: scans `~/.aws/credentials`, `.npmrc`, `.pypirc`, `.netrc`, Docker, kubeconfig, `gh` and gcloud files, and keys pasted into Claude, Cursor, Codex and Gemini configs. New npm and PyPI key formats.
- 0-100 score and grade, capped per surface.
- Terminal report with score bar, severity summary, aligned columns, `~` paths, width-aware truncation, per-section row cap and next steps.
- `--json`, `--all`, `--path`, `--no-history`, `--fail-on`, `--version`.
- Never prints a full secret, no network, zero runtime dependencies.
- Runbook, contributing guide, security policy, CI on Ubuntu and macOS (Node 20 and 22).
