import { basename } from "node:path";
import { Collector } from "./collector.js";
import { scanFile } from "./scan.js";
import { scanLine, SECRET_NAME } from "./patterns.js";
import { fingerprint, redact } from "./redact.js";
import { ENV, TEMPLATE } from "./scanners/envfiles.js";
import { FILES as HISTORY_FILES } from "./scanners/history.js";
import { askApprover } from "./approver.js";
import { formatAsk, formatBlock, formatWarn, type Risk, type RiskKind } from "./guard-format.js";
import type { Hit } from "./types.js";

// Claude Code hook handler. Reads one hook event, returns a decision or null (no opinion).
// Read-only and offline like the audit: it looks at the event JSON only and never at the files it names.
// Only redacted previews (4-char prefix + length) ever appear in its output.

export interface HookInput {
  hook_event_name?: string;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
  tool_response?: unknown;
  prompt?: string;
  transcript_path?: string;
  cwd?: string;
}

export type Decision = Record<string, unknown> | null;

// Claude Code hook event names, as sent in hook_event_name and echoed back in hookSpecificOutput.hookEventName.
const PRE_TOOL_USE = "PreToolUse";
const POST_TOOL_USE = "PostToolUse";
const USER_PROMPT_SUBMIT = "UserPromptSubmit";

const HISTORY = new Set(HISTORY_FILES.map((f) => basename(f)));
const FILE_TOOLS = new Set(["Read", "Edit", "MultiEdit"]);
const WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit"]);

type Sensitive = { kind: RiskKind; target: string };

// What kind of secret store a path is, or null. Mirrors what the audit treats as an env file or a history file.
export function sensitivePath(p: string): Sensitive | null {
  const name = basename(p.replace(/\/+$/, ""));
  if (ENV.test(name) && !TEMPLATE.test(name)) return { kind: "env-file", target: name };
  if (HISTORY.has(name)) return { kind: "history", target: name };
  if (/^\/proc\/[^/]+\/environ$/.test(p)) return { kind: "proc-env", target: p };
  return null;
}

const risk = (tool: string, kind: RiskKind, target: string, keys?: string[]): Risk => ({
  tool,
  kind,
  target,
  severity: kind === "env-glob" ? "medium" : "high",
  ...(keys ? { keys } : {}),
});

const str = (v: unknown): string => (typeof v === "string" ? v : "");

