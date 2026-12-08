import { open, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fingerprint, redact } from "../redact.js";
import type { Collector } from "../collector.js";

// Reports private keys in ~/.ssh that have no passphrase: anything that can read the file can use the key.
// Passphrase-protected keys are not reported. Only the first 16 KB of each file is read.
const SKIP = /\.pub$|^known_hosts|^authorized_keys|^config$|^environment$/;
const BEGIN = /-----BEGIN ((?:[A-Z]+ )?)PRIVATE KEY-----/;

// OpenSSH format: base64 body starts with "openssh-key-v1\0", then a length-prefixed cipher name ("none" = unprotected).
function opensshUnprotected(text: string): boolean {
  const body = text.split(/-----(?:BEGIN|END) OPENSSH PRIVATE KEY-----/)[1]?.replace(/\s+/g, "") ?? "";
  const buf = Buffer.from(body.slice(0, 120), "base64");
  if (buf.subarray(0, 15).toString("latin1") !== "openssh-key-v1\0") return false;
  const n = buf.readUInt32BE(15);
  return buf.subarray(19, 19 + n).toString("latin1") === "none";
}

export function isUnprotected(text: string): boolean {
  const m = BEGIN.exec(text);
  if (!m) return false;
  if (m[1] === "OPENSSH ") return opensshUnprotected(text);
  if (m[1] === "ENCRYPTED ") return false;
  return !/Proc-Type:\s*4,ENCRYPTED/.test(text);
}

export async function scanSsh(home: string, c: Collector): Promise<void> {
  const dir = join(home, ".ssh");
  let ents;
  try {
    ents = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of ents) {
    if (!e.isFile() || SKIP.test(e.name)) continue; // symlinks are skipped like everywhere else
    const file = join(dir, e.name);
    try {
      const fh = await open(file, "r");
      const buf = Buffer.alloc(16384);
      const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
      await fh.close();
      const text = buf.subarray(0, bytesRead).toString("latin1");
      if (isUnprotected(text)) c.add({ provider: "SSH key (no passphrase)", secret: `ssh:${fingerprint(file)}` }, "credfile", file, 1, "high");
    } catch {
      // unreadable: skip
    }
  }
}
