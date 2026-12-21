/**
 * Opening stock (رصيد افتتاحي) must behave like a real purchase batch:
 *  - it appears on the expiry screen (getExpiryBatches),
 *  - FEFO sells it before any newer purchase batch,
 *  - it can be returned/disposed from the expiry screen,
 *  - the migration creates batches for legacy stock without duplicating them.
 */
import assert from 'node:assert/strict';
import { createFreshSqliteService } from './test-helpers/load-sqlite-service.mjs';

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

async function setupShift(svc, id = 'SH-OPEN-1') {
  svc.db.run(
    `INSERT INTO shifts (id, shift_number, cashier_name, opened_at, opening_cash, expected_cash, status)
     VALUES (?, 1, 'Test Cashier', ?, 500, 500, 'OPEN')`,
    [id, new Date().toISOString()]
  );
  return id;
}

await test('saving a medicine with opening stock + expiry creates a real batch', async () => {
  const svc = await createFreshSqliteService();
  await svc.saveMedicine({
    id: 501,
    trade_name: 'OpenMed',
    trade_name_ar: 'صنف افتتاحي',
    barcode: '6220000000501',
    price_box: 100,
    price_strip: 50,
    strips_per_box: 2,
    units_per_strip: 10,
    stock_boxes: 5,
    stock_strips: 0,
    stock_units: 0,
    expiry: '2027-03-31'
  });

  const batches = await svc.getExpiryBatches();
  const batch = batches.find((b) => Number(b.medicine_id) === 501);
  assert.ok(batch, 'opening stock must show up in getExpiryBatches');
  assert.equal(batch.quantity_boxes, 5);
  assert.equal(batch.expiry_date, '2027-03-31');
  assert.equal(batch.cost_box, 75, 'opening batch cost defaults to 75% of retail');
  assert.match(batch.supplier_name, /رصيد افتتاحي/);
  assert.equal(batch.is_manual, false, 'must be a real batch, not the virtual manual row');
});

await test('FEFO sells the older opening batch before a newer purchase batch', async () => {
  const svc = await createFreshSqliteService();
  await setupShift(svc);

  await svc.saveMedicine({
    id: 502,
    trade_name: 'OpenMed2',
    trade_name_ar: 'صنف افتتاحي 2',
    barcode: '6220000000502',
    price_box: 100,
    price_strip: 50,
    strips_per_box: 2,
    units_per_strip: 10,
    stock_boxes: 2,
    stock_strips: 0,
    stock_units: 0,
    expiry: '2027-01-31'
  });

  // A newer purchase batch (2027) on top of the opening stock.
  svc.db.run(
    `INSERT INTO purchase_items (purchase_id, medicine_id, trade_name, trade_name_ar, quantity, bonus, price_box, net_box_price, total_net, unit_net_cost, batch_no, expiry)
     VALUES ('PUR-NEW', 502, 'OpenMed2', 'صنف افتتاحي 2', 3, 0, 100, 70, 210, 70, 'NEW-BATCH', '2028-06-30')`
  );
  svc.db.run('UPDATE medicines SET stock_boxes = 5 WHERE id = 502');

  // Sell 1 box -> must come from the opening batch (Jan 2026), cost 75 (75% of 100)
  await svc.saveInvoice({
    id: 'INV-OPEN-1',
    payment_method: 'كاش',
    total_retail: 100,
    subtotal: 100,
    discount: 0,
    items: [
      {
        medicine_id: 502,
        trade_name: 'OpenMed2',
        trade_name_ar: 'صنف افتتاحي 2',
        unitType: 'box',
        is_strip: 0,
        quantity: 1,
        unit_price: 100,
        total_price: 100
      }
    ]
  });

  const rows = svc._formatRows(
    svc.db.exec("SELECT purchase_id, quantity, bonus, remainder_units FROM purchase_items WHERE medicine_id = 502 ORDER BY id ASC")
  );
  const opening = rows.find((r) => String(r.purchase_id).startsWith('OPENING-'));
  const purchase = rows.find((r) => r.purchase_id === 'PUR-NEW');
  assert.equal(Number(opening.quantity), 1, 'opening batch must be deducted first (2 -> 1)');
  assert.equal(Number(purchase.quantity), 3, 'newer purchase batch must be untouched');

  const inv = svc._formatRows(svc.db.exec("SELECT total_cost FROM invoices WHERE id = 'INV-OPEN-1'"))[0];
  assert.equal(Number(inv.total_cost), 75, 'COGS must use the opening batch cost');

  const med = svc._formatRows(svc.db.exec('SELECT stock_boxes FROM medicines WHERE id = 502'))[0];
  assert.equal(Number(med.stock_boxes), 4, 'shelf stock and batches stay in sync');
});

