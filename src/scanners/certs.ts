import { X509Certificate } from "node:crypto";
import { open } from "node:fs/promises";
import type { Collector } from "../collector.js";
import { walk } from "../scan.js";
import { isUnprotected } from "./ssh.js";

// Certificates and key files under the scan roots. Local parsing only: node's built-in X509, no network, no revocation lookups.
// Reports certificates that are expired or expire within 30 days (not scored: it is hygiene, not exposure), and private
// key files with no passphrase (scored under credential files).
const EXT = /\.(pem|crt|cer|key)$/i;
const SKIP = new Set(["node_modules", "Library", "Applications", "Movies", "Music", "Pictures", "venv", "dist", "build", "target", "vendor", "Pods"]);
const SOON_DAYS = 30;
const MAX_READ = 1024 * 1024;
const BLOCK = /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g;

export async function scanCerts(roots: string[], c: Collector, now = new Date()): Promise<void> {
  for (const root of roots) {
    for await (const file of walk(root, { maxDepth: 6, skipDir: (n) => n.startsWith(".") || SKIP.has(n), match: (n) => EXT.test(n) })) {
      let text: string;
      try {
        const fh = await open(file, "r");
        const buf = Buffer.alloc(MAX_READ);
        const { bytesRead } = await fh.read(buf, 0, MAX_READ, 0);
        await fh.close();
        text = buf.subarray(0, bytesRead).toString("latin1");
      } catch {
        continue; // unreadable: skip
      }
      if (isUnprotected(text)) c.add({ provider: "Private key (no passphrase)", secret: `key:${file}` }, "credfile", file, 1, "high");
      for (const pem of (text.match(BLOCK) ?? []).slice(0, 5)) {
        try {
          const cert = new X509Certificate(pem);
          const days = Math.floor((new Date(cert.validTo).getTime() - now.getTime()) / 86_400_000);
          if (days > SOON_DAYS) continue;
          const ends = new Date(cert.validTo).toISOString().slice(0, 10);
          c.add({ provider: days < 0 ? "cert expired" : "cert expiring", secret: cert.fingerprint256, preview: ends }, "cert", file, 1, "low");
        } catch {
          // not a parseable certificate: skip
        }
      }
    }
  }
}
