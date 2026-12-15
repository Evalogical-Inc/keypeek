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

// Claude Code's desktop app shows a hook reason as one wrapped paragraph and clips long ones, so each
// message is a single short line with the most important part (tool → target) first.
export const KIND_INFO: Record<RiskKind, { what: string; effect: string }> = {
  "env-file": { what: "dotenv: API keys, DB URLs, passwords", effect: "Its contents go into the model's context" },
  history: { what: "shell history: often has inline tokens", effect: "Your history goes into the model's context" },
  "proc-env": { what: "a process's environment variables", effect: "Every variable goes into the model's context" },
  "env-dump": { what: "prints every environment variable", effect: "All exported keys go into the model's context" },
  "secret-var": { what: "a secret-named variable", effect: "Its value goes into the model's context" },
  "key-write": { what: "hard-coded API key", effect: "The key lands in a file, git and the model's context" },
  "env-glob": { what: ".env files matched by a search", effect: "Matching lines go into the model's context" },
};

// "KEYPEEK" in Unicode mathematical sans-serif bold, so it stands out where markdown is not rendered.
export const BRAND = "🔐 𝗞𝗘𝗬𝗣𝗘𝗘𝗞";

const count = (n: number) => (n === 1 ? "1 key" : `${n} keys`);

// 🔐 𝗞𝗘𝗬𝗣𝗘𝗘𝗞 · ⚠️ HIGH RISK · Bash → .env.local (dotenv: API keys, DB URLs, passwords). Its contents go into the model's context. Allow only if you mean to share it.
export function formatAsk(r: Risk, footer = "Allow only if you mean to share it."): string {
  const i = KIND_INFO[r.kind];
  const keys = r.keys?.length ? ` [${r.keys.join(", ")}]` : "";
  return `${BRAND} · ${r.severity === "high" ? "⚠️ HIGH RISK" : "MEDIUM RISK"} · ${r.tool} → ${r.target} (${i.what})${keys}. ${i.effect}. ${footer}`;
}

// PostToolUse: a key already reached the model through a tool's output.
export function formatWarn(tool: string, keys: string[], total: number): string {
  return `${BRAND} · 🚨 KEY EXPOSED · ${tool} output had ${count(total)} [${keys.join(", ")}]. It is now in the model's context: rotate it.`;
}

// UserPromptSubmit: the prompt was stopped before it reached the model.
export function formatBlock(keys: string[], total: number): string {
  return `${BRAND} · ⛔ PROMPT BLOCKED · your message had ${count(total)} [${keys.join(", ")}], so it was not sent. Refer to the key by its environment variable name instead.`;
}
