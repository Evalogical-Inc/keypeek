import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runAudit } from "../src/audit.js";
import { scanLine } from "../src/patterns.js";
import { redact } from "../src/redact.js";
import { renderReport } from "../src/report.js";

// Built at runtime so no secret-looking literal is committed (GitHub push protection).
const body = "aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY";
const ANT = "sk-" + "ant-" + body;
const OPENAI = "sk-" + body + "Zz";
const AWS = "AKIA" + "ABCDEFGHIJKLMNOP";

test("detects provider keys and keeps anthropic distinct from openai", () => {
  assert.equal(scanLine(`key=${ANT}`, false)[0].provider, "Anthropic");
  assert.equal(scanLine(`key=${OPENAI}`, false)[0].provider, "OpenAI");
  assert.equal(scanLine(`aws ${AWS}`, false)[0].provider, "AWS");
});

test("ignores placeholders and example keys", () => {
  assert.equal(scanLine("OPENAI_API_KEY=your-api-key-goes-here-123456", true).length, 0);
  assert.equal(scanLine("AKIAIOSFODNN7EXAMPLE", false).length, 0);
  assert.equal(scanLine("API_SECRET=aaaaaaaaaaaaaaaaaaaaaaaa", true).length, 0); // low entropy
});

test("generic rule flags high-entropy NAME=value but not twice with a provider hit", () => {
  const hits = scanLine(`OPENAI_API_KEY=${OPENAI}`, true);
  assert.equal(hits.length, 1);
  assert.equal(scanLine("DB_PASSWORD=Xk9#mQ2vLp7RtZ4wBn8s", true)[0].provider, "generic:DB_PASSWORD");
});

test("redact exposes only a 4-char prefix and the length", () => {
  assert.equal(redact(ANT), `sk-a…(${ANT.length})`);
});

function fixture() {
  const home = mkdtempSync(join(tmpdir(), "keypeek-"));
  const proj = join(home, "proj");
  mkdirSync(proj);
  writeFileSync(join(proj, ".env"), `OPENAI_API_KEY=${OPENAI}\nOTHER=1\n`);
  writeFileSync(join(proj, ".env.example"), `OPENAI_API_KEY=${OPENAI}\n`); // template: ignored
  mkdirSync(join(home, ".claude/projects/p"), { recursive: true });
  const line = JSON.stringify({ text: `here is my key ${ANT}` }) + "\n";
  writeFileSync(join(home, ".claude/projects/p/s.jsonl"), line.repeat(5));
  writeFileSync(join(home, ".zsh_history"), `: 1:0;export AWS_KEY=${AWS}\n`);
  return { home, proj };
}

test("audit finds each surface, dedupes repeats, skips templates", async () => {
  const { home } = fixture();
  const r = await runAudit({ home, roots: [home], cwd: home, history: true, env: {} });
  const by = (s: string) => r.findings.filter((f) => f.surface === s);
  assert.equal(by("envfile").length, 1);
  assert.equal(by("transcript").length, 1);
  assert.equal(by("transcript")[0].count, 5);
  assert.equal(by("history").length, 1);
  assert.ok(r.score < 100);
});

test("raw secrets never appear in text or JSON output", async () => {
  const { home } = fixture();
  const r = await runAudit({ home, roots: [home], cwd: home, history: true, env: { MY_API_TOKEN: OPENAI } });
  const out = renderReport(r) + JSON.stringify(r);
  for (const secret of [ANT, OPENAI, AWS, body]) assert.ok(!out.includes(secret), "leaked a secret");
});

test("audit is read-only: file mtimes unchanged", async () => {
  const { home, proj } = fixture();
  const files = [join(proj, ".env"), join(home, ".zsh_history"), join(home, ".claude/projects/p/s.jsonl")];
  const before = files.map((f) => statSync(f).mtimeMs);
  await runAudit({ home, roots: [home], cwd: home, history: true, env: {} });
  assert.deepEqual(files.map((f) => statSync(f).mtimeMs), before);
});

