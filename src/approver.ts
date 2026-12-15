import { spawnSync } from "node:child_process";
import type { Risk } from "./guard-format.js";

// Optional external sign-off for a risky tool call. keypeek itself never touches the network: it runs a
// command the user configured in KEYPEEK_APPROVER (like a git hook) and reads one verdict from its stdout.
// That command may call a security team's service. It gets the Risk only (redacted previews, no command
// text, no file contents), so it can never receive a full secret.

export type Verdict = { decision: "allow" | "deny" | "ask"; reason?: string; approver?: string };

const DECISIONS = new Set(["allow", "deny", "ask"]);
const DEFAULT_TIMEOUT_S = 120;

// The last JSON line on stdout wins, so the approver may log progress lines before it.
export function parseVerdict(stdout: string): Verdict | null {
  const line = stdout.trim().split("\n").filter(Boolean).pop();
  if (!line) return null;
  try {
    const v = JSON.parse(line) as Record<string, unknown>;
    if (typeof v.decision !== "string" || !DECISIONS.has(v.decision)) return null;
    const s = (x: unknown) => (typeof x === "string" && x ? x.slice(0, 300) : undefined);
    return { decision: v.decision as Verdict["decision"], reason: s(v.reason), approver: s(v.approver) };
  } catch {
    return null;
  }
}

export interface ApproverResult {
  configured: boolean;
  verdict: Verdict | null; // null: not configured, failed, timed out or answered with garbage
}

export function askApprover(risk: Risk, cwd: string | undefined, env: NodeJS.ProcessEnv = process.env): ApproverResult {
  const cmd = env.KEYPEEK_APPROVER;
  if (!cmd) return { configured: false, verdict: null };
  const seconds = Number(env.KEYPEEK_APPROVER_TIMEOUT);
  const timeout = (Number.isFinite(seconds) && seconds > 0 ? seconds : DEFAULT_TIMEOUT_S) * 1000;
  const payload = { version: 1, risk, cwd: cwd ?? null, user: env.USER ?? null, at: new Date().toISOString() };
  const res = spawnSync(cmd, { shell: true, input: JSON.stringify(payload), timeout, encoding: "utf8", stdio: ["pipe", "pipe", "ignore"] });
  if (res.error || res.status !== 0) return { configured: true, verdict: null };
  return { configured: true, verdict: parseVerdict(res.stdout ?? "") };
}
