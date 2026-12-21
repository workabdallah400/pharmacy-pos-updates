/**
 * Generates the Ed25519 keypair used to sign pharmacy licence tokens.
 *
 *   node scripts/license-keygen.mjs            # writes private/license-private-key.jwk.json
 *   node scripts/license-keygen.mjs --encrypt  # writes an AES-GCM encrypted PKCS8 file
 *
 * Only the PUBLIC key is written into the application (src/utils/licensePublicKey.js).
 * The private key stays in private/ which is git-ignored and MUST never be shipped.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const args = process.argv.slice(2);
const shouldEncrypt = args.includes('--encrypt');
const kidArg = args.find((a) => a.startsWith('--kid='));
const KID = kidArg ? kidArg.split('=')[1] : '2026-11';

function askPassphrase() {
  if (process.env.PHARMACY_LICENSE_KEY_PASSPHRASE) {
    return Promise.resolve(process.env.PHARMACY_LICENSE_KEY_PASSPHRASE);
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question('ادخل كلمة مرور قوية (8 أحرف على الأقل) لتشفير المفتاح الخاص: ', (ans) => {
      rl.close();
      resolve(ans.trim());
    });
  });
}

async function main() {
  console.log('🔐 توليد زوج مفاتيح Ed25519 جديد لتوقيع تراخيص صيدليتي...');
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pubJwk = publicKey.export({ format: 'jwk' });
  const privJwk = privateKey.export({ format: 'jwk' });

  const pubFilePath = path.join(rootDir, 'src', 'utils', 'licensePublicKey.js');
  const pubContent = `/**
 * Official Ed25519 PUBLIC keys used to verify offline licence tokens.
 * This file is bundled into the application and may be distributed freely.
 * The matching PRIVATE key lives in private/ and is git-ignored.
 *
 * Generated: ${new Date().toISOString()}
 * Key ID: ${KID}
 */
export const CURRENT_KID = '${KID}';

export const LICENSE_PUBLIC_KEYS = {
  '${KID}': {
    "kty": "OKP",
    "crv": "Ed25519",
    "x": "${pubJwk.x}"
  }
};
`;
  fs.writeFileSync(pubFilePath, pubContent, 'utf8');
  console.log(`✅ المفتاح العام: ${pubFilePath}`);

  const privateDir = path.join(rootDir, 'private');
  if (!fs.existsSync(privateDir)) fs.mkdirSync(privateDir, { recursive: true });

  if (shouldEncrypt) {
    const passphrase = await askPassphrase();
    if (!passphrase || passphrase.length < 8) {
      console.error('❌ كلمة المرور يجب ألا تقل عن 8 أحرف.');
      process.exit(1);
    }
    const privPkcs8 = privateKey.export({ format: 'der', type: 'pkcs8' });
    const salt = crypto.randomBytes(16);
    const iv = crypto.randomBytes(12);
    const iterations = 600000;
    const derivedKey = crypto.pbkdf2Sync(passphrase, salt, iterations, 32, 'sha256');
    const cipher = crypto.createCipheriv('aes-256-gcm', derivedKey, iv);
    const ciphertext = Buffer.concat([cipher.update(privPkcs8), cipher.final()]);
    const tag = cipher.getAuthTag();
    const encPayload = {
      v: 1,
      kid: KID,
      kdf: 'PBKDF2-SHA256',
      iterations,
      salt: salt.toString('base64'),
      iv: iv.toString('base64'),
      ciphertext: ciphertext.toString('base64'),
      tag: tag.toString('base64')
    };
    const encPath = path.join(privateDir, 'license-private-key.enc.json');
    fs.writeFileSync(encPath, JSON.stringify(encPayload, null, 2), 'utf8');
    console.log(`✅ المفتاح الخاص المشفّر: ${encPath}`);
    console.log('⚠️  احتفظ بكلمة المرور في مكان آمن — بدونها لا يمكنك إصدار مفاتيح جديدة.');
  } else {
    const jwkPath = path.join(privateDir, 'license-private-key.jwk.json');
    fs.writeFileSync(jwkPath, JSON.stringify(privJwk, null, 2), 'utf8');
    try { fs.chmodSync(jwkPath, 0o600); } catch (e) {}
    console.log(`✅ المفتاح الخاص (JWK): ${jwkPath}`);
    console.log('⚠️  هذا الملف سري: لا تشاركه ولا ترفعه على Git. مجلد private/ مستثنى من Git.');
  }

  console.log('');
  console.log('التالي: أصدر أول ترخيص بالأمر:');
  console.log(`  npm run license:issue -- EGYP-XXXX-XXXX-XXXX`);
}

main().catch((err) => {
  console.error('❌ خطأ أثناء توليد المفاتيح:', err);
  process.exit(1);
});
