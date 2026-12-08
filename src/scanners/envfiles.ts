import { basename } from "node:path";
import type { Collector } from "../collector.js";
import { scanFile, walk } from "../scan.js";

const SKIP = new Set(["node_modules", "Library", "Applications", "Movies", "Music", "Pictures", "venv", "dist", "build", "target", "vendor", "Pods"]);
export const ENV = /^\.env(\..+)?$/;
export const TEMPLATE = /\.(example|sample|template|dist)$/;

// Project-level config files that hold credentials, scanned next to the .env files.
const PROJECT_CREDS = new Set([".mcp.json", ".npmrc"]);

// Dot-directories are skipped (covers .git); files inside them are not scanned.
// `done` lists files another scanner already covered, so a home-level .npmrc is not counted twice.
export async function scanEnvFiles(roots: string[], c: Collector, done = new Set<string>()): Promise<void> {
  for (const root of roots) {
    const files = walk(root, { maxDepth: 6, skipDir: (n) => n.startsWith(".") || SKIP.has(n), match: (n) => PROJECT_CREDS.has(n) || (ENV.test(n) && !TEMPLATE.test(n)) });
    for await (const f of files) {
      if (done.has(f)) continue;
      if (PROJECT_CREDS.has(basename(f))) await scanFile(f, "credfile", "high", c, true);
      else await scanFile(f, "envfile", "medium", c, true);
    }
  }
}
