/**
 * Password recovery tokens (RST2).
 *
 * A customer who forgot every password opens «استعادة كلمة المرور», reads the
 * pharmacy code (machine ID) and their username on screen, and sends that
 * request to the owner. The owner generates a one-time reset token with the
 * Licence Studio (separate «استعادة كلمة المرور» tab, never the licence
 * generator) or with `scripts/password-reset-tool.mjs`.
 *
 * Format (identical to the licence token, different prefix):
 *   RST2.<base64url(payload)>.<base64url(Ed25519 signature)>
 *
 * payload = { v:1, kid, mid, usr, iat, exp, jti }  (fixed key order)
 *
 * The app verifies the signature offline with the shipped public key and then
 * burns `jti` so a token can never be replayed. No secret is stored in the app.
 */

import {
  base64UrlEncode,
  base64UrlDecodeToBytes,
  base64UrlDecodeToStr,
  verifyEd25519Signature
} from './licenseToken.js';

export const RESET_TOKEN_PREFIX = 'RST2';
export const RESET_TOKEN_VERSION = 1;
export const MAX_RESET_TOKEN_DAYS = 7;

const PAYLOAD_KEYS = ['v', 'kid', 'mid', 'usr', 'iat', 'exp', 'jti'];

/**
 * Builds the canonical reset payload and its base64url encoding.
 * Key order is fixed so the signature covers exactly the same bytes on both
 * sides (studio / CLI sign, app verifies).
 */
export function buildPasswordResetPayload({ kid, mid, username, iat, exp, jti }) {
  const payloadObj = {
    v: RESET_TOKEN_VERSION,
    kid: String(kid || '').trim(),
    mid: String(mid || '').trim().toUpperCase(),
    usr: String(username || '').trim(),
    iat: Math.floor(Number(iat) || Date.now() / 1000),
    exp: Math.floor(Number(exp) || 0),
    jti: String(jti || '').trim()
  };
  const canonicalStr = JSON.stringify(payloadObj, PAYLOAD_KEYS);
  return {
    payloadObj,
    canonicalStr,
    payloadBase64Url: base64UrlEncode(canonicalStr)
  };
}

export function normalizeResetMachineId(value) {
  return String(value || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

export function isPasswordResetToken(value) {
  return String(value || '').trim().startsWith(`${RESET_TOKEN_PREFIX}.`);
}

/** Decodes a token without verifying it. Throws on malformed input. */
export function decodePasswordResetToken(token) {
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 3 || parts[0] !== RESET_TOKEN_PREFIX) {
    throw new Error('صيغة كود استعادة كلمة المرور غير صالحة.');
  }
  let payload;
  try {
    payload = JSON.parse(base64UrlDecodeToStr(parts[1]));
  } catch (e) {
    throw new Error('تعذر قراءة بيانات كود استعادة كلمة المرور.');
  }
  const signatureBytes = base64UrlDecodeToBytes(parts[2]);
  const signedMessageBytes =
    typeof TextEncoder !== 'undefined'
      ? new TextEncoder().encode(`${RESET_TOKEN_PREFIX}.${parts[1]}`)
      : new Uint8Array(Buffer.from(`${RESET_TOKEN_PREFIX}.${parts[1]}`, 'utf8'));
  return {
    prefix: parts[0],
    payloadBase64Url: parts[1],
    signatureBase64Url: parts[2],
    payload,
    signatureBytes,
    signedMessageBytes
  };
}

/**
 * Full verification of a reset token for this machine and user.
 *
 * @param {string} token
 * @param {{ machineId?: string, username?: string, publicKeys?: Record<string, object>, now?: number }} options
 */
export async function verifyPasswordResetToken(token, {
  machineId = '',
  username = '',
  publicKeys = {},
  now = Date.now()
} = {}) {
  const decoded = decodePasswordResetToken(token);
  const { payload, signatureBytes, signedMessageBytes } = decoded;

  if (payload.v !== RESET_TOKEN_VERSION) {
    throw new Error('إصدار كود استعادة كلمة المرور غير مدعوم.');
  }

  const pubJwk = publicKeys[payload.kid];
  if (!pubJwk) {
    throw new Error(`مفتاح التحقق (${payload.kid || '؟'}) غير مسجل في النظام.`);
  }

  const signatureOk = await verifyEd25519Signature(pubJwk, signatureBytes, signedMessageBytes);
  if (!signatureOk) {
    throw new Error('كود استعادة كلمة المرور غير صحيح أو تم التعديل عليه.');
  }

  const expectedMid = normalizeResetMachineId(machineId);
  const tokenMid = normalizeResetMachineId(payload.mid);
  if (!tokenMid || tokenMid !== expectedMid) {
    throw new Error('كود استعادة كلمة المرور صادر لجهاز آخر ولا يصلح لهذه الصيدلية.');
  }

  const tokenUser = String(payload.usr || '').trim();
  if (!tokenUser) {
    throw new Error('كود استعادة كلمة المرور لا يحدد المستخدم المطلوب.');
  }
  if (String(username || '').trim() && tokenUser.toLowerCase() !== String(username).trim().toLowerCase()) {
    throw new Error(`كود استعادة كلمة المرور صادر للمستخدم [${tokenUser}] وليس [${username}].`);
  }

  const nowSec = Math.floor(now / 1000);
  if (!payload.iat || payload.iat <= 0 || payload.iat > nowSec + 24 * 60 * 60) {
    throw new Error('تاريخ إصدار كود استعادة كلمة المرور غير صالح. تأكد من ضبط ساعة الجهاز.');
  }
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('انتهت صلاحية كود استعادة كلمة المرور. اطلب كوداً جديداً.');
  }
  if (payload.exp - payload.iat > MAX_RESET_TOKEN_DAYS * 86400 + 3600) {
    throw new Error('مدة صلاحية كود استعادة كلمة المرور أطول من المسموح.');
  }

  if (!payload.jti || String(payload.jti).length < 8) {
    throw new Error('كود استعادة كلمة المرور غير صالح (رقم العملية مفقود).');
  }

  return {
    valid: true,
    payload,
    username: tokenUser,
    machineId: payload.mid,
    expiresAt: new Date(payload.exp * 1000).toISOString(),
    jti: payload.jti
  };
}
