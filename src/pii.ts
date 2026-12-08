import { randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createInterface } from "node:readline";
import type { Collector } from "./collector.js";
import { fingerprint } from "./redact.js";
import { walk } from "./scan.js";
import type { Hit } from "./types.js";

// Personal data detection. Only formats with a checksum or a strict shape are reported, to keep false positives low.
// Output never holds a value: a hit carries a masked preview, and its fingerprint is salted per run so it cannot be
// brute-forced back to a number.
// shortcut: no emails or phone numbers yet (too common to flag without a bulk threshold), card brands and IBAN
// countries are a fixed list. Add them when real use shows what is missing.

const SALT = randomBytes(8).toString("hex");

export function luhn(d: string): boolean {
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2 === 1) n = n * 2 > 9 ? n * 2 - 9 : n * 2;
    sum += n;
  }
  return sum % 10 === 0;
}

// Card brands by prefix and length: Visa, Mastercard, Amex, Discover, JCB, RuPay.
const BRANDS: [RegExp, number[]][] = [
  [/^4/, [13, 16, 19]],
  [/^(?:5[1-5]|2(?:2[2-9]|[3-6]\d|7[01]|720))/, [16]],
  [/^3[47]/, [15]],
  [/^(?:6011|65|64[4-9])/, [16, 19]],
  [/^35(?:2[89]|[3-8]\d)/, [16, 19]],
  [/^(?:60|65|81|82|508)/, [16]],
];

export function isCard(d: string): boolean {
  if (/^(\d)\1+$/.test(d)) return false;
  return BRANDS.some(([re, lens]) => re.test(d) && lens.includes(d.length)) && luhn(d);
}

const IBAN_COUNTRIES = new Set("AD AE AL AT AZ BA BE BG BH BR BY CH CR CY CZ DE DK DO EE EG ES FI FO FR GB GE GI GL GR GT HR HU IE IL IQ IS IT JO KW KZ LB LC LI LT LU LV MC MD ME MK MR MT MU NL NO PK PL PS PT QA RO RS SA SC SE SI SK SM ST SV TL TN TR UA VA VG XK".split(" "));

export function isIban(s: string): boolean {
  if (s.length < 15 || s.length > 34 || !IBAN_COUNTRIES.has(s.slice(0, 2))) return false;
  const moved = s.slice(4) + s.slice(0, 4);
  let rem = 0;
  for (const ch of moved) rem = Number(String(rem) + (/\d/.test(ch) ? ch : ch.charCodeAt(0) - 55)) % 97;
  return rem === 1;
}

const D = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]];
const P = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]];
export function verhoeff(d: string): boolean {
  let c = 0;
  [...d].reverse().forEach((ch, i) => (c = D[c][P[i % 8][Number(ch)]]));
  return c === 0;
}

const last4 = (s: string) => `…${s.slice(-4)}`;
const hit = (provider: string, value: string, preview: string): Hit => ({ provider, secret: fingerprint(SALT + value), preview });

export function scanPii(line: string): Hit[] {
  if (line.length < 9) return [];
  const out: Hit[] = [];
  // Cards: grouped digits (4-4-4-4, 4-6-5) count on their own; a bare digit run needs a card word on the line,
  // because long IDs and coordinates in data files pass the Luhn check about one time in ten.
  const cardWord = /\b(?:card|cc|ccnum|credit|debit|visa|mastercard|amex|pan|payment)\b/i.test(line);
  for (const m of line.matchAll(/(?<![\d-]|\d[.,])(?:\d{13,19}|\d{4}([ -])\d{4}\1\d{4}\1\d{1,7}|\d{4}([ -])\d{6}\2\d{5})(?![\d-]|[.,]\d)/g)) {
    const d = m[0].replace(/[ -]/g, "");
    if ((m[0].length > d.length || cardWord) && isCard(d)) out.push(hit("pii:card", d, last4(d)));
  }
  for (const m of line.matchAll(/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/g)) {
    const s = m[0].replace(/ /g, "");
    if (isIban(s)) out.push(hit("pii:iban", s, last4(s)));
  }
  // Aadhaar: a Verhoeff-valid 12-digit number passes by chance one time in ten, so it needs a keyword on the line.
  if (/\b(?:aadhaar|aadhar|uidai|uid)\b/i.test(line)) {
    for (const m of line.matchAll(/(?<!\d)[2-9]\d{3} ?\d{4} ?\d{4}(?!\d)/g)) {
      const d = m[0].replace(/ /g, "");
      if (!/^(\d)\1+$/.test(d) && verhoeff(d)) out.push(hit("pii:aadhaar", d, last4(d)));
    }
  }
  for (const m of line.matchAll(/\b[A-Z]{3}[ABCFGHLJPT][A-Z]\d{4}[A-Z]\b/g)) out.push(hit("pii:pan", m[0], "(masked)"));
  if (/\b(?:ssn|social security)\b/i.test(line)) {
    for (const m of line.matchAll(/(?<![\d-])(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}(?![\d-])/g)) out.push(hit("pii:ssn", m[0], "(masked)"));
  }
  return out;
}

const DATA = /\.(csv|tsv|sql|ndjson)$/i;
const SKIP = new Set(["node_modules", "Library", "Applications", "Movies", "Music", "Pictures", "venv", "dist", "build", "target", "vendor", "Pods"]);
const MAX_BYTES = 50 * 1024 * 1024;

export async function scanPiiFile(file: string, c: Collector): Promise<void> {
  try {
    const st = await stat(file);
    if (!st.isFile() || st.size > MAX_BYTES) return;
    const rl = createInterface({ input: createReadStream(file, { encoding: "utf8" }), crlfDelay: Infinity });
    let n = 0;
    for await (const line of rl) {
      n++;
      for (const h of scanPii(line)) c.add(h, "pii", file, n, "medium");
    }
  } catch {
    // unreadable: skip
  }
}

// Data exports (CSV, TSV, SQL dumps, NDJSON) under the scan roots.
export async function scanPiiData(roots: string[], c: Collector): Promise<void> {
  for (const root of roots) {
    for await (const f of walk(root, { maxDepth: 6, skipDir: (n) => n.startsWith(".") || SKIP.has(n), match: (n) => DATA.test(n) })) await scanPiiFile(f, c);
  }
}
