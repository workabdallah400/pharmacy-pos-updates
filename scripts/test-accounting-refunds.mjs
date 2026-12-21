/**
 * Accounting guarantees around refunds and supplier money:
 *  - a refund puts the goods back on the shelf, so its cost must leave COGS
 *    (otherwise a return loses the revenue twice: revenue out + cost kept);
 *  - the sales ledger shows profit net of refunds;
 *  - paying a supplier writes the ledger, lowers the debt and takes the cash
 *    out of the open drawer, and refuses an over-payment;
 *  - a supplier statement always reconciles: opening + debit - credit = balance.
 */
import assert from 'node:assert/strict';

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed++;
    console.error(`FAIL: ${name}`);
    console.error(`   ${err && err.message}`);
  }
}

const { createFreshSqliteService } = await import('./test-helpers/load-sqlite-service.mjs');

function seedInvoice(svc, { id, retail, cost, profit, method = 'كاش', customer = 'عميل نقدي' }) {
  svc.db.run(
    `INSERT INTO invoices (id, shift_id, cashier_name, date_time, customer_name, payment_method,
      total_retail, total_cost, total_profit, discount, items_count, status)
     VALUES (?, '', 'كاشير الاختبار', ?, ?, ?, ?, ?, ?, 0, 1, 'COMPLETED')`,
    [id, new Date().toISOString(), customer, method, retail, cost, profit]
  );
}

function seedRefund(svc, { invoiceId, amount, dateTime = new Date().toISOString() }) {
  svc.db.run(
    `INSERT INTO sale_refunds (id, invoice_id, shift_id, original_shift_id, cashier_name, date_time, refund_amount, reason, items_json)
     VALUES (?, ?, '', '', 'كاشير الاختبار', ?, ?, 'اختبار', '[]')`,
    [`REF-${Math.random().toString(36).slice(2)}`, invoiceId, dateTime, amount]
  );
}

await test('full refund removes both the revenue and the cost of goods', async () => {
  const svc = await createFreshSqliteService();
  seedInvoice(svc, { id: 'INV-FULL', retail: 100, cost: 60, profit: 40 });
  seedRefund(svc, { invoiceId: 'INV-FULL', amount: 100 });

  const st = await svc.getIncomeStatement({});
  assert.equal(st.gross_sales, 100);
  assert.equal(st.refunds_total, 100);
  assert.equal(st.net_sales, 0);
  assert.equal(st.cost_of_goods_gross, 60);
  assert.equal(st.returned_cost, 60);
  assert.equal(st.cost_of_goods, 0);
  assert.equal(st.gross_profit, 0);
});

await test('partial refund reverses the cost proportionally', async () => {
  const svc = await createFreshSqliteService();
  seedInvoice(svc, { id: 'INV-PART', retail: 100, cost: 60, profit: 40 });
  seedRefund(svc, { invoiceId: 'INV-PART', amount: 25 });

  const st = await svc.getIncomeStatement({});
  assert.equal(st.net_sales, 75);
  assert.equal(st.returned_cost, 15);
  assert.equal(st.cost_of_goods, 45);
  assert.equal(st.gross_profit, 30); // 75 - 45
});

await test('sales ledger profit is net of refunds', async () => {
  const svc = await createFreshSqliteService();
  seedInvoice(svc, { id: 'INV-LEDGER', retail: 100, cost: 60, profit: 40 });
  seedRefund(svc, { invoiceId: 'INV-LEDGER', amount: 25 });

  const rows = await svc.getSalesJournal({ limit: 10 });
  const row = rows.find((r) => r.id === 'INV-LEDGER');
  assert.ok(row, 'invoice must be in the journal');
  assert.equal(row.refunded_total, 25);
  assert.equal(row.refunded_cost, 15);
  assert.equal(row.net_profit, 30);
  assert.equal(row.total_profit, 40, 'the stored invoice profit must stay untouched');
});

await test('paying a supplier updates ledger, debt and the open drawer', async () => {
  const svc = await createFreshSqliteService();
  svc.db.run("INSERT INTO suppliers (name, balance) VALUES ('مورد الاختبار', 112.5)");
  const sup = svc._findSupplierRow(null, 'مورد الاختبار');
  svc.db.run(
    `INSERT INTO shifts (id, shift_number, cashier_name, opened_at, status, opening_cash, cash_sales, debt_collections, petty_expenses, expected_cash)
     VALUES ('SH-T', 1, 'كاشير الاختبار', ?, 'OPEN', 500, 0, 0, 0, 500)`,
    [new Date().toISOString()]
  );

  const res = await svc.paySupplier({ supplierId: sup.id, supplierName: sup.name, amount: 50, method: 'كاش' });
  assert.equal(res.balance, 62.5);

  const after = svc._findSupplierRow(sup.id, '');
  assert.equal(after.balance, 62.5);

  const ledger = svc._formatRows(svc.db.exec("SELECT * FROM supplier_ledger WHERE supplier_id = ?", [sup.id]));
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0].credit, 50);
  assert.equal(ledger[0].balance, 62.5);

  const shift = svc._formatRows(svc.db.exec("SELECT * FROM shifts WHERE id = 'SH-T'"))[0];
  assert.equal(shift.petty_expenses, 50);
  assert.equal(shift.expected_cash, 450);
});