test("score caps each surface so many findings do not zero it", async () => {
  const { score } = await import("../src/score.js");
  const f = (i: number) => ({ provider: "x", surface: "envfile" as const, severity: "high" as const, file: "f", line: i, preview: "p", fp: String(i), count: 1 });
  const many = Array.from({ length: 50 }, (_, i) => f(i));
  assert.equal(score(many, []).score, 80); // envfile capped at 20
});

test("report fits the terminal width and keeps filenames visible", async () => {
  const { home } = fixture();
  const r = await runAudit({ home, roots: [home], cwd: home, history: true, env: {} });
  const text = renderReport(r, { cols: 80, color: false, home });
  for (const line of text.split("\n")) assert.ok(line.length <= 100, `line too wide: ${line.length}`);
  assert.ok(text.includes("~/.zsh_history") && text.includes("Next steps"));
});

test("an unknown flag gives a one-line message and exit code 2", async () => {
  const { spawnSync } = await import("node:child_process");
  const r = spawnSync(process.execPath, [join(import.meta.dirname, "../src/cli.js"), "--verison"], { encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.ok(/Unknown option '--verison'/.test(r.stderr) && r.stderr.trim().split("\n").length === 1, r.stderr);
});

test("mcp server: lists one read-only tool, returns counts without secrets, paths only on request", async () => {
  const { spawn } = await import("node:child_process");
  const { home } = fixture();
  const p = spawn(process.execPath, [join(import.meta.dirname, "../src/cli.js"), "mcp"], { env: { ...process.env, HOME: home, USERPROFILE: home }, cwd: home });
  const lines: any[] = [];
  let buf = "";
  p.stdout.on("data", (d) => {
    buf += d;
    for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) (lines.push(JSON.parse(buf.slice(0, i))), (buf = buf.slice(i + 1)));
  });
  const send = (o: object) => p.stdin.write(JSON.stringify(o) + "\n");
  const wait = async (n: number) => { for (let i = 0; i < 200 && lines.length < n; i++) await new Promise((r) => setTimeout(r, 50)); };
  send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });
  send({ jsonrpc: "2.0", method: "notifications/initialized" }); // no reply expected
  send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "audit_secret_exposure", arguments: {} } });
  send({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "audit_secret_exposure", arguments: { details: true, history: true } } });
  send({ jsonrpc: "2.0", id: 5, method: "nope" });
  await wait(5);
  p.kill();
  assert.equal(lines.length, 5);
  assert.equal(lines[0].result.serverInfo.name, "keypeek");
  assert.equal(lines[1].result.tools.length, 1);
  assert.equal(lines[1].result.tools[0].annotations.readOnlyHint, true);
  const counts = JSON.parse(lines[2].result.content[0].text);
  assert.ok(counts.total >= 2 && !("findings" in counts));
  const detailed = JSON.parse(lines[3].result.content[0].text);
  assert.ok(detailed.findings.length === detailed.total && detailed.findings.every((f: any) => !("preview" in f) && !("fp" in f)));
  assert.equal(lines[4].error.code, -32601);
  const all = JSON.stringify(lines);
  for (const secret of [ANT, OPENAI, AWS, body, "sk-a…"]) assert.ok(!all.includes(secret), "leaked a secret");
});

