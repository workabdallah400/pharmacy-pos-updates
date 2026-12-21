/**
 * Audit trail guarantees:
 *  - every write is stored with user, role, time, shift and details;
 *  - the table is append-only (no UPDATE / DELETE);
 *  - a SHA-256 chain detects edits made outside the app;
 *  - a backup restore never deletes or overwrites the log;
 *  - filters and pagination work.
 */
import assert from 'node:assert/strict';

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`✅ PASS: ${name}`);
  } catch (err) {
    failed++;
    console.error(`❌ FAIL: ${name}`);
    console.error(`   ${err && err.message}`);
  }
}

const { createFreshSqliteService } = await import('./test-helpers/load-sqlite-service.mjs');

await test('entries store who / role / when / shift / details', async () => {
  const svc = await createFreshSqliteService();
  svc.setCurrentUser({
    id: 2, username: 'cashier1', full_name: 'أحمد الكاشير', role: 'cashier', is_owner: 0, permissions: {}
  });

  await svc.recordAudit('SALE', 'invoice', 'INV-1', 'فاتورة بيع 120 ج.م', 'cashier1');

  const res = await svc.getAuditLogs(10);
  assert.ok(Array.isArray(res), 'getAuditLogs(number) must stay array-compatible');
  assert.equal(res.length, 1);
  const row = res[0];
  assert.equal(row.user_name, 'cashier1');
  assert.equal(row.role, 'cashier');
  assert.equal(row.action, 'SALE');
  assert.equal(row.entity, 'invoice');
  assert.equal(row.entity_id, 'INV-1');
  assert.match(row.details, /فاتورة بيع/);
  assert.ok(row.date_time, 'timestamp must be stored');
  assert.ok(row.hash && row.hash.length === 64, 'sha256 hash must be stored');
});

await test('the log is append-only: SQL UPDATE and DELETE are refused', async () => {
  const svc = await createFreshSqliteService();
  await svc.recordAudit('LOGIN', 'app_users', 'u1', 'دخول', 'u1');

  assert.throws(() => svc.db.run("UPDATE audit_logs SET user_name = 'hacker' WHERE id = 1;"), /append-only/);
  assert.throws(() => svc.db.run('DELETE FROM audit_logs;'), /append-only/);

  const rows = await svc.getAuditLogs(10);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].user_name, 'u1');
});

await test('hash chain verifies clean history and detects external edits', async () => {
  const svc = await createFreshSqliteService();
  await svc.recordAudit('LOGIN', 'app_users', 'u1', 'دخول', 'u1');
  await svc.recordAudit('SALE', 'invoice', 'INV-9', 'بيع', 'u1');
  await svc.recordAudit('REFUND', 'invoice', 'INV-9', 'مرتجع', 'u1');

  const clean = await svc.verifyAuditLogChain();
  assert.equal(clean.ok, true);
  assert.equal(clean.entries, 3);

  // Simulate an attacker editing the database file directly (triggers bypassed).
  svc.db.run('DROP TRIGGER trg_audit_logs_no_update;');
  svc.db.run("UPDATE audit_logs SET details = 'تم التلاعب' WHERE id = 2;");

  const tampered = await svc.verifyAuditLogChain();
  assert.equal(tampered.ok, false, 'modified rows must break the chain');
  assert.equal(tampered.firstBrokenId, 2);
});

await test('a backup restore cannot delete or overwrite the audit trail', async () => {
  const svc = await createFreshSqliteService();
  await svc.recordAudit('LOGIN', 'app_users', 'owner', 'دخول المالك', 'owner');
  const before = await svc.getAuditLogs(50);

  await svc.importAllData({
    audit_logs: {
      columns: ['id', 'user_name', 'action', 'entity', 'entity_id', 'details', 'date_time'],
      rows: [[999, 'مزيف', 'FAKE', 'x', '1', 'سجل مزيف', '2020-01-01T00:00:00Z']]
    },
    medicines: { columns: [], rows: [] }
  });

  const after = await svc.getAuditLogs(50);
  const originals = after.filter((r) => r.action !== 'BACKUP_RESTORE');
  assert.equal(originals.length, before.length, 'restore must not delete existing entries');
  assert.ok(!after.some((r) => r.id === 999), 'restore must not insert the backup copy of the log');
  assert.ok(after.some((r) => r.action === 'BACKUP_RESTORE'), 'the restore itself is audited');
});