await test('an over-payment is refused and leaves everything unchanged', async () => {
  const svc = await createFreshSqliteService();
  svc.db.run("INSERT INTO suppliers (name, balance) VALUES ('مورد الاختبار', 100)");
  const sup = svc._findSupplierRow(null, 'مورد الاختبار');

  await assert.rejects(
    () => svc.paySupplier({ supplierId: sup.id, supplierName: sup.name, amount: 150, method: 'كاش' }),
    /أكبر من مديونية المورد/
  );
  assert.equal(svc._findSupplierRow(sup.id, '').balance, 100);
  const ledger = svc._formatRows(svc.db.exec('SELECT * FROM supplier_ledger'));
  assert.equal(ledger.length, 0);
});

await test('supplier statement reconciles with the stored balance', async () => {
  const svc = await createFreshSqliteService();
  svc.db.run("INSERT INTO suppliers (name, balance) VALUES ('مورد كشف', 62.5)");
  const sup = svc._findSupplierRow(null, 'مورد كشف');
  svc.db.run(
    `INSERT INTO purchases (id, supplier_id, supplier_name, date_time, payment_method, total_retail, total_discount, net_total, items_count, status)
     VALUES ('P-T', ?, 'مورد كشف', ?, 'آجل', 180, 67.5, 112.5, 1, 'RECEIVED')`,
    [sup.id, new Date(Date.now() - 3600e3).toISOString()]
  );
  svc.db.run(
    `INSERT INTO supplier_ledger (supplier_id, supplier_name, date_time, type, ref_no, description, debit, credit, balance, method)
     VALUES (?, 'مورد كشف', ?, 'PAYMENT', 'PAY-T', 'سداد', 0, 50, 62.5, 'كاش')`,
    [sup.id, new Date().toISOString()]
  );

  const st = await svc.getSupplierStatement({ supplierId: sup.id });
  assert.equal(st.closing, 62.5);
  assert.equal(st.totalDebit, 112.5);
  assert.equal(st.totalCredit, 50);
  const last = st.rows[st.rows.length - 1];
  assert.equal(last.balance, 62.5, 'the running balance must end on the real debt');
  const o = Math.round((st.opening + st.totalDebit - st.totalCredit) * 100) / 100;
  assert.equal(o, 62.5);
});

await test('getShiftCashRefunds counts only the cash part paid from this shift', async () => {
  const svc = await createFreshSqliteService();
  seedInvoice(svc, { id: 'INV-C', retail: 100, cost: 60, profit: 40, method: 'كاش' });
  seedInvoice(svc, { id: 'INV-V', retail: 80, cost: 50, profit: 30, method: 'فيزا' });
  seedInvoice(svc, { id: 'INV-M', retail: 100, cost: 60, profit: 40, method: 'مختلط' });
  svc.db.run("UPDATE invoices SET paid_cash = 30, paid_credit = 70, paid_card = 0 WHERE id = 'INV-M'");

  const now = new Date().toISOString();
  svc.db.run(
    `INSERT INTO sale_refunds (id, invoice_id, shift_id, date_time, refund_amount) VALUES
      ('R1','INV-C','SH-1',?,30),
      ('R2','INV-V','SH-1',?,20),
      ('R3','INV-M','SH-1',?,100),
      ('R4','INV-C','SH-2',?,10)`,
    [now, now, now, now]
  );

  assert.equal(await svc.getShiftCashRefunds('SH-1'), 60); // 30 + 0 + 30% of 100
  assert.equal(await svc.getShiftCashRefunds('SH-2'), 10);
  assert.equal(await svc.getShiftCashRefunds(''), 0);
});

