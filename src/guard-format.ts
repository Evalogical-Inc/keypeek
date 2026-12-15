// Text for the guard's prompts. Claude Code shows hook reasons as plain text, so emphasis comes from
// an emoji, Unicode bold letters and aligned "Label: value" lines instead of markup.
// Only redacted previews (from redact.ts) ever reach these strings.

export type RiskKind = "env-file" | "history" | "proc-env" | "env-dump" | "secret-var" | "key-write" | "env-glob";

export interface Risk {
  tool: string; // Bash, Read, Grep, Write…
  kind: RiskKind;
  target: string; // ".env.local", ".zsh_history", "$OPENAI_API_KEY", "config.ts"
  severity: "high" | "medium";
  keys?: string[]; // redacted previews, e.g. "Anthropic sk-a…(40)"
}

export const KIND_INFO: Record<RiskKind, { what: string; effect: string }> = {
  "env-file": { what: "dotenv file: usually API keys, database URLs and passwords", effect: "its contents go into the model's context" },
  history: { what: "shell history: past commands, often with tokens typed inline", effect: "your history goes into the model's context" },
  "proc-env": { what: "a running process's environment variables", effect: "every variable goes into the model's context" },
  "env-dump": { what: "every environment variable in this shell", effect: "all exported keys are printed into the model's context" },
  "secret-var": { what: "a variable whose name marks it as a secret", effect: "its value is printed into the model's context" },
  "key-write": { what: "a hard-coded API key", effect: "the key lands in a file, then in git and the model's context" },
  "env-glob": { what: ".env files matched by a search pattern", effect: "matching lines go into the model's context" },
};

// "KEYPEEK" in Unicode mathematical sans-serif bold, so it stands out where markdown is not rendered.
export const BRAND = "🔐 𝗞𝗘𝗬𝗣𝗘𝗘𝗞";

const row = (label: string, value: string) => `${(label + ":").padEnd(8)} ${value}`;
const count = (n: number) => (n === 1 ? "1 key" : `${n} keys`);

export function formatAsk(r: Risk, footer = "→ Allow only if you mean to share it."): string {
  const i = KIND_INFO[r.kind];
  return [
    `${BRAND} · ${r.severity === "high" ? "⚠️ HIGH RISK" : "MEDIUM RISK"}`,
    row("Tool", r.tool),
    row("Target", r.target),
    row("What", i.what),
    ...(r.keys?.length ? [row("Keys", r.keys.join(", "))] : []),
    row("Effect", i.effect),
    footer,
  ].join("\n");
}

// PostToolUse: a key already reached the model through a tool's output.
export function formatWarn(tool: string, keys: string[], total: number): string {
  return [`${BRAND} · 🚨 KEY EXPOSED`, row("Tool", tool), row("Keys", keys.join(", ")), row("Effect", `${count(total)} now in the model's context`), "→ Rotate it."].join("\n");
}

// UserPromptSubmit: the prompt was stopped before it reached the model.
export function formatBlock(keys: string[], total: number): string {
  return [
    `${BRAND} · ⛔ PROMPT BLOCKED`,
    row("Keys", keys.join(", ")),
    row("Effect", `your message had ${count(total)}, so it was not sent to the model`),
    "→ Remove it and refer to the key by its environment variable name instead.",
  ].join("\n");
}
