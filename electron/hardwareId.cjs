/**
 * Hardware-bound Machine ID generator for PharmacyPOS (Electron main/preload).
 *
 * Combines real physical hardware identifiers:
 *  - Windows Registry MachineGuid (HKLM\SOFTWARE\Microsoft\Cryptography)
 *  - Motherboard / BIOS UUID (wmic csproduct get uuid)
 *  - Physical network adapter MAC addresses (ignoring VM/VPN/virtual adapters)
 *  - Fallback OS hostname + arch
 */
const crypto = require('crypto');
const os = require('os');
const { execFileSync } = require('child_process');

const VIRTUAL_ADAPTER_PATTERNS = [
  'vmware', 'virtualbox', 'vbox', 'hyper-v', 'vethernet',
  'loopback', 'bluetooth', 'tap', 'tun', 'wsl', 'docker',
  'vpn', 'tailscale', 'zerotier'
];

function extractPhysicalMacs(interfaces) {
  if (!interfaces || typeof interfaces !== 'object') return [];
  const macs = new Set();
  for (const [name, addrs] of Object.entries(interfaces)) {
    const lower = String(name || '').toLowerCase();
    if (VIRTUAL_ADAPTER_PATTERNS.some((p) => lower.includes(p))) continue;
    if (!Array.isArray(addrs)) continue;
    for (const addr of addrs) {
      if (!addr || addr.internal) continue;
      const clean = String(addr.mac || '').trim().toUpperCase().replace(/[^0-9A-F]/g, '');
      if (clean.length === 12 && clean !== '000000000000' && clean !== 'FFFFFFFFFFFF') {
        macs.add(clean);
      }
    }
  }
  return Array.from(macs).sort();
}

function readWindowsMachineGuid() {
  if (process.platform !== 'win32') return '';
  try {
    const out = execFileSync(
      'reg',
      ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'],
      { encoding: 'utf8', windowsHide: true, timeout: 2500 }
    );
    const m = /MachineGuid\s+REG_SZ\s+([a-zA-Z0-9-]+)/i.exec(out || '');
    return m && m[1] ? m[1].trim() : '';
  } catch (_) {
    return '';
  }
}

function readBoardUuid() {
  if (process.platform !== 'win32') return '';
  try {
    const out = execFileSync(
      'wmic',
      ['csproduct', 'get', 'uuid'],
      { encoding: 'utf8', windowsHide: true, timeout: 2500 }
    );
    const lines = String(out || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && l.toUpperCase() !== 'UUID');
    const uuid = lines[0] || '';
    if (!uuid || /^0+$/.test(uuid.replace(/-/g, '')) || /^F+$/i.test(uuid.replace(/-/g, ''))) {
      return '';
    }
    return uuid;
  } catch (_) {
    return '';
  }
}

/**
 * Computes the hardware Machine ID.
 *
 * Stability rules (a licence is bound to this ID, so it must not drift):
 *  - MachineGuid and the board UUID are the only stable signals; MAC
 *    addresses are used ONLY when both are missing, because a USB dock, a
 *    disabled Wi-Fi card or a driver reinstall changes the MAC list.
 *  - Once a device has an ID it is persisted (see machineIdentity.cjs), so
 *    even a Windows feature update can never force a new activation code.
 */
function computeHardwareMachineId({ machineGuid = '', boardUuid = '', interfaces = null, fallbackSeed = '' } = {}) {
  const guid = String(machineGuid || '').trim().toUpperCase();
  const uuid = String(boardUuid || '').trim().toUpperCase();
  const strong = [guid, uuid].filter(Boolean);

  // MACs are a last resort: they are the most volatile hardware signal.
  const seed = strong.length > 0
    ? strong.join('|')
    : (extractPhysicalMacs(interfaces).join(',') || fallbackSeed || `${os.hostname()}|${os.platform()}|${os.arch()}`);

  const digest = crypto
    .createHash('sha256')
    .update(`PHARMACYPOS-HW-V2:${seed}`, 'utf8')
    .digest('hex')
    .toUpperCase();

  return `EGYP-${digest.slice(0, 4)}-${digest.slice(4, 8)}-${digest.slice(8, 12)}`;
}

let cachedId = '';
let cachedSignals = null;

/** Registry / WMI reads cost up to 2.5s each — read them once per process. */
function readSignals() {
  if (!cachedSignals) {
    cachedSignals = {
      machineGuid: readWindowsMachineGuid(),
      boardUuid: readBoardUuid()
    };
  }
  return cachedSignals;
}

function getHardwareMachineId() {
  if (cachedId) return cachedId;
  const signals = readSignals();
  cachedId = computeHardwareMachineId({
    machineGuid: signals.machineGuid,
    boardUuid: signals.boardUuid,
    interfaces: os.networkInterfaces(),
    fallbackSeed: `${os.hostname()}|${os.platform()}|${os.arch()}`
  });
  return cachedId;
}

/**
 * Anchor of "this Windows installation on this physical machine".
 *
 * Used to detect that a persisted machine-id file was copied from another PC
 * (or that Windows was reinstalled), which is the only case where the saved ID
 * must be discarded. It deliberately ignores MAC addresses and only uses the
 * MachineGuid (falling back to the board UUID), so plugging in a dock or
 * removing `wmic` from a newer Windows build can never invalidate it.
 */
function computeStableAnchor({ machineGuid = '', boardUuid = '' } = {}) {
  const guid = String(machineGuid || '').trim().toUpperCase();
  const uuid = String(boardUuid || '').trim().toUpperCase();
  const base = guid ? `GUID:${guid}` : (uuid ? `BOARD:${uuid}` : '');
  if (!base) return '';
  return crypto
    .createHash('sha256')
    .update(`PHARMACYPOS-ANCHOR-V1:${base}`, 'utf8')
    .digest('hex')
    .toUpperCase()
    .slice(0, 32);
}

let cachedAnchor = null;
function getStableAnchor() {
  if (cachedAnchor !== null) return cachedAnchor;
  const signals = readSignals();
  cachedAnchor = computeStableAnchor({
    machineGuid: signals.machineGuid,
    boardUuid: signals.boardUuid
  });
  return cachedAnchor;
}

module.exports = {
  extractPhysicalMacs,
  computeHardwareMachineId,
  computeStableAnchor,
  getHardwareMachineId,
  getStableAnchor
};