await test('returning an expired batch to the supplier credits the debt exactly once', async () => {
  const svc = await createFreshSqliteService();
  svc.setCurrentUser({ id: 1, username: 'admin', full_name: 'Admin', role: 'admin', permissions: {} });

  // 5 boxes received on credit at 22.50 net = 112.50 owed to the supplier.
  svc.db.run("INSERT INTO suppliers (id, name, balance) VALUES (7, 'مورد تجربة', 112.5)");
  svc.db.run(
    `INSERT INTO purchases (id, supplier_id, supplier_name, supplier_invoice_no, date_time, payment_method, total_retail, net_total, items_count, status)
     VALUES ('PUR-T1', 7, 'مورد تجربة', 'T-1', ?, 'آجل', 150, 112.5, 1, 'RECEIVED')`,
    [new Date().toISOString()]
  );
  const medId = 900 + Math.floor(Math.random() * 90);
  svc.db.run(
    `INSERT INTO medicines (id, trade_name, trade_name_ar, price_box, price_strip, stock_boxes)
     VALUES (?, 'Test', 'صنف تجربة', 30, 15, 0)`,
    [medId]
  );
  svc.db.run(
    `INSERT INTO purchase_items (purchase_id, medicine_id, trade_name, trade_name_ar, quantity, bonus, price_box, discount_pct, net_box_price, total_net, batch_no, expiry, unit_net_cost)
     VALUES ('PUR-T1', ?, 'Test', 'صنف مرتجع', 3, 0, 30, 25, 22.5, 67.5, 'B1', '01/2025', 22.5)`,
    [medId]
  );
  const itemId = Number(svc.db.exec("SELECT id FROM purchase_items WHERE purchase_id = 'PUR-T1'")[0].values[0][0]);
  svc.db.run('UPDATE medicines SET stock_boxes = 3, stock_strips = 0, stock_units = 0 WHERE id = ?', [medId]);

  const res = await svc.closeExpiredPurchaseBatch(itemId, { reduceSupplierDebt: true });
  assert.equal(res.boxes, 3);
  assert.equal(res.amount, 67.5);
  assert.equal(res.supplierCredited, 67.5);

  const bal = Number(svc.db.exec('SELECT balance FROM suppliers WHERE id = 7')[0].values[0][0]);
  assert.equal(bal, 45, 'debt must drop by the returned value only (112.50 - 67.50)');

  const stock = Number(svc.db.exec('SELECT stock_boxes FROM medicines WHERE id = ?', [medId])[0].values[0][0]);
  assert.equal(stock, 0, 'only the batch boxes leave the shelf');

  const line = svc.db.exec('SELECT quantity, bonus FROM purchase_items WHERE id = ?', [itemId])[0].values[0];
  assert.deepEqual([Number(line[0]), Number(line[1])], [0, 0], 'the purchase line is emptied, not deleted');

  const purchases = Number(svc.db.exec("SELECT COUNT(*) FROM purchases WHERE id = 'PUR-T1'")[0].values[0][0]);
  assert.equal(purchases, 1, 'purchase history must survive an expiry return');
});

await test('destroying an expired batch keeps the supplier debt (it is a loss, not a credit)', async () => {
  const svc = await createFreshSqliteService();
  svc.setCurrentUser({ id: 1, username: 'admin', full_name: 'Admin', role: 'admin', permissions: {} });

  svc.db.run("INSERT INTO suppliers (id, name, balance) VALUES (8, 'مورد إتلاف', 100)");
  svc.db.run(
    `INSERT INTO purchases (id, supplier_id, supplier_name, supplier_invoice_no, date_time, payment_method, total_retail, net_total, items_count, status)
     VALUES ('PUR-T2', 8, 'مورد إتلاف', 'T-2', ?, 'آجل', 100, 80, 1, 'RECEIVED')`,
    [new Date().toISOString()]
  );
  const medId = 900 + Math.floor(Math.random() * 90);
  svc.db.run(
    `INSERT INTO medicines (id, trade_name, trade_name_ar, price_box, price_strip, stock_boxes)
     VALUES (?, 'Test', 'صنف تجربة', 30, 15, 0)`,
    [medId]
  );
  svc.db.run(
    `INSERT INTO purchase_items (purchase_id, medicine_id, trade_name, trade_name_ar, quantity, bonus, price_box, discount_pct, net_box_price, total_net, batch_no, expiry, unit_net_cost)
     VALUES ('PUR-T2', ?, 'Test', 'صنف إتلاف', 2, 0, 50, 0, 40, 80, 'B2', '01/2025', 40)`,
    [medId]
  );
  const itemId = Number(svc.db.exec("SELECT id FROM purchase_items WHERE purchase_id = 'PUR-T2'")[0].values[0][0]);
  svc.db.run('UPDATE medicines SET stock_boxes = 2 WHERE id = ?', [medId]);

  const res = await svc.closeExpiredPurchaseBatch(itemId, { reduceSupplierDebt: false });
  assert.equal(res.amount, 80);
  assert.equal(res.supplierCredited, 0);

  const bal = Number(svc.db.exec('SELECT balance FROM suppliers WHERE id = 8')[0].values[0][0]);
  assert.equal(bal, 100, 'destroying goods never forgives what we owe the supplier');
  const stock = Number(svc.db.exec('SELECT stock_boxes FROM medicines WHERE id = ?', [medId])[0].values[0][0]);
  assert.equal(stock, 0);
});

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