await test('migration creates opening batches for legacy stock once (no duplicates)', async () => {
  const svc = await createFreshSqliteService();

  // Simulate a pre-1.5.67 database: stock exists only on medicines.
  svc.db.run("DELETE FROM app_meta WHERE key = 'opening_stock_batches_v1'");
  svc.db.run(
    `INSERT INTO medicines (id, trade_name, trade_name_ar, price_box, price_strip, strips_per_box, units_per_strip, stock_boxes, stock_strips, stock_units, expiry)
     VALUES (601, 'Legacy', 'صنف قديم', 80, 40, 2, 10, 4, 1, 5, '2027-05-31')`
  );

  svc._migrateOpeningStockToBatches();
  const first = svc._formatRows(svc.db.exec('SELECT * FROM purchase_items WHERE medicine_id = 601'));
  assert.equal(first.length, 1, 'one opening batch must be created');
  assert.equal(Number(first[0].quantity), 4, '4 boxes');
  assert.equal(Number(first[0].remainder_units), 15, '1 strip (10) + 5 units');
  assert.equal(first[0].expiry, '2027-05-31');

  // Re-running must not duplicate anything.
  svc.db.run("DELETE FROM app_meta WHERE key = 'opening_stock_batches_v1'");
  svc._migrateOpeningStockToBatches();
  const second = svc._formatRows(svc.db.exec('SELECT * FROM purchase_items WHERE medicine_id = 601'));
  assert.equal(second.length, 1, 'migration must be idempotent');

  // Stock already covered by a purchase batch is not double-counted.
  svc.db.run(
    `INSERT INTO medicines (id, trade_name, trade_name_ar, price_box, price_strip, strips_per_box, units_per_strip, stock_boxes, expiry)
     VALUES (602, 'Covered', 'مغطى', 50, 25, 2, 10, 3, '2027-01-31')`
  );
  svc.db.run(
    `INSERT INTO purchase_items (purchase_id, medicine_id, trade_name, trade_name_ar, quantity, bonus, price_box, net_box_price, total_net, unit_net_cost, batch_no, expiry)
     VALUES ('PUR-COV', 602, 'Covered', 'مغطى', 3, 0, 50, 35, 105, 35, 'B', '2027-01-31')`
  );
  svc.db.run("DELETE FROM app_meta WHERE key = 'opening_stock_batches_v1'");
  svc._migrateOpeningStockToBatches();
  const covered = svc._formatRows(svc.db.exec('SELECT * FROM purchase_items WHERE medicine_id = 602'));
  assert.equal(covered.length, 1, 'no opening batch when purchase batches already cover the shelf');
});

await test('an opening batch can be disposed/returned from the expiry screen', async () => {
  const svc = await createFreshSqliteService();
  await svc.saveMedicine({
    id: 503,
    trade_name: 'OpenMed3',
    trade_name_ar: 'صنف افتتاحي 3',
    barcode: '6220000000503',
    price_box: 40,
    price_strip: 20,
    strips_per_box: 2,
    units_per_strip: 10,
    stock_boxes: 3,
    stock_strips: 0,
    stock_units: 0,
    expiry: '2025-12-31'
  });

  const batch = (await svc.getExpiryBatches()).find((b) => Number(b.medicine_id) === 503);
  const res = await svc.closeExpiredPurchaseBatch(batch.id, { reduceSupplierDebt: true });
  assert.equal(res.boxes, 3);
  assert.equal(res.supplierCredited, 0, 'opening stock has no supplier debt to credit');
  assert.equal(res.amount, 90);

  const med = svc._formatRows(svc.db.exec('SELECT stock_boxes FROM medicines WHERE id = 503'))[0];
  assert.equal(Number(med.stock_boxes), 0, 'stock leaves the shelf');

  const left = await svc.getExpiryBatches();
  assert.equal(left.some((b) => Number(b.medicine_id) === 503), false, 'empty batch disappears from expiry screen');
});

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
