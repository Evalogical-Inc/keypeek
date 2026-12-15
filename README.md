<p align="center"><img src="https://raw.githubusercontent.com/Evalogical-Inc/keypeek/main/docs/keypeek-banner.svg?v=4" alt="keypeek: see which secrets your AI coding agents can read" width="900"></p>

<!-- mcp-name: io.github.Evalogical-Inc/keypeek -->
# keypeek

**See which secrets your AI coding agents can read.** One command, a few seconds, nothing changed, nothing shown.

**Website:** [keypeek.vercel.app](https://keypeek.vercel.app)

[![website](https://img.shields.io/badge/website-keypeek.vercel.app-f4ac24)](https://keypeek.vercel.app)
[![ci](https://github.com/Evalogical-Inc/keypeek/actions/workflows/ci.yml/badge.svg)](https://github.com/Evalogical-Inc/keypeek/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@evalogical/keypeek)](https://www.npmjs.com/package/@evalogical/keypeek)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![node >=20](https://img.shields.io/badge/node-%3E%3D20-brightgreen)
![runtime dependencies: 0](https://img.shields.io/badge/runtime%20dependencies-0-brightgreen)

```
npx @evalogical/keypeek
```

<p align="center"><img src="https://raw.githubusercontent.com/Evalogical-Inc/keypeek/main/docs/keypeek-demo.gif" alt="keypeek scanning a demo home folder with fake keys: score 40 out of 100, grade D" width="800"></p>

## Why keypeek exists

You hand an AI coding agent your project. It reads your files, runs your commands, and keeps a full transcript of everything it saw. Most developers never check what that adds up to.

Keys end up in places you do not think about: old `.env` files, shell history, and pasted into agent chats. Nobody did anything wrong. It is what a normal week of building with AI looks like.

Secret scanners look at git history. Secrets managers keep new secrets out of reach. Neither answers the question you actually have today: *what can my AI agents see on this machine right now?*

keypeek answers that in a few seconds, without changing anything, and without ever showing you a secret.

- **Read-only.** It never writes, moves or deletes anything.
- **Local.** No network, no telemetry, zero runtime dependencies.
- **Safe to run.** It never prints a secret: only a 4-character prefix, the length, and a hash fingerprint.

## Quick start

```
npx @evalogical/keypeek
```

Or install it once and run `keypeek`:

```
npm install -g @evalogical/keypeek
keypeek
```

Needs Node 20 or newer. macOS and Linux. A Homebrew install is [planned](https://github.com/Evalogical-Inc/keypeek/issues/8).

## Example

Output from a throwaway demo home folder with fake keys (in a real terminal it is colored):

```
keypeek  what your AI agents can see. Read-only, nothing leaves this machine.

Score  ██████████░░░░░░░░░░  50/100  grade D
5 findings: 2 high · 3 medium · 0 low

Agent transcripts (1)  already in a model's context, rotate these
  SEV    TYPE                   VALUE        SEEN   LOCATION
  high   Anthropic              sk-a…(39)    x3     ~/.claude/projects/app/session.jsonl:1

Shell history (1)  any agent with shell access can read it
  SEV    TYPE                   VALUE        SEEN   LOCATION
  high   AWS                    AKIA…(20)    x1     ~/.zsh_history:1

.env files (3)  agents read these by default
  SEV    TYPE                   VALUE        SEEN   LOCATION
  medium JWT_SECRET             Xk9m…(20)    x1     ~/work/blog/.env:1
  medium OpenAI                 sk-a…(37)    x1     ~/work/shop-api/.env:1
  medium Stripe                 sk_l…(40)    x1     ~/work/shop-api/.env:2

Agent config
  ? Claude Code settings: No settings.json found; Claude Code defaults apply.

Next steps
  1. Rotate anything under transcripts or shell history first. It has already been exposed.
  2. Move secrets out of project .env files into a secrets manager or the OS keychain.
  3. Add a deny rule for .env in your agent's settings, then run keypeek again.

Values are never printed: only a 4-char prefix, the length and a hash fingerprint (#hash in --json).
```

Each row reads: severity, type (provider or rule), redacted value `prefix…(length)`, how many times it appeared (`x3`), and where. Long lists show the top rows per section; use `--all` for everything. `--json` also includes a hash fingerprint per finding so you can track a key without seeing it.

## How it works

1. **Find.** It looks in the places agents look: transcripts, shell history, `.env` files and the environment of your shell.
2. **Match.** Known key formats plus a conservative rule for `NAME=value` pairs with high-entropy values.
3. **Rank.** A key already in a transcript counts for more than a key in an unused `.env`. The score is capped per surface so one noisy folder cannot hide progress elsewhere.
4. **Redact.** Only a 4-character prefix, the length and a hash fingerprint leave the scanner. The full value is never stored in a result.

## What it checks

| Surface | Where | Severity | Why it matters |
|---|---|---|---|
| transcript | `~/.claude`, `~/.codex`, `~/.gemini`, `~/.cursor` | high | The key was already in a model's context. Rotate it. |
| history | `~/.zsh_history`, `~/.bash_history`, fish history | high | Any agent with shell access can read these files. |
| envfile | `.env*` files under your home (or `--path`) | medium | Agents read these by default. Templates (`.env.example`) are skipped. |
| credfile | credential files in your home: `~/.aws/credentials`, `.npmrc`, `.pypirc`, `.netrc`, Docker, kubeconfig, `gh` and gcloud, keys pasted into Claude, Cursor, Codex and Gemini configs, project `.mcp.json` and `.npmrc` files, private keys in `~/.ssh` that have no passphrase, and `.pem` or `.key` private-key files under your scan roots without a passphrase | high | Plain-text credentials any agent with file access can read. |
| cert | `.pem`, `.crt` and `.cer` certificates under your scan roots that are expired or expire within 30 days | low | Reported, not scored: an expiry is hygiene, not exposure. Parsed locally; no network or revocation lookups. |
| pii | personal data in transcripts and in CSV, TSV, SQL and NDJSON files under your scan roots: payment card numbers (Luhn-checked), IBANs, Aadhaar and PAN numbers, US SSNs | medium | Agents can read these and models may repeat them. Shown as a count and the last 4 digits at most; never the value. |
| procenv | environment variables of the shell that runs keypeek | low | Inherited by every subprocess an agent starts. |
| config | Claude Code `settings.json` | | Is `.env` denied? Is subprocess env scrubbing set? |

Personal data is reported only for formats with a checksum or a strict shape, and bare digit runs, Aadhaar and SSN numbers need a keyword such as "card", "aadhaar" or "ssn" on the same line, to keep false positives low. Emails and phone numbers are not flagged yet.

Detected key formats: Anthropic, OpenAI, GitHub, AWS access keys, Stripe, Google API keys, Slack, Hugging Face, npm, PyPI, OpenRouter, xAI, Groq, Perplexity, Replicate, GitLab, SendGrid, Twilio, Shopify, DigitalOcean, Databricks, Supabase, Linear, Google OAuth secrets, Telegram bot tokens, JWTs, private-key headers, plus the generic rule for names containing KEY, TOKEN, SECRET or PASSWORD.

The score starts at 100 and loses points per finding. Grades: A 90+, B 75+, C 55+, D 35+, F below.

## Usage

```
keypeek [options]

  --path <dir>        directory to scan for .env files (repeatable, default: home)
  --no-history        skip shell history files
  --all               show every finding (default: top rows per section)
  --json              machine-readable output
  --badge             print a shareable score card as SVG to stdout (grade and counts only)
  --fail-on <level>   exit 1 if a finding at this severity or above exists (low|medium|high)
  -v, --version
  -h, --help
```

Exit codes: `0` ok, `1` a finding met `--fail-on`, `2` usage error or crash.

```
keypeek --path ~/work --no-history          # just your projects
keypeek --json | jq '.findings[] | select(.severity=="high")'
keypeek --fail-on high                      # use as a pre-flight check or in CI
keypeek --badge --no-history > card.svg    # a shareable score card
```

`--badge` prints an SVG card with your grade, score and the number of findings. It contains no paths, previews or provider names, and keypeek writes nothing: the redirect is yours. Check the grade before you share it.

`--json` returns `{ findings, checks, skipped, score, grade }`. Each finding has `provider`, `surface`, `severity`, `file`, `line`, `preview`, `fp` and `count`. There is no field that holds a full secret.

## Use it from Claude Code

keypeek ships a Claude Code plugin: a skill that runs the audit when you ask whether your keys are exposed, and a `/keypeek:audit` command.

```
/plugin marketplace add Evalogical-Inc/keypeek
/plugin install keypeek@keypeek
```

It runs the same read-only CLI through `npx`, tells Claude not to open flagged files, and never changes anything without asking. Note that the report lists where your secrets live (paths and 4-character previews, never values), so it enters the chat; run the audit when you want it. The live guard below is separate and runs on every session.

### Live guard

The plugin also turns on `keypeek guard` (needs keypeek 0.3.0 or later), a set of Claude Code hooks that act while the agent works, not after. Install keypeek globally (`npm install -g @evalogical/keypeek`) for the fastest start; without it each hook call goes through `npx`.

| When | What it catches | What happens |
|---|---|---|
| Before a tool runs | `Read`, `Edit` or `Grep` on a `.env` file (not `.env.example`) or a shell history file; shell commands that read those files (`cat .env`, `source .env`), dump the environment (`env`, `printenv`, `export -p`) or print a secret-named variable (`echo $API_TOKEN`) | Claude Code asks you first. Using a variable without printing it (`curl -H "Bearer $API_KEY"`) is not flagged |
| Before a file is written | `Write`, `Edit` or `MultiEdit` that would put a known key format into a file | Claude Code asks you first |
| After a tool runs | A known key format in the tool's output | You get a warning to rotate the key; Claude is told not to repeat it |
| When you send a message | A known key format in your prompt | The message is blocked before it reaches the model |
| When the session ends | Any key that appeared in the session transcript | One summary listing them (provider and 4-character preview) so you can rotate them |

Like the audit, the guard is read-only and offline: it looks only at the hook event Claude Code sends, never opens the files it names (at the end of a session it reads only that session's own transcript), and only ever shows a 4-character preview. If anything goes wrong it stays silent and lets the call through, so it cannot break a session. It runs the plugin's own built copy of keypeek when there is one, otherwise a global `keypeek` (`npm install -g @evalogical/keypeek`), otherwise `npx`.

Each prompt is one short line that leads with which tool is reaching for what, so you don't have to read the command (Claude Code's desktop app shows the reason as a single wrapped paragraph and clips long ones):

```
🔐 𝗞𝗘𝗬𝗣𝗘𝗘𝗞 · ⚠️ HIGH RISK · Bash → .env.local (dotenv: API keys, DB URLs, passwords). Its contents go into the model's context. Allow only if you mean to share it.
```

**Optional security sign-off.** Set `KEYPEEK_APPROVER` to a command (for example in the `env` block of `~/.claude/settings.json`). Before asking you, the guard runs that command. It passes `{"version":1,"risk":{"tool","kind","target","severity","keys"},"cwd","user","at"}` on stdin and reads `{"decision":"allow"|"deny"|"ask","approver","reason"}` from the last line of stdout.
- The command gets redacted previews only: never the command text, file contents or a full key.
- If it fails, prints something unreadable or misses `KEYPEEK_APPROVER_TIMEOUT` (seconds, default 120), you are asked as usual. It never allows anything silently.
- keypeek itself still makes no network requests. [`examples/approver-slack.sh`](examples/approver-slack.sh) shows a command that asks a Slack channel.

<details>
<summary>Set up Slack approval with <code>examples/approver-slack.sh</code></summary>

The script posts each risky call to a channel. Reacting ✅ (`:white_check_mark:`) allows the call and ❌ (`:x:`) denies it. If nobody reacts before the timeout, you are asked locally. It needs `curl` and `jq`.

1. **Create a Slack app.** Go to [api.slack.com/apps](https://api.slack.com/apps), choose *Create New App*, then *From scratch*. Under *OAuth & Permissions*, add these bot token scopes:
   - `chat:write`: post the approval request
   - `reactions:read`: read the ✅ or ❌
2. **Install it.** Install the app to your workspace and copy the *Bot User OAuth Token* (`xoxb-…`).
3. **Invite the bot.** In the channel, run `/invite @your-app`. Then copy the channel ID: open the channel details and find it at the bottom (`C0123456789`).
4. **Store the token outside Claude Code's environment.** Anything in the `env` block of `settings.json` is inherited by every command the agent runs, so the agent could read it. Keep the token in the macOS Keychain (or a `chmod 600` file) and load it only in the approver's own process:
   ```sh
   security add-generic-password -a "$USER" -s keypeek-slack -w   # prompts for the xoxb- token
   ```
5. **Point keypeek at the script.** Add this to `~/.claude/settings.json`. The command runs through `sh`, so the `$(…)` is evaluated only when the approver starts:
   ```json
   {
     "env": {
       "KEYPEEK_APPROVER": "SLACK_BOT_TOKEN=$(security find-generic-password -s keypeek-slack -w) SLACK_CHANNEL=C0123456789 /path/to/keypeek/examples/approver-slack.sh",
       "KEYPEEK_APPROVER_TIMEOUT": "120"
     }
   }
   ```
   On Linux, use `SLACK_BOT_TOKEN=$(cat ~/.config/keypeek/slack-token)` instead. Keep `KEYPEEK_APPROVER_TIMEOUT` below the hook's 150 s limit.
6. **Try it.** Start a new Claude Code session and ask it to `cat .env.local` in a scratch folder. A message appears in the channel:
   ```
   keypeek: alice wants Bash on .env.local (env-file, high) in /Users/alice/app. React ✅ to allow or ❌ to deny.
   ```
   The session waits until someone reacts or the timeout runs out:

   | Reaction | What Claude Code does |
   |---|---|
   | ✅ | The call runs. No local prompt |
   | ❌ | The call is denied and the prompt ends with `✋ Denied by Slack security channel: rejected in Slack` |
   | None before the timeout | You are asked locally, with `🛡 Security approver did not answer, so you decide.` |

The Slack message carries only what the approver receives: tool, kind, target file or variable name, severity, user and working folder. It never includes command text, file contents or key values.

To write your own approver (Teams, PagerDuty, an internal API), read the JSON from stdin and print one line such as `{"decision":"allow"}`, `{"decision":"deny","approver":"secops","reason":"…"}` or `{"decision":"ask"}`. Exit 0. Any other exit code counts as no answer.

</details>

**Optional card view.** Install `keypeek-ui` from the same marketplace (`/plugin install keypeek-ui@keypeek`) to see each guard ask as a card. In the desktop app it is a keypeek pane, there is a line under the tool's row on every surface, and in the terminal a card sits above the permission prompt. It only displays what the guard decided and needs a Claude Code build with plugin hooks modules. See [`plugins/keypeek-ui`](plugins/keypeek-ui/README.md).

Limits: a script that loads `.env` itself (for example `dotenv` in `npm start`) is not seen before it runs; only its output is checked. Commands the agent starts still inherit your environment variables, so also set `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB`. A blocked prompt may still be kept in Claude Code's local prompt history. To turn the guard off, disable the keypeek plugin.

### Stop keys before they reach git

`keypeek precommit` checks the lines a commit adds and blocks the commit (exit 1) if one contains a known key format. It only runs `git diff --cached`, prints `file:line`, the provider and a 4-character preview, and lets the commit through if git is missing or anything goes wrong. To use it as a git hook:

```
printf '#!/bin/sh\nnpx --yes @evalogical/keypeek precommit\n' > .git/hooks/pre-commit && chmod +x .git/hooks/pre-commit
```

To commit anyway, use `git commit --no-verify`. This writes the hook file only when you run that line yourself; keypeek never installs it for you.

## Use it from other AI agents

For Codex, Cursor, Gemini CLI and any MCP client, `keypeek mcp` runs a read-only MCP server with one tool. By default it returns only the score and counts per surface; file paths only when asked, and never values or previews (needs keypeek 0.2.0 or later). For Codex, add this to `~/.codex/config.toml`:

```toml
[mcp_servers.keypeek]
command = "npx"
args = ["-y", "@evalogical/keypeek", "mcp"]
```

Agents without MCP can use an `AGENTS.md` snippet. Copy-paste setup for each is in [docs/agents.md](docs/agents.md).

## Use it in CI

A GitHub Action fails the job when a checkout contains a `.env` file with a real key. A CI runner has no agent transcripts or shell history, so it checks files only, and it ignores the job's own environment so it never flags the runner's secrets.

```yaml
- uses: actions/checkout@v4
- uses: Evalogical-Inc/keypeek@v1
  with:
    path: .          # directory to scan (default: .)
    fail-on: medium  # low, medium or high (default: medium; a key in a .env file is medium)
```

Use a Linux or macOS runner with Node 20 or later (GitHub's hosted runners have it). The report prints the 4-character preview and the file path into the job log, so keep that in mind for public repositories. Pin `version:` if you want a specific keypeek release.

## If keypeek finds something

1. **Rotate it first.** Anything in a transcript or history has already been in a model's context or on disk in plaintext. Treat it as exposed.
2. Move secrets out of project `.env` files and out of shell history: use a secrets manager or your OS keychain, and inject them at run time (for example `op run -- <command>` with 1Password, or the Doppler and Infisical CLIs).
3. Add a deny rule so your agent's file tools skip `.env`. In Claude Code `settings.json`:
   ```json
   { "permissions": { "deny": ["Read(./.env)", "Read(./.env.*)"] } }
   ```
   A deny rule is not a full barrier: shell commands can still read the file. Keep real secrets out of the project folder where you can.
4. Clear old transcripts you no longer need, and run keypeek again to confirm.

Check your agent's current docs for exact permission syntax, and for subprocess environment scrubbing options (third-party posts mention a `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` setting; keypeek reports whether it is set but has not verified its behavior).

## Trust: verify it yourself

The tool is small on purpose (about 430 lines of TypeScript, zero runtime dependencies), so you can check the promises instead of taking our word for it.

- **Read-only:** a test compares file modification times before and after a scan.
- **No full secrets in output:** a test scans both the text and JSON output for the full value.
- **No network, no writes, no spawned processes:** run this in a clone. It should print nothing.

  ```
  grep -rE "node:(http|https|http2|net|tls|dns|dgram|child_process)|fetch\(|writeFile|appendFile|createWriteStream" src
  ```
- Symlinks are not followed, so a scan cannot wander outside the folders it was given.
- Unreadable files are skipped silently; files over 50MB are skipped and listed.

Found a way it breaks these promises? See the [security policy](SECURITY.md).

## Who it's for

- **Vibe coders and solo builders** who let Claude Code, Cursor or Codex run in their projects and want to know what those tools can reach.
- **Developers with a messy home folder:** old `.env` files, keys pasted into shell history, keys pasted into chats.
- **Small teams and agencies** that want a quick check before handing a laptop or repo to an AI agent.

## How it differs from other tools

- **gitleaks, trufflehog, GitGuardian** find secrets in repositories and can be pointed at any folder. They do not know where AI agents keep transcripts, do not rank by how exposed a secret is to an agent, and do not check agent settings. keypeek is narrower on purpose.
- **Secrets managers and proxies** (1Password CLI, Doppler, Infisical, OneCLI) prevent the problem by keeping secrets out of the agent's reach. keypeek tells you whether you have the problem today. They work well together: audit, fix, audit again.

## FAQ

**Does it send my data anywhere?** No. There is no network code in the package, and no telemetry.

**Can it change or delete my files?** No. It only reads. A test checks that file modification times are unchanged after a scan.

**Will it show me my secrets?** No. It prints a 4-character prefix and the length, never the full value.

**It found a key in a transcript. What now?** Rotate the key. A transcript means a model has already seen it. Clearing the transcript afterwards is optional.

**Is it a replacement for gitleaks or a secrets manager?** No. Use those to prevent and catch leaks. keypeek checks what your AI agents can reach on this machine.

**Does it work on Windows?** Not tested yet. See the [roadmap](ROADMAP.md).

## Known limits

- Pattern-based. Expect some misses (new key formats) and a few false positives (high-entropy values that are not secrets). Help us with [more key formats](https://github.com/Evalogical-Inc/keypeek/issues/14).
- Transcripts are scanned as plain text lines because agent file formats change between versions. Cursor's SQLite chat store is not scanned.
- `.env` files inside dot-directories are not scanned.
- The config checks report whether a setting exists, not whether it fully protects you.
- macOS and Linux. Windows is untested.

## Roadmap

Ideas live as [GitHub issues](https://github.com/Evalogical-Inc/keypeek/issues?q=is%3Aissue+label%3Aroadmap), summarized in [ROADMAP.md](ROADMAP.md): a landing page, a Claude Code plugin, a shareable grade badge, a GitHub Action, an opt-in fix mode, Windows support. Questions and ideas are welcome in [Discussions](https://github.com/Evalogical-Inc/keypeek/discussions).

## Contributing and docs

- [Contributing](CONTRIBUTING.md) · [Runbook](docs/RUNBOOK.md) (add patterns, triage, release) · [Changelog](CHANGELOG.md) · [Security policy](SECURITY.md) · [Code of conduct](CODE_OF_CONDUCT.md)

```
npm install
npm test          # compiles, then runs node:test
node dist/src/cli.js
```

## License

MIT
