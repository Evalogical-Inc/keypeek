# keypeek-ui

An optional add-on to the [keypeek](../../README.md) plugin for Claude Code. When `keypeek guard` asks before an agent reaches for a secret (a `.env` file, shell history, a secret-named variable, a key being written), this plugin shows that ask as a card instead of one line of text.

| Where | What you see |
|---|---|
| Desktop app: a **keypeek** pane | `🔐 keypeek` with a HIGH or MEDIUM RISK label. A card with `Bash → .env.local`, what kind of secret it is, any keys (redacted) and the effect. The status is *Waiting for your answer*, *Allowed*, *Denied by you* or *Blocked* (by a `KEYPEEK_APPROVER`). Below the card, earlier events from this session |
| Every surface: under the tool's row | `🔐 keypeek · .env.local · Allowed` |
| Terminal: above the permission prompt | A bordered card with the same fields. Claude Code keeps its own Allow and Deny buttons |
| A toast | `keypeek: Bash → .env.local needs your OK` |

Type `/keypeek-ui` to open the pane yourself.

## How it works

It only displays. keypeek's own `PreToolUse` hook still decides every call, and this plugin passes each verdict on unchanged:

```tsx
on('tool.check', async ($, e, next) => {
  const v = await next(e)                         // the engine's verdict, keypeek's ask included
  if (v.reason?.includes('𝗞𝗘𝗬𝗣𝗘𝗘𝗞')) record(parse(v.reason))
  return v                                        // never changed
})
```

It reads only the reason keypeek returned, which holds redacted previews. It never reads the tool's input, so a `Write` with a key in it never shows in the pane. It makes no network requests and writes no files. Its event list lives in the session's state and is cleared when the session ends.

## Install

It needs a Claude Code build with plugin hooks modules ("mods") and the `keypeek` plugin 0.3.0 or later, because it reads keypeek's one-line guard reason.

```
/plugin marketplace add Evalogical-Inc/keypeek
/plugin install keypeek@keypeek
/plugin install keypeek-ui@keypeek
```

Without it, keypeek's guard works exactly the same, with the one-line prompt.

## Develop

```
claude plugin validate plugins/keypeek-ui
claude plugin test plugins/keypeek-ui
```
