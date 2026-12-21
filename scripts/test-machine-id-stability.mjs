/**
 * The pharmacy machine code must never change when the app is updated.
 *
 * These tests lock the rules that make that true:
 *  - first run adopts the legacy localStorage ID (already-activated pharmacy),
 *  - every later run reads the persisted file instead of recomputing,
 *  - a file copied to another PC (different hardware anchor) is rejected,
 *  - the licence is always verified against that same fixed ID.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const identity = require('../electron/machineIdentity.cjs');
const hardware = require('../electron/hardwareId.cjs');

let passed = 0;
let failed = 0;

async function runTest(name, fn) {
  try {
    await fn();
    console.log(`✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`❌ FAIL: ${name}`);
    console.error('   ', err && err.stack ? err.stack : err);
    failed++;
  }
}

function tempDir(label) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `pos-mid-${label}-`));
  return dir;
}

const MID_A = 'EGYP-1A2B-3C4D-5E6F';
const MID_B = 'EGYP-9999-8888-7777';

async function main() {
  await runTest('a persisted ID wins over a different legacy or hardware ID', () => {
    const decision = identity.decideMachineId({
      stored: { id: MID_A, anchor: 'ANCHOR' },
      currentAnchor: 'ANCHOR',
      hardwareId: MID_B,
      legacyId: MID_B
    });
    assert.equal(decision.id, MID_A);
    assert.equal(decision.source, 'STORED');
  });

  await runTest('first run adopts the legacy localStorage ID so no new code is needed', () => {
    const decision = identity.decideMachineId({
      stored: null,
      currentAnchor: 'ANCHOR',
      hardwareId: MID_B,
      legacyId: MID_A
    });
    assert.equal(decision.id, MID_A);
    assert.equal(decision.source, 'LEGACY');
  });

  await runTest('a fresh install falls back to the hardware fingerprint', () => {
    const decision = identity.decideMachineId({
      stored: null,
      currentAnchor: 'ANCHOR',
      hardwareId: MID_B,
      legacyId: ''
    });
    assert.equal(decision.id, MID_B);
    assert.equal(decision.source, 'HARDWARE');
  });

  await runTest('a copied machine-id file on another PC is rejected (anti-copy)', () => {
    const decision = identity.decideMachineId({
      stored: { id: MID_A, anchor: 'OLD-PC' },
      currentAnchor: 'NEW-PC',
      hardwareId: MID_B
    });
    assert.equal(decision.id, '');
    assert.equal(decision.source, 'ANCHOR_MISMATCH');
  });

  await runTest('an unreadable anchor (Windows build without wmic) never invalidates the ID', () => {
    const decision = identity.decideMachineId({
      stored: { id: MID_A, anchor: 'OLD-PC' },
      currentAnchor: '',
      hardwareId: MID_B
    });
    assert.equal(decision.id, MID_A);
    assert.equal(decision.source, 'STORED');
  });

  await runTest('the ID is written once and returned unchanged on every later run', () => {
    const dir = tempDir('persist');
    try {
      const first = identity.resolveMachineId(dir, { legacyId: MID_A });
      assert.equal(first.id, MID_A, 'first run must adopt the legacy ID');
      assert.equal(fs.existsSync(path.join(dir, identity.FILE_NAME)), true, 'record file must exist');

      // Simulate an app update: no legacy value, no localStorage, new process cache.
      const second = identity.resolveMachineId(dir, { legacyId: '', refresh: true });
      assert.equal(second.id, MID_A, 'update must return the same ID, not a new one');
      assert.equal(second.source, 'STORED');

      // Simulate a completely new release that would compute a different hardware ID.
      const third = identity.resolveMachineId(dir, { legacyId: MID_B, refresh: true });
      assert.equal(third.id, MID_A, 'a stored ID must never be replaced by a new code');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  await runTest('the stored licence wins the tie when legacy and hardware IDs disagree', () => {
    const viaHardware = identity.decideMachineId({
      stored: null,
      currentAnchor: 'ANCHOR',
      hardwareId: MID_B,
      legacyId: MID_A,
      licenseMid: MID_B
    });
    assert.equal(viaHardware.id, MID_B, 'the ID the licence was signed for must win');

    const viaLegacy = identity.decideMachineId({
      stored: null,
      currentAnchor: 'ANCHOR',
      hardwareId: MID_B,
      legacyId: MID_A,
      licenseMid: MID_A
    });
    assert.equal(viaLegacy.id, MID_A);

    const foreignLicense = identity.decideMachineId({
      stored: null,
      currentAnchor: 'ANCHOR',
      hardwareId: MID_B,
      legacyId: MID_A,
      licenseMid: 'EGYP-FAKE-FAKE-FAKE'
    });
    assert.equal(foreignLicense.id, MID_A, 'a licence copied from another PC cannot force its ID');
  });

  await runTest('the persisted record stores a hardware anchor for anti-copy checks', () => {
    const dir = tempDir('anchor');
    try {
      identity.resolveMachineId(dir, { legacyId: MID_A });
      const record = JSON.parse(fs.readFileSync(path.join(dir, identity.FILE_NAME), 'utf8'));
      assert.equal(record.id, MID_A);
      assert.equal(record.v, 1);
      assert.equal(typeof record.anchor, 'string');
      assert.ok(record.createdAt && record.updatedAt);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  await runTest('hardware ID ignores volatile MAC addresses when MachineGuid exists', () => {
    const base = {
      machineGuid: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
      boardUuid: '11223344-5566-7788-99AA-BBCCDDEEFF00'
    };
    const withDock = hardware.computeHardwareMachineId({
      ...base,
      interfaces: {
        Ethernet: [{ mac: 'aa:bb:cc:dd:ee:01', internal: false }],
        'USB-C Dock': [{ mac: 'aa:bb:cc:dd:ee:99', internal: false }]
      }
    });
    const withoutDock = hardware.computeHardwareMachineId({
      ...base,
      interfaces: { Ethernet: [{ mac: 'aa:bb:cc:dd:ee:01', internal: false }] }
    });
    assert.equal(withDock, withoutDock, 'plugging a dock must not change the pharmacy code');
    assert.match(withDock, /^EGYP-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
  });

  await runTest('the anchor ignores MACs and only follows MachineGuid / board UUID', () => {
    const a1 = hardware.computeStableAnchor({
      machineGuid: 'guid-1',
      boardUuid: 'board-1'
    });
    const a2 = hardware.computeStableAnchor({
      machineGuid: 'guid-1',
      boardUuid: 'board-1'
    });
    const a3 = hardware.computeStableAnchor({ machineGuid: 'guid-2', boardUuid: 'board-1' });
    assert.equal(a1, a2);
    assert.notEqual(a1, a3);
    assert.equal(a1.length, 32);
  });

  await runTest('licenseManager reads the fixed ID from the bridge, then legacy, then hardware', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'src', 'utils', 'licenseManager.js'), 'utf8');
    const durable = src.indexOf('getMachineIdFromBridge(licensedLocalId, licenseMid)');
    const legacy = src.indexOf('if (isMachineIdValue(localId)) return localId;');
    const hw = src.indexOf('const hwId = getHardwareMachineId();');
    assert.ok(durable > 0, 'must read the durable ID');
    assert.ok(legacy > durable, 'legacy localStorage ID comes second');
    assert.ok(hw > legacy, 'hardware fingerprint is only a fallback');
    assert.match(src, /localStorage\.setItem\(MACHINE_ID_STORAGE_KEY, durableId\)/, 'localStorage must mirror the fixed ID');
    assert.equal(src.includes("if (existing && existing.startsWith('EGYP-') && existing !== hwId"), false, 'old hardware-first logic must be gone');
  });

  await runTest('Electron main + preload expose the durable ID channel', () => {
    const mainSrc = fs.readFileSync(path.join(process.cwd(), 'electron', 'main.cjs'), 'utf8');
    assert.match(mainSrc, /security:get-machine-id/);
    assert.match(mainSrc, /resolveMachineId\(app\.getPath\('userData'\)/);

    const preloadSrc = fs.readFileSync(path.join(process.cwd(), 'electron', 'preload.cjs'), 'utf8');
    assert.match(preloadSrc, /getMachineId\(legacyId, licenseMid\)/);
    assert.match(preloadSrc, /security:get-machine-id/);

    const bridgeSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'utils', 'electronBridge.js'), 'utf8');
    assert.match(bridgeSrc, /export function getMachineIdFromBridge/);
  });

  await runTest('the licence is verified against the fixed ID (machine binding intact)', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'src', 'utils', 'licenseManager.js'), 'utf8');
    assert.match(src, /verifyLicenseToken\(activeKey,\s*\{[\s\S]{0,200}machineId/);
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main();
