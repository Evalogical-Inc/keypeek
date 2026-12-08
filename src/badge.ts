import type { AuditResult } from "./types.js";

// A shareable score card as SVG. Grade, score and counts only: no paths, no previews, no provider names.
const COLOR: Record<string, string> = { A: "#16a34a", B: "#65a30d", C: "#d97706", D: "#ea580c", F: "#dc2626" };
const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
const SANS = "system-ui, -apple-system, Segoe UI, Helvetica, Arial, sans-serif";

export function renderBadge(r: AuditResult): string {
  const color = COLOR[r.grade] ?? "#6b6d74";
  const n = r.findings.length;
  const surfaces = new Set(r.findings.map((f) => f.surface)).size;
  const summary = n === 0 ? "No exposed secrets found" : `${n} finding${n === 1 ? "" : "s"} across ${surfaces} surface${surfaces === 1 ? "" : "s"}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="150" viewBox="0 0 480 150" role="img" aria-labelledby="t d">
  <title id="t">keypeek score ${r.score}, grade ${r.grade}</title>
  <desc id="d">${summary}. Which secrets AI coding agents can read on this machine.</desc>
  <rect x="0.5" y="0.5" width="479" height="149" rx="14" fill="#ffffff" stroke="#e6e6ea"/>
  <circle cx="75" cy="75" r="47" fill="${color}"/>
  <text x="75" y="97" text-anchor="middle" font-family="${MONO}" font-size="64" font-weight="700" fill="#ffffff">${r.grade}</text>
  <text x="145" y="52" font-family="${MONO}" font-size="22" font-weight="700" fill="#121212">keypeek</text>
  <text x="145" y="92" font-family="${SANS}" font-size="34" font-weight="600" fill="#121212">${r.score}<tspan font-size="20" font-weight="400" fill="#6b6d74"> / 100</tspan></text>
  <text x="145" y="118" font-family="${SANS}" font-size="15" fill="#4b4d54">${summary}</text>
  <text x="145" y="138" font-family="${MONO}" font-size="12" fill="#c2410c">npx @evalogical/keypeek</text>
</svg>`;
}
