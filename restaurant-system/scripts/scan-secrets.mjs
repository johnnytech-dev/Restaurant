#!/usr/bin/env node
/**
 * Fails if a built web bundle contains something that looks like a server secret.
 *   node scripts/scan-secrets.mjs apps/web/dist
 * Checks every text file (js, css, html, json, map, webmanifest, txt) for known secret shapes:
 * database URLs with passwords, Flutterwave secret keys and encryption keys, Africa's Talking keys, JWT/webhook
 * secret variable names, private keys, AWS/S3 keys, Sentry auth tokens, Resend/SendGrid keys. Public values
 * (Flutterwave PUBLIC key, Sentry DSN) are allowed.
 * Prints only the file, the rule and a masked preview, never the full match.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

const root = process.argv[2];
if (!root) {
  console.error('usage: node scripts/scan-secrets.mjs <build-dir>');
  process.exit(2);
}

const RULES = [
  ['postgres URL with password', /postgres(?:ql)?:\/\/[^\s:"'`/]+:[^\s@"'`]+@[^\s"'`]+/g],
  ['Flutterwave secret key', /FLWSECK(?:_TEST)?-[A-Za-z0-9]{16,}/g],
  ['Flutterwave encryption key', /FLWSECK_TEST[a-f0-9]{8,}|\bFLWENC[A-Za-z0-9_-]{8,}/g],
  ["Africa's Talking API key", /\batsk_[A-Za-z0-9]{20,}/g],
  ['private key block', /-----BEGIN (?:RSA |EC |OPENSSH |)PRIVATE KEY-----/g],
  ['AWS access key id', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
  ['Sentry auth token', /\bsntrys_[A-Za-z0-9_=-]{20,}/g],
  ['Resend API key', /\bre_[A-Za-z0-9]{24,}\b/g],
  ['SendGrid API key', /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{30,}/g],
  ['server secret variable', /\b(?:JWT_SECRET|RECEIPT_LINK_SECRET|PAYMENT_SECRET_KEY|PAYMENT_WEBHOOK_SECRET|SMS_API_KEY|STORAGE_SECRET|DATABASE_URL|DIRECT_URL|EMAIL_API_KEY|SEED_ADMIN_PASSWORD)\b/g],
];
const TEXT = new Set(['.js', '.mjs', '.css', '.html', '.json', '.map', '.webmanifest', '.txt', '.xml', '.svg']);

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else if (TEXT.has(extname(name))) yield path;
  }
}

const mask = (s) => (s.length <= 8 ? '***' : `${s.slice(0, 4)}…${s.slice(-2)} (${s.length} chars)`);
let findings = 0;
let scanned = 0;
for (const file of files(root)) {
  scanned++;
  const text = readFileSync(file, 'utf8');
  for (const [rule, pattern] of RULES) {
    for (const match of text.matchAll(pattern)) {
      findings++;
      console.error(`SECRET? ${relative(process.cwd(), file)}: ${rule}: ${mask(match[0])}`);
    }
  }
}
if (findings) {
  console.error(`\n${findings} possible secret(s) in the web bundle. Server secrets must never use a VITE_ prefix.`);
  process.exit(1);
}
console.log(`Secret scan passed: ${scanned} files in ${root}.`);
