import type { ConfigCheck, Finding, Surface } from "./types.js";

const WEIGHT = { high: 15, medium: 8, low: 2 };
// Per-surface caps (sum to 100) so one noisy surface can't zero the score and hide progress elsewhere.
const CAP: Record<Exclude<Surface, "cert"> | "config", number> = { transcript: 30, history: 20, envfile: 20, credfile: 10, procenv: 5, pii: 5, config: 10 };

export function score(findings: Finding[], checks: ConfigCheck[]): { score: number; grade: string } {
  const raw: Record<string, number> = { config: checks.filter((c) => c.status === "warn").length * 5 };
  for (const f of findings) raw[f.surface] = (raw[f.surface] ?? 0) + WEIGHT[f.severity];
  // Surfaces without a cap (certificates) are reported but do not affect the score.
  const penalty = Object.entries(raw).reduce((s, [k, v]) => s + (k in CAP ? Math.min(v, CAP[k as keyof typeof CAP]) : 0), 0);
  const score = Math.max(0, 100 - penalty);
  const grade = score >= 90 ? "A" : score >= 75 ? "B" : score >= 55 ? "C" : score >= 35 ? "D" : "F";
  return { score, grade };
}