await test('filters + pagination + facets', async () => {
  const svc = await createFreshSqliteService();
  for (let i = 0; i < 12; i++) {
    await svc.recordAudit('SALE', 'invoice', `INV-${i}`, `فاتورة ${i}`, i % 2 ? 'cashier1' : 'cashier2');
  }
  await svc.recordAudit('REFUND', 'invoice', 'INV-3', 'مرتجع', 'cashier1');

  const p1 = await svc.getAuditLogs({ limit: 5, offset: 0 });
  assert.equal(p1.rows.length, 5);
  assert.equal(p1.total, 13);

  const sales = await svc.getAuditLogs({ action: 'SALE', limit: 100 });
  assert.equal(sales.total, 12);

  const byUser = await svc.getAuditLogs({ user: 'cashier1', limit: 100 });
  assert.equal(byUser.total, 7);

  const search = await svc.getAuditLogs({ search: 'INV-3', limit: 100 });
  assert.ok(search.total >= 1);

  const facets = await svc.getAuditLogFacets();
  assert.equal(facets.totals.total, 13);
  assert.ok(facets.users.some((u) => u.name === 'cashier1'));
  assert.ok(facets.actions.some((a) => a.name === 'SALE'));
});

await test('real operations (shift, sale, medicine, customer, supplier, settings) are all audited', async () => {
  const svc = await createFreshSqliteService();
  svc.setCurrentUser({
    id: 1, username: 'admin', full_name: 'المدير', role: 'admin', is_owner: 1, permissions: {}
  });

  await svc.openShift({ id: 'SH-T1', shift_number: 1, cashier_name: 'المدير', opening_cash: 100 });
  const med = await svc.saveMedicine({
    trade_name: 'Test Med', trade_name_ar: 'صنف اختبار', barcode: '622000000001',
    price_box: 10, price_strip: 5, stock_boxes: 5, strips_per_box: 2
  });
  await svc.saveInvoice({
    payment_method: 'كاش',
    items: [{ medicine_id: med.id, quantity: 1, unit_price: 10, unitType: 'box', trade_name_ar: 'صنف اختبار' }]
  });
  await svc.saveCustomer({ name: 'عميل اختبار', phone: '01000000000' });
  await svc.saveSupplier({ name: 'مورد اختبار' });
  await svc.saveSettings({ pharmacyName: 'صيدلية اختبار' });
  await svc.closeShift('SH-T1', 110);

  const logs = await svc.getAuditLogs({ limit: 100 });
  const actions = new Set(logs.rows.map((r) => r.action));
  for (const expected of ['SHIFT_OPEN', 'MEDICINE_ADD', 'SALE', 'CUSTOMER_ADD', 'SUPPLIER_SAVE', 'SETTINGS_UPDATE', 'SHIFT_CLOSE']) {
    assert.ok(actions.has(expected), `missing audit action: ${expected}`);
  }

  const sale = logs.rows.find((r) => r.action === 'SALE');
  assert.equal(sale.user_name, 'admin');
  assert.equal(sale.role, 'admin');
  assert.equal(sale.shift_id, 'SH-T1');
  assert.match(sale.details, /فاتورة بيع/);

  const close = logs.rows.find((r) => r.action === 'SHIFT_CLOSE');
  assert.match(close.details, /مطابق تماماً/);

  const chain = await svc.verifyAuditLogChain();
  assert.equal(chain.ok, true, 'the chain must stay valid after real operations');
});

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
