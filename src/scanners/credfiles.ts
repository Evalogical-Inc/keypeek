import { join } from "node:path";
import type { Collector } from "../collector.js";
import { scanFile } from "../scan.js";

// Files in the home folder where tools keep credentials in plain text, and agent/MCP configs where keys get pasted.
// shortcut: fixed list, home-relative only; project-level files (.npmrc, .mcp.json) and ~/.ssh keys are not covered yet.
export const FILES = [
  ".aws/credentials",
  ".npmrc",
  ".pypirc",
  ".netrc",
  ".docker/config.json",
  ".kube/config",
  ".config/gh/hosts.yml",
  ".config/gcloud/application_default_credentials.json",
  ".claude.json",
  ".claude/settings.json",
  ".claude/settings.local.json",
  ".cursor/mcp.json",
  ".codex/config.toml",
  ".gemini/settings.json",
];

export async function scanCredFiles(home: string, c: Collector): Promise<void> {
  for (const f of FILES) await scanFile(join(home, f), "credfile", "high", c, true);
}