test("guard asks before an agent reads .env or history files, and allows templates", async () => {
  const { decide } = await import("../src/guard.js");
  const pre = (tool_name: string, tool_input: object) => decide({ hook_event_name: "PreToolUse", tool_name, tool_input: tool_input as Record<string, unknown> });
  const asks = (d: any) => d?.hookSpecificOutput?.permissionDecision === "ask";
  assert.ok(asks(pre("Read", { file_path: "/home/u/proj/.env" })));
  assert.ok(asks(pre("Read", { file_path: "/home/u/proj/.env.local" })));
  assert.ok(asks(pre("Edit", { file_path: "/home/u/.zsh_history" })));
  assert.ok(asks(pre("Grep", { pattern: "KEY", glob: "**/.env*" })));
  assert.equal(pre("Read", { file_path: "/home/u/proj/.env.example" }), null);
  assert.equal(pre("Read", { file_path: "/home/u/proj/src/env.ts" }), null);
  assert.equal(pre("Write", { file_path: "/home/u/proj/.env" }), null);
});

test("guard asks before shell commands that print secrets, not ones that only use them", async () => {
  const { checkBash } = await import("../src/guard.js");
  for (const c of ["cat .env", "source ./.env && npm start", "grep KEY '.env.production'", "echo $(cat proj/.env)", "env", "env | grep KEY", "printenv", "printenv OPENAI_API_KEY", "echo $API_TOKEN", 'echo "${DB_PASSWORD}"', "export -p", "tail ~/.bash_history"]) {
    assert.ok(checkBash(c), `should ask: ${c}`);
  }
  for (const c of ["ls -la", "npm test", 'curl -H "Authorization: Bearer $API_KEY" https://x', "env NODE_ENV=test node app.js", "export PATH=$PATH:/x", "cat .env.example", "printenv HOME", "echo $HOME"]) {
    assert.equal(checkBash(c), null, `should allow: ${c}`);
  }
});

test("guard warns when tool output contains a key and blocks prompts with keys, never echoing them", async () => {
  const { decide } = await import("../src/guard.js");
  const post: any = decide({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_response: { stdout: `ok\n${ANT}\n`, stderr: "" } });
  assert.ok(post.systemMessage.includes("Anthropic") && post.hookSpecificOutput.additionalContext.includes("rotate"));
  assert.equal(decide({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_response: { stdout: "all good" } }), null);
  const prompt: any = decide({ hook_event_name: "UserPromptSubmit", prompt: `use this key ${OPENAI} and ${AWS}` });
  assert.equal(prompt.decision, "block");
  assert.ok(prompt.reason.includes("2 keys"));
  assert.equal(decide({ hook_event_name: "UserPromptSubmit", prompt: "set OPENAI_API_KEY in .env please" }), null);
  const all = JSON.stringify([post, prompt]);
  for (const secret of [ANT, OPENAI, AWS, body]) assert.ok(!all.includes(secret), "leaked a secret");
});

test("guard CLI reads one event from stdin and fails open on bad input", async () => {
  const { spawnSync } = await import("node:child_process");
  const cli = join(import.meta.dirname, "../src/cli.js");
  const run = (input: string) => spawnSync(process.execPath, [cli, "guard"], { input, encoding: "utf8" });
  const ok = run(JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "Read", tool_input: { file_path: "/x/.env" } }));
  assert.equal(ok.status, 0);
  assert.equal(JSON.parse(ok.stdout).hookSpecificOutput.permissionDecision, "ask");
  const bad = run("not json");
  assert.equal(bad.status, 0);
  assert.equal(bad.stdout, "");
  assert.equal(run(JSON.stringify({ hook_event_name: "Stop" })).stdout, "");
});

test("credential files in home are scanned as their own surface, with npm and PyPI keys", async () => {
  const { home } = fixture();
  const NPM = "npm_" + "aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY2345";
  writeFileSync(join(home, ".npmrc"), `//registry.npmjs.org/:_authToken=${NPM}\n`);
  mkdirSync(join(home, ".aws"));
  writeFileSync(join(home, ".aws/credentials"), `[default]\naws_access_key_id = ${AWS}\n`);
  writeFileSync(join(home, ".cursor-note"), `${ANT}\n`); // not a listed file: ignored
  const r = await runAudit({ home, roots: [home], cwd: home, history: false, env: {} });
  const cred = r.findings.filter((f) => f.surface === "credfile");
  assert.deepEqual(cred.map((f) => f.provider).sort(), ["AWS", "npm"]);
  assert.ok(cred.every((f) => f.severity === "high"));
  const out = renderReport(r) + JSON.stringify(r);
  for (const secret of [NPM, AWS]) assert.ok(!out.includes(secret), "leaked a secret");
  assert.ok(renderReport(r, { home }).includes("Credential files"));
});

