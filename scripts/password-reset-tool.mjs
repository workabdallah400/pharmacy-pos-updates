#!/usr/bin/env node
/**
 * PharmacyPOS — one-time password recovery code generator (CLI).
 *
 * This tool is intentionally separate from the licence generator:
 *   scripts/license-tool.mjs  →  LIC2 licence / REVOKE tokens
 *   this file                 →  RST2 one-time password reset tokens
 *
 * The app verifies the code offline with its shipped public key, binds it to
 * one pharmacy (machine code) and one username, and burns it after one use.
 *
 * Usage
 *   npm run password:reset
 *   node scripts/password-reset-tool.mjs --mid EGYP-9B4C-D478-B27C --user admin --days 1
 *   node scripts/password-reset-tool.mjs --request "<الرسالة التي أرسلها العميل>"
 *
 * The private key is read from private/ exactly like the licence CLI
 * (ENV: PHARMACY_LICENSE_PRIVATE_KEY_JWK or PHARMACY_LICENSE_KEY_PASSPHRASE).
 */

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { loadPrivateKey, ROOT_DIR } from './license-core.mjs';

const require = createRequire(import.meta.url);
const studioCore = require('../license-studio/core.cjs');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUTPUT_FILE = path.join(ROOT_DIR, 'private', 'last-password-reset.txt');

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      out[key] = next;
      i += 1;
    } else {
      out[key] = true;
    }
  }
  return out;
}

function extractFromRequest(text) {
  const mid = (String(text || '').match(/EGYP-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}/i) || [''])[0];
  const userMatch =
    String(text || '').match(/المستخدم\s*:\s*([A-Za-z0-9._-]+)/) ||
    String(text || '').match(/\|\s*([A-Za-z0-9._-]+)\s*$/);
  return {
    mid: mid ? mid.toUpperCase() : '',
    username: userMatch ? userMatch[1] : ''
  };
}

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(String(answer || '').trim());
    });
  });
}

function normalizeMid(value) {
  return String(value || '').trim().toUpperCase();
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  let mid = normalizeMid(args.mid);
  let username = String(args.user || '').trim();

  if (args.request) {
    const parsed = extractFromRequest(String(args.request));
    if (!mid && parsed.mid) mid = parsed.mid;
    if (!username && parsed.username) username = parsed.username;
  }

  if (!mid) mid = normalizeMid(await ask('Pharmacy code (EGYP-XXXX-YYYY-ZZZZ): '));
  if (!username) username = (await ask('Username to reset: ')).trim();

  const daysRaw = args.days !== undefined ? args.days : await ask('Valid for how many days? [1-7] (default 1): ');
  const days = Math.max(1, Math.min(7, Number(daysRaw || 1) || 1));

  if (!studioCore.isValidMachineId(mid)) {
    console.error('\n[ERROR] Invalid pharmacy code. Expected EGYP-XXXX-YYYY-ZZZZ');
    process.exit(1);
  }
  if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
    console.error('\n[ERROR] Invalid username (3-32 chars: A-Z a-z 0-9 . _ -).');
    process.exit(1);
  }

  const privateKey = await loadPrivateKey();
  const result = studioCore.issuePasswordResetToken(privateKey, { mid, username, days });

  const message = [
    'كود استعادة كلمة المرور — صيدليتي',
    `الصيدلية: ${result.mid}`,
    `المستخدم: ${result.username}`,
    `ينتهي: ${new Date(result.expiresAt).toLocaleString('ar-EG')}`,
    '',
    result.token
  ].join('\n');

  console.log('\n=== RESET CODE (one-time) ===');
  console.log(result.token);
  console.log('\nPharmacy :', result.mid);
  console.log('Username :', result.username);
  console.log('Expires  :', result.expiresAt);
  console.log('Signature:', studioCore.inspectPasswordResetToken(privateKey, result.token).signatureValid ? 'valid' : 'INVALID');

  try {
    fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
    fs.writeFileSync(OUTPUT_FILE, message + '\n', 'utf8');
    console.log('\nReady-to-send message saved to:', OUTPUT_FILE);
  } catch (e) {
    // Writing the helper file must never block issuing the code.
  }

  console.log('\nSend the code to the customer. It can be used once.\n');
}

main().catch((err) => {
  console.error('\n[ERROR]', err.message || err);
  process.exit(1);
});