// Strips quotes so `cat ".env"` and `cat '.env'` read like `cat .env`.
const words = (s: string) => s.split(/\s+/).map((w) => w.replace(/^["']+|["']+$/g, "")).filter(Boolean);

export function checkBash(cmd: string): Risk | null {
  // Any word that names a sensitive file: cat .env, source .env, grep KEY ~/.zsh_history, $(cat .env)
  for (const tok of cmd.split(/[\s;|&()<>`'"=]+/)) {
    const s = tok ? sensitivePath(tok) : null;
    if (s) return risk("Bash", s.kind, s.target);
  }
  for (const seg of cmd.split(/\|\||&&|[;|\n&]/)) {
    const w = words(seg);
    while (w.length && (w[0] === "sudo" || w[0] === "command" || /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0]))) w.shift();
    if (!w.length) continue;
    const [cmd0, ...args] = [basename(w[0]), ...w.slice(1)];
    const flagsOnly = args.every((a) => a.startsWith("-"));
    const dump = risk("Bash", "env-dump", [cmd0, ...args].join(" "));
    if (cmd0 === "env" && flagsOnly) return dump;
    if (cmd0 === "printenv" && (args.length === 0 || args.some((a) => SECRET_NAME.test(a)))) return args.length ? risk("Bash", "secret-var", `$${args.find((a) => SECRET_NAME.test(a))}`) : dump;
    if ((cmd0 === "export" || cmd0 === "declare" || cmd0 === "typeset") && flagsOnly) return dump;
    if (cmd0 === "set" && args.length === 0) return dump;
    if (cmd0 === "echo" || cmd0 === "printf") {
      for (const m of seg.matchAll(/\$\{?([A-Za-z_][A-Za-z0-9_]*)/g)) {
        if (SECRET_NAME.test(m[1])) return risk("Bash", "secret-var", `$${m[1]}`);
      }
    }
  }
  return null;
}

export function checkTool(tool: string, input: Record<string, unknown>): Risk | null {
  if (FILE_TOOLS.has(tool)) {
    const s = sensitivePath(str(input.file_path));
    return s && risk(tool, s.kind, s.target);
  }
  if (tool === "Grep") {
    const s = sensitivePath(str(input.path));
    if (s) return risk(tool, s.kind, s.target);
    const glob = str(input.glob);
    if (/(^|[/{,])\.env/.test(glob) && !TEMPLATE.test(glob)) return risk(tool, "env-glob", glob);
    return null;
  }
  if (tool === "Bash") return checkBash(str(input.command));
  return null;
}

// The text a Write/Edit/MultiEdit would put into a file.
function newText(tool: string, input: Record<string, unknown>): string[] {
  if (tool === "Write") return [str(input.content)];
  if (tool === "Edit") return [str(input.new_string)];
  if (tool === "MultiEdit" && Array.isArray(input.edits)) return input.edits.map((e) => str((e as Record<string, unknown>)?.new_string));
  return [];
}

export function checkWrite(tool: string, input: Record<string, unknown>): Risk | null {
  const hits = findKeys(newText(tool, input));
  if (!hits.length) return null;
  return risk(tool, "key-write", basename(str(input.file_path)) || "a file", previews(hits));
}

// Collects every string inside a tool response (objects, arrays), so keys are matched on their own lines
// rather than inside JSON-escaped text where "\n" would glue onto the key.
function strings(v: unknown, out: string[], depth = 0): string[] {
  if (depth > 20) return out;
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) for (const x of v) strings(x, out, depth + 1);
  else if (v && typeof v === "object") for (const x of Object.values(v)) strings(x, out, depth + 1);
  return out;
}

// Provider formats only (generic=false): tool output and prompts are prose and code, not config.
export function findKeys(text: string[]): Hit[] {
  const seen = new Map<string, Hit>();
  for (const t of text) for (const line of t.split("\n")) for (const h of scanLine(line, false)) seen.set(fingerprint(h.secret), h);
  return [...seen.values()];
}

// Up to 3 "Provider prefix…(len)" previews, plus "and N more".
function previews(hits: Hit[]): string[] {
  const shown = hits.slice(0, 3).map((h) => `${h.provider} ${redact(h.secret)}`);
  return hits.length > 3 ? [...shown, `and ${hits.length - 3} more`] : shown;
}
const describe = (hits: Hit[]) => previews(hits).join(", ");

const preDecision = (permissionDecision: "ask" | "deny", reason: string): Decision => ({
  hookSpecificOutput: { hookEventName: PRE_TOOL_USE, permissionDecision, permissionDecisionReason: reason },
});

export function decide(e: HookInput): Decision {
  const event = e.hook_event_name;
  if (event === PRE_TOOL_USE && e.tool_name && e.tool_input && typeof e.tool_input === "object") {
    const r = checkTool(e.tool_name, e.tool_input) ?? (WRITE_TOOLS.has(e.tool_name) ? checkWrite(e.tool_name, e.tool_input) : null);
    if (!r) return null;
    const text = formatAsk(r);
    // Optional external sign-off. Anything but a clear allow/deny falls back to asking the user.
    const { configured, verdict } = askApprover(r, e.cwd);
    const who = verdict?.approver ?? "Security approver";
    if (verdict?.decision === "allow") return null;
    if (verdict?.decision === "deny") return preDecision("deny", formatAsk(r, `✋ Denied by ${who}${verdict.reason ? `: ${verdict.reason}` : "."}`));
    if (verdict?.reason) return preDecision("ask", `${text}\n🛡 ${who}: ${verdict.reason}`);
    return preDecision("ask", configured && !verdict ? `${text}\n🛡 Security approver did not answer, so you decide.` : text);
  }
  if (event === POST_TOOL_USE) {
    const hits = findKeys(strings(e.tool_response, []));
    if (!hits.length) return null;
    const what = describe(hits);
    const n = hits.length === 1 ? "a key" : `${hits.length} keys`;
    return {
      systemMessage: formatWarn(e.tool_name ?? "tool", previews(hits), hits.length),
      hookSpecificOutput: {
        hookEventName: POST_TOOL_USE,
        additionalContext: `keypeek: the ${e.tool_name ?? "tool"} output above contains ${n} (${what}). Do not repeat the value in replies, files or commands. Tell the user to rotate it.`,
      },
    };
  }
  if (event === USER_PROMPT_SUBMIT) {
    const hits = findKeys([str(e.prompt)]);
    if (!hits.length) return null;
    return {
      decision: "block",
      reason: formatBlock(previews(hits), hits.length),
    };
  }
  return null;
}

// Stop: one summary of every key that appeared in this session's transcript. Reads only the transcript Claude Code names.
export async function sessionSummary(transcript: string): Promise<Decision> {
  const c = new Collector();
  await scanFile(transcript, "transcript", "high", c, false);
  const found = c.findings;
  if (!found.length) return null;
  const list = found.slice(0, 5).map((f) => `${f.provider} ${f.preview}`).join(", ");
  const more = found.length > 5 ? ` and ${found.length - 5} more` : "";
  return { systemMessage: `keypeek: ${found.length === 1 ? "1 key" : `${found.length} keys`} appeared in this session (${list}${more}). They are in the model's context: rotate them.` };
}

// Fails open: unreadable input or any error means no output and exit 0, so the guard never breaks a session.
export async function runGuard(): Promise<void> {
  try {
    let raw = "";
    for await (const chunk of process.stdin) raw += chunk;
    const e = JSON.parse(raw) as HookInput;
    const d = e.hook_event_name === "Stop" && typeof e.transcript_path === "string" ? await sessionSummary(e.transcript_path) : decide(e);
    if (d) process.stdout.write(JSON.stringify(d) + "\n");
  } catch {
    // no opinion
  }
}