test("detects more provider key formats, each as its own provider", () => {
  const h = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"; // 64 hex
  const a = "aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY2zA4cE6gI8kM0oQ2sU4wY6aC8eG0iK2mO4qS6uW8yB1dF3hJ5lN7pR9tV1xZ3"; // 90 alnum
  const cases: [string, string][] = [
    ["OpenRouter", "sk-" + "or-v1-" + h],
    ["xAI", "xai-" + a.slice(0, 80)],
    ["Groq", "gsk_" + a.slice(0, 52)],
    ["Perplexity", "pplx-" + a.slice(0, 40)],
    ["Replicate", "r8_" + a.slice(0, 37)],
    ["GitLab", "glpat-" + a.slice(0, 20)],
    ["SendGrid", "SG." + a.slice(0, 22) + "." + a.slice(0, 43)],
    ["Twilio", "SK" + h.slice(0, 32)],
    ["Shopify", "shp" + "at_" + h.slice(0, 32)],
    ["DigitalOcean", "dop_v1_" + h],
    ["Databricks", "dapi" + h.slice(0, 32)],
    ["Supabase", "sbp_" + h.slice(0, 40)],
    ["Linear", "lin_api_" + a.slice(0, 40)],
    ["GoogleOAuth", "GOCSPX-" + a.slice(0, 28)],
    ["Telegram", "123456789:" + "AA" + a.slice(0, 33)],
  ];
  for (const [provider, key] of cases) {
    const hits = scanLine(`token ${key}`, false);
    assert.deepEqual(hits.map((x) => x.provider), [provider], `${provider}: ${hits.map((x) => x.provider)}`);
  }
  // not keys: plain words and short look-alikes
  assert.equal(scanLine("see pplx-docs and gsk_short and glpat-tooshort for details", false).length, 0);
});

test("guard v2: asks before a write that puts a key in a file, never echoing it", async () => {
  const { decide } = await import("../src/guard.js");
  const pre = (tool_name: string, tool_input: object) => decide({ hook_event_name: "PreToolUse", tool_name, tool_input: tool_input as Record<string, unknown> }) as any;
  const w = pre("Write", { file_path: "/p/config.ts", content: `const k = "${ANT}";` });
  assert.equal(w.hookSpecificOutput.permissionDecision, "ask");
  assert.ok(pre("Edit", { file_path: "/p/a.ts", old_string: "x", new_string: OPENAI }));
  assert.ok(pre("MultiEdit", { file_path: "/p/a.ts", edits: [{ old_string: "a", new_string: "b" }, { old_string: "c", new_string: AWS }] }));
  assert.equal(pre("Write", { file_path: "/p/a.ts", content: "const k = process.env.API_KEY;" }), null);
  for (const secret of [ANT, OPENAI, AWS, body]) assert.ok(!JSON.stringify(w).includes(secret), "leaked a secret");
});

test("guard v2: Stop summarises keys found in the session transcript, fails open without one", async () => {
  const { sessionSummary } = await import("../src/guard.js");
  const { home } = fixture();
  const d: any = await sessionSummary(join(home, ".claude/projects/p/s.jsonl"));
  assert.ok(d.systemMessage.includes("1 key") && d.systemMessage.includes("rotate"));
  assert.ok(!JSON.stringify(d).includes(ANT));
  assert.equal(await sessionSummary(join(home, "missing.jsonl")), null);
});

