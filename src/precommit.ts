import { execFileSync } from "node:child_process";
import { scanLine } from "./patterns.js";
import { redact } from "./redact.js";

// Scans the lines a commit adds (git diff --cached) for known key formats. Read-only and offline: it only runs `git diff`.
// Exit 1 blocks the commit. Anything unexpected (not a repo, no git) lets the commit through, so a broken tool never blocks work.

export interface StagedKey {
  file: string;
  line: number;
  provider: string;
  preview: string;
}

export function scanDiff(diff: string): StagedKey[] {
  const out: StagedKey[] = [];
  let file = "";
  let line = 0;
  for (const l of diff.split("\n")) {
    if (l.startsWith("+++ ")) file = l.startsWith("+++ b/") ? l.slice(6) : "";
    else if (l.startsWith("@@")) line = Number(/\+(\d+)/.exec(l)?.[1] ?? 0) - 1;
    else if (l.startsWith("+") && file) {
      line++;
      for (const h of scanLine(l.slice(1), false)) out.push({ file, line, provider: h.provider, preview: redact(h.secret) });
    } else if (!l.startsWith("-") && !l.startsWith("\\")) line++;
  }
  return out;
}

export function runPrecommit(): number {
  let diff: string;
  try {
    diff = execFileSync("git", ["diff", "--cached", "-U0", "--no-color", "--no-ext-diff"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return 0;
  }
  const keys = scanDiff(diff);
  if (!keys.length) return 0;
  const n = keys.length === 1 ? "a key" : `${keys.length} keys`;
  console.error(`keypeek: commit blocked, it adds ${n}:`);
  for (const k of keys.slice(0, 10)) console.error(`  ${k.file}:${k.line}  ${k.provider} ${k.preview}`);
  if (keys.length > 10) console.error(`  and ${keys.length - 10} more`);
  console.error("Remove it, move it to an environment variable, and rotate it if it was ever pushed. To commit anyway: git commit --no-verify");
  return 1;
}
