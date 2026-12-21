/**
 * Durable machine identity for PharmacyPOS.
 *
 * The licence token is signed for one machine ID (`mid`), so the ID must be
 * identical for the lifetime of the installation — across app updates, Windows
 * updates, driver changes and localStorage wipes.
 *
 * The ID is therefore written once to `<userData>/machine-id.json`, a file that
 * installers never touch, and every later run reads it back instead of
 * recomputing a fresh fingerprint.
 *
 * Anti-copy: the record stores a hardware anchor (hash of the Windows
 * MachineGuid, see hardwareId.cjs). If the userData folder is copied to another
 * PC, the anchor no longer matches and a new ID is issued — the copied licence
 * stops working, exactly as before.
 */
const fs = require('fs');
const path = require('path');
const { getHardwareMachineId, getStableAnchor } = require('./hardwareId.cjs');

const FILE_NAME = 'machine-id.json';
const RECORD_VERSION = 1;
const MACHINE_ID_RE = /^EGYP-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

function isMachineId(value) {
  return MACHINE_ID_RE.test(String(value || '').trim().toUpperCase());
}

function normalizeMachineId(value) {
  return String(value || '').trim().toUpperCase();
}

function recordPath(userDataDir) {
  return path.join(userDataDir, FILE_NAME);
}

function readRecord(userDataDir) {
  try {
    const raw = fs.readFileSync(recordPath(userDataDir), 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && isMachineId(parsed.id)) return parsed;
  } catch (_) {}
  return null;
}

function writeRecord(userDataDir, record) {
  try {
    fs.mkdirSync(userDataDir, { recursive: true });
    const target = recordPath(userDataDir);
    const tmp = `${target}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(record, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, target);
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * Pure decision function (unit tested): which ID should this run use?
 *
 * Precedence
 *  1. the persisted record, unless it was copied from another machine;
 *  2. the legacy localStorage ID (kept so an already-activated pharmacy never
 *     needs a new code after upgrading to this version);
 *  3. the hardware fingerprint (first run on a new device).
 */
function decideMachineId({ stored = null, currentAnchor = '', hardwareId = '', legacyId = '', licenseMid = '' } = {}) {
  const storedId = stored && isMachineId(stored.id) ? normalizeMachineId(stored.id) : '';
  if (storedId) {
    const storedAnchor = String(stored.anchor || '');
    if (storedAnchor && currentAnchor && storedAnchor !== currentAnchor) {
      return { id: '', source: 'ANCHOR_MISMATCH', storedId };
    }
    return { id: storedId, source: 'STORED', storedId };
  }

  // The stored licence itself tells us which ID must be kept working. It is
  // only trusted when it matches this device (legacy ID or hardware ID), so a
  // copied licence cannot force its own `mid` onto another computer.
  const licenseId = isMachineId(licenseMid) ? normalizeMachineId(licenseMid) : '';
  if (licenseId && isMachineId(legacyId) && normalizeMachineId(legacyId) === licenseId) {
    return { id: licenseId, source: 'LEGACY', storedId: '' };
  }
  if (licenseId && isMachineId(hardwareId) && normalizeMachineId(hardwareId) === licenseId) {
    return { id: licenseId, source: 'HARDWARE', storedId: '' };
  }

  if (isMachineId(legacyId)) {
    return { id: normalizeMachineId(legacyId), source: 'LEGACY', storedId: '' };
  }
  if (isMachineId(hardwareId)) {
    return { id: normalizeMachineId(hardwareId), source: 'HARDWARE', storedId: '' };
  }
  return { id: '', source: 'NONE', storedId: '' };
}

const cache = new Map();

/**
 * Returns the fixed machine ID for this installation, creating it on first run.
 *
 * @param {string} userDataDir  Electron `app.getPath('userData')`
 * @param {{ legacyId?: string, refresh?: boolean }} options
 * @returns {{ id: string, source: string, anchor: string }}
 */
function resolveMachineId(userDataDir, { legacyId = '', licenseMid = '', refresh = false } = {}) {
  if (!userDataDir) return { id: '', source: 'NO_DIR', anchor: '' };
  if (!refresh && cache.has(userDataDir)) return cache.get(userDataDir);

  const stored = readRecord(userDataDir);
  let anchor = '';
  let hardwareId = '';
  try {
    anchor = getStableAnchor() || '';
  } catch (_) {}
  try {
    hardwareId = getHardwareMachineId() || '';
  } catch (_) {}

  const decision = decideMachineId({
    stored,
    currentAnchor: anchor,
    hardwareId,
    legacyId,
    licenseMid
  });

  let id = decision.id;
  let source = decision.source;

  // The saved ID belongs to another PC: fall back to this machine's fingerprint.
  if (!id && source === 'ANCHOR_MISMATCH') {
    id = isMachineId(hardwareId) ? normalizeMachineId(hardwareId) : '';
    source = 'ANCHOR_MISMATCH';
  }

  if (!id) {
    const result = { id: '', source: 'NONE', anchor };
    cache.set(userDataDir, result);
    return result;
  }

  const needsWrite =
    !stored ||
    normalizeMachineId(stored.id) !== id ||
    String(stored.anchor || '') !== anchor;

  if (needsWrite) {
    const now = new Date().toISOString();
    writeRecord(userDataDir, {
      v: RECORD_VERSION,
      id,
      anchor,
      source,
      previousId: decision.storedId && decision.storedId !== id ? decision.storedId : '',
      createdAt: (stored && stored.createdAt) || now,
      updatedAt: now
    });
  }

  const result = { id, source, anchor };
  cache.set(userDataDir, result);
  return result;
}

/** Reads the persisted ID without creating or changing anything. */
function peekMachineId(userDataDir) {
  const record = readRecord(userDataDir);
  return record ? normalizeMachineId(record.id) : '';
}

module.exports = {
  FILE_NAME,
  MACHINE_ID_RE,
  isMachineId,
  normalizeMachineId,
  decideMachineId,
  resolveMachineId,
  peekMachineId,
  readRecord,
  writeRecord
};