test("precommit: reports keys on added lines with file and line, ignores removed lines", async () => {
  const { scanDiff } = await import("../src/precommit.js");
  const diff = [
    "diff --git a/src/a.ts b/src/a.ts", "--- a/src/a.ts", "+++ b/src/a.ts", "@@ -1,2 +10,3 @@",
    ` context`, `+const a = "${ANT}";`, `-const old = "${OPENAI}";`, `+const b = 1;`,
  ].join("\n");
  const k = scanDiff(diff);
  assert.equal(k.length, 1);
  assert.deepEqual([k[0].file, k[0].line, k[0].provider], ["src/a.ts", 11, "Anthropic"]);
  assert.ok(!JSON.stringify(k).includes(ANT));
});

test("precommit CLI blocks a commit that adds a key and allows a clean one", async () => {
  const { spawnSync } = await import("node:child_process");
  const dir = mkdtempSync(join(tmpdir(), "keypeek-git-"));
  const git = (...a: string[]) => spawnSync("git", a, { cwd: dir, encoding: "utf8" });
  git("init", "-q");
  const cli = join(import.meta.dirname, "../src/cli.js");
  writeFileSync(join(dir, "ok.txt"), "hello\n");
  git("add", "ok.txt");
  assert.equal(spawnSync(process.execPath, [cli, "precommit"], { cwd: dir }).status, 0);
  writeFileSync(join(dir, "bad.txt"), `key=${ANT}\n`);
  git("add", "bad.txt");
  const r = spawnSync(process.execPath, [cli, "precommit"], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.ok(r.stderr.includes("bad.txt:1") && !r.stderr.includes(ANT));
});

test("pii: finds cards, IBANs, Aadhaar, PAN and context-gated SSNs, rejects look-alikes", async () => {
  const { scanPii, verhoeff } = await import("../src/pii.js");
  const kinds = (s: string) => scanPii(s).map((h) => h.provider);
  const card = "4111" + "1111" + "1111" + "1111";
  assert.deepEqual(kinds(`card ${card}`), ["pii:card"]);
  assert.deepEqual(kinds("4111 1111 1111 1111"), ["pii:card"]); // grouped: no keyword needed
  assert.deepEqual(kinds(`id,${card},x`), []); // bare digits without a card word: ignored
  assert.deepEqual(kinds(`lon -122.${card}`), []);
  assert.deepEqual(kinds(`card ${card.slice(0, 15)}2`), []); // fails Luhn
  assert.deepEqual(kinds("order 1700000000000 shipped"), []); // timestamp: no brand prefix
  assert.deepEqual(kinds("pay to GB82 WEST 1234 5698 7654 32 today"), ["pii:iban"]);
  assert.deepEqual(kinds("pay to GB82WEST12345698765433"), []); // bad checksum
  let a = "234567890123"; // 11 digits + brute-forced Verhoeff check digit
  const base = "23456789012";
  for (let i = 0; i < 10; i++) if (verhoeff(base + i)) a = base + i;
  assert.deepEqual(kinds(`aadhaar ${a.slice(0, 4)} ${a.slice(4, 8)} ${a.slice(8)}`), ["pii:aadhaar"]);
  assert.deepEqual(kinds(`row ${a} x`), []); // no keyword
  assert.deepEqual(kinds("pan ABCPE1234F"), ["pii:pan"]);
  assert.deepEqual(kinds("ssn 123-45-6789"), ["pii:ssn"]);
  assert.deepEqual(kinds("version 123-45-6789"), []); // no ssn context
  assert.deepEqual(kinds("ssn 000-12-3456"), []);
});

test("pii: audit reports transcripts and data files in their own section, never the value", async () => {
  const { home, proj } = fixture();
  const card = "4111" + "1111" + "1111" + "1111";
  const grouped = card.replace(/(\d{4})(?=\d)/g, "$1 ");
  writeFileSync(join(proj, "customers.csv"), `name,card\nAsha,${grouped}\nRavi,${grouped}\n`);
  writeFileSync(join(home, ".claude/projects/p/t.jsonl"), JSON.stringify({ text: `my card is ${card}` }) + "\n");
  const r = await runAudit({ home, roots: [home], cwd: home, history: false, env: {} });
  const pii = r.findings.filter((f) => f.surface === "pii");
  assert.equal(pii.length, 1); // same card, one finding
  assert.equal(pii[0].count, 3);
  assert.equal(pii[0].preview, "…1111");
  const out = renderReport(r) + JSON.stringify(r);
  assert.ok(!out.includes(card) && !out.includes("4111"), "leaked card data");
  assert.ok(out.includes("Personal data"));
});

test("project .mcp.json and .npmrc are scanned once; home-level .npmrc is not double counted", async () => {
  const { home, proj } = fixture();
  const NPM = "npm_" + "aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY2345";
  writeFileSync(join(proj, ".mcp.json"), JSON.stringify({ mcpServers: { x: { env: { KEY: OPENAI } } } }) + "\n");
  writeFileSync(join(home, ".npmrc"), `//registry.npmjs.org/:_authToken=${NPM}\n`);
  const r = await runAudit({ home, roots: [home], cwd: home, history: false, env: {} });
  const cred = r.findings.filter((f) => f.surface === "credfile");
  assert.deepEqual(cred.map((f) => f.provider).sort(), ["OpenAI", "npm"]);
  assert.ok(cred.every((f) => f.count === 1), "a file was scanned twice");
});

test("ssh: reports only private keys without a passphrase, never the key", async () => {
  const { isUnprotected } = await import("../src/scanners/ssh.js");
  const open = (cipher: string) => {
    const b = Buffer.concat([Buffer.from("openssh-key-v1\0", "latin1"), Buffer.from([0, 0, 0, cipher.length]), Buffer.from(cipher, "latin1"), Buffer.alloc(40, 1)]);
    return `-----BEGIN OPENSSH ${"PRIVATE"} KEY-----\n${b.toString("base64")}\n-----END OPENSSH PRIVATE KEY-----\n`;
  };
  assert.equal(isUnprotected(open("none")), true);
  assert.equal(isUnprotected(open("aes256-ctr")), false);
  assert.equal(isUnprotected("-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----\n"), true);
  assert.equal(isUnprotected("-----BEGIN RSA PRIVATE KEY-----\nProc-Type: 4,ENCRYPTED\nabc\n"), false);
  assert.equal(isUnprotected("-----BEGIN ENCRYPTED PRIVATE KEY-----\nabc\n"), false);
  assert.equal(isUnprotected("ssh-ed25519 AAAA user@host"), false);
  const { home } = fixture();
  mkdirSync(join(home, ".ssh"));
  writeFileSync(join(home, ".ssh/id_ed25519"), open("none"));
  writeFileSync(join(home, ".ssh/id_protected"), open("aes256-ctr"));
  writeFileSync(join(home, ".ssh/id_ed25519.pub"), "ssh-ed25519 AAAA user@host\n");
  const r = await runAudit({ home, roots: [join(home, "proj")], cwd: home, history: false, env: {} });
  const ssh = r.findings.filter((f) => f.provider.startsWith("SSH"));
  assert.equal(ssh.length, 1);
  assert.ok(ssh[0].file.endsWith("id_ed25519"));
});

test("badge: valid-looking SVG with grade and score, and no paths, previews or secrets", async () => {
  const { renderBadge } = await import("../src/badge.js");
  const { home } = fixture();
  const r = await runAudit({ home, roots: [home], cwd: home, history: true, env: {} });
  const svg = renderBadge(r);
  assert.ok(svg.startsWith("<svg ") && svg.endsWith("</svg>"));
  assert.equal((svg.match(/<text/g) ?? []).length, (svg.match(/<\/text>/g) ?? []).length);
  assert.ok(svg.includes(`>${r.grade}<`) && svg.includes(`${r.score}`));
  const leaks = [home, "keypeek-", ".env", ".zsh_history", "sk-a", "Anthropic", "OpenAI", "AKIA", ...r.findings.map((f) => f.preview), ...r.findings.map((f) => f.fp), ANT, OPENAI, AWS];
  for (const l of leaks) assert.ok(!svg.includes(l), `badge contains ${l}`);
  const cli = join(import.meta.dirname, "../src/cli.js");
  const { spawnSync } = await import("node:child_process");
  const out = spawnSync(process.execPath, [cli, "--badge", "--path", join(home, "nowhere"), "--no-history"], { encoding: "utf8", env: { ...process.env, HOME: home } });
  assert.equal(out.status, 0);
  assert.ok(out.stdout.trim().startsWith("<svg "));
});

test("certificates: reports expired and expiring certs, not scored; unprotected key files are credential findings", async () => {
  const { spawnSync } = await import("node:child_process");
  const { scanCerts } = await import("../src/scanners/certs.js");
  const { Collector } = await import("../src/collector.js");
  const { score } = await import("../src/score.js");
  const { home, proj } = fixture();
  const sh = (...a: string[]) => spawnSync("openssl", a, { encoding: "utf8" });
  const make = (name: string, days: string) =>
    assert.equal(sh("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(proj, `${name}.key`), "-out", join(proj, `${name}.crt`), "-days", days, "-subj", "/CN=keypeek-test").status, 0);
  make("short", "10");
  make("long", "400");
  sh("genrsa", "-aes128", "-passout", "pass:abc123", "-out", join(proj, "protected.key"), "2048");
  const find = async (now: Date) => {
    const c = new Collector();
    await scanCerts([proj], c, now);
    return c.findings;
  };
  const soon = (await find(new Date())).filter((f) => f.surface === "cert");
  assert.deepEqual(soon.map((f) => f.provider), ["cert expiring"]);
  const later = (await find(new Date(Date.now() + 20 * 86_400_000))).filter((f) => f.surface === "cert");
  assert.deepEqual(later.map((f) => f.provider), ["cert expired"]);
  assert.match(later[0].preview, /^\d{4}-\d{2}-\d{2}$/);
  const keys = (await find(new Date())).filter((f) => f.surface === "credfile");
  assert.equal(keys.length, 2); // short.key and long.key; the passphrase-protected one is not reported
  assert.ok(keys.every((f) => !f.file.endsWith("protected.key")));
  assert.equal(score(soon, []).score, 100); // certificates do not affect the score
});

test("guard prompts: one branded line that names the tool, target and kind of secret first", async () => {
  const { decide } = await import("../src/guard.js");
  const reason = (tool_name: string, tool_input: object) =>
    (decide({ hook_event_name: "PreToolUse", tool_name, tool_input: tool_input as Record<string, unknown> }) as any).hookSpecificOutput.permissionDecisionReason as string;
  const env = reason("Bash", { command: "cat .env.local" });
  assert.equal(env, "🔐 𝗞𝗘𝗬𝗣𝗘𝗘𝗞 · ⚠️ HIGH RISK · Bash → .env.local (dotenv: API keys, DB URLs, passwords). Its contents go into the model's context. Allow only if you mean to share it.");
  assert.ok(!env.includes("\n") && env.length < 200, "the desktop app wraps and clips long reasons");
  assert.match(reason("Read", { file_path: "/u/.zsh_history" }), /· Read → \.zsh_history \(shell history/);
  assert.match(reason("Bash", { command: "printenv OPENAI_API_KEY" }), /· Bash → \$OPENAI_API_KEY \(a secret-named variable\)/);
  assert.match(reason("Bash", { command: "env | grep KEY" }), /prints every environment variable/);
  assert.match(reason("Grep", { pattern: "x", glob: "**/.env*" }), /MEDIUM RISK/);
  const w = reason("Write", { file_path: "/p/config.ts", content: `k="${ANT}"` });
  assert.match(w, /· Write → config\.ts \(hard-coded API key\) \[Anthropic sk-a…/);
  const post: any = decide({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_response: { stdout: OPENAI } });
  assert.match(post.systemMessage, /^🔐 𝗞𝗘𝗬𝗣𝗘𝗘𝗞 · 🚨 KEY EXPOSED · Bash output had 1 key/);
  const block: any = decide({ hook_event_name: "UserPromptSubmit", prompt: OPENAI });
  assert.match(block.reason, /PROMPT BLOCKED/);
  for (const secret of [ANT, OPENAI, body]) assert.ok(!(env + w + post.systemMessage + block.reason).includes(secret), "leaked a secret");
});

test("approver: optional external sign-off gets only the redacted risk and fails back to asking", async () => {
  const { decide } = await import("../src/guard.js");
  const dir = mkdtempSync(join(tmpdir(), "keypeek-approver-"));
  const seen = join(dir, "stdin.json");
  const script = (name: string, body: string) => {
    const p = join(dir, name);
    writeFileSync(p, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    return p;
  };
  const write = { hook_event_name: "PreToolUse", tool_name: "Write", cwd: "/p", tool_input: { file_path: "/p/a.ts", content: `k="${ANT}"` } };
  const run = (approver: string | undefined, timeout?: string): any => {
    const saved = [process.env.KEYPEEK_APPROVER, process.env.KEYPEEK_APPROVER_TIMEOUT];
    if (approver) process.env.KEYPEEK_APPROVER = approver; else delete process.env.KEYPEEK_APPROVER;
    if (timeout) process.env.KEYPEEK_APPROVER_TIMEOUT = timeout; else delete process.env.KEYPEEK_APPROVER_TIMEOUT;
    try {
      return decide(write as any);
    } finally {
      if (saved[0] === undefined) delete process.env.KEYPEEK_APPROVER; else process.env.KEYPEEK_APPROVER = saved[0];
      if (saved[1] === undefined) delete process.env.KEYPEEK_APPROVER_TIMEOUT; else process.env.KEYPEEK_APPROVER_TIMEOUT = saved[1];
    }
  };
  const decision = (d: any) => d?.hookSpecificOutput?.permissionDecision;

  assert.equal(run(script("allow.sh", `cat > "${seen}"; echo progress; echo '{"decision":"allow"}'`)), null);
  const payload = JSON.parse((await import("node:fs")).readFileSync(seen, "utf8"));
  assert.deepEqual([payload.version, payload.risk.tool, payload.risk.kind, payload.risk.target, payload.cwd], [1, "Write", "key-write", "a.ts", "/p"]);
  assert.ok(!JSON.stringify(payload).includes(ANT) && !JSON.stringify(payload).includes(body), "approver got a secret");

  const deny = run(script("deny.sh", `echo '{"decision":"deny","approver":"secops","reason":"ticket SEC-1"}'`));
  assert.equal(decision(deny), "deny");
  assert.match(deny.hookSpecificOutput.permissionDecisionReason, /✋ Denied by secops: ticket SEC-1$/);

  const slow = run(script("slow.sh", `sleep 5; echo '{"decision":"allow"}'`), "1");
  assert.equal(decision(slow), "ask");
  assert.match(slow.hookSpecificOutput.permissionDecisionReason, /did not answer/);
  assert.equal(decision(run(script("junk.sh", "echo not-json"))), "ask");
  assert.equal(decision(run(script("fail.sh", `echo '{"decision":"allow"}'; exit 1`))), "ask");
  assert.equal(decision(run(join(dir, "missing.sh"))), "ask");
  assert.doesNotMatch(run(undefined).hookSpecificOutput.permissionDecisionReason, /approver/i);
});
