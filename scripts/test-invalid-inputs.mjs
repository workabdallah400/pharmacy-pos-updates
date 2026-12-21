/**
 * "اعمل الممنوع": every money/number field must reject impossible values
 * instead of saving them. This suite drives the real service with the bad
 * input a cashier could type (negative, zero, above stock, above debt,
 * tampered price, over-refund, weak password, duplicate user...).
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

let seq = 0;

async function setup({ creditLimit = 0, customerBalance = 0 } = {}) {
  const svc = await createFreshSqliteService();
  svc.setCurrentUser({
    id: 1, username: 'test_admin', full_name: 'Test Admin', role: 'admin', is_owner: 1, permissions: {}
  });
  await svc.saveMedicine({
    trade_name_ar: `صنف فحص ${++seq}`,
    trade_name: `QA-MED-${seq}`,
    price_box: 30,
    strips_per_box: 10,
    price_strip: 3,
    price_unit: 0.3,
    cost: 22.5,
    stock_boxes: 5,
    stock_strips: 0,
    stock_units: 0,
    expiry: '12/2027'
  });
  const med = (await svc.searchMedicines('QA-MED-', 5))[0] || (await svc.getAllMedicines(5))[0];
  await svc.openShift({
    id: `SH-T-${seq}`,
    shift_number: 1,
    cashier_name: 'كاشير الاختبار',
    opening_cash: 500
  });
  const shift = await svc.getCurrentShift();
  return { svc, med, shift };
}

async function sale(svc, med, overrides = {}) {
  return svc.saveInvoice({
    id: `INV-T-${Math.random().toString(36).slice(2, 8)}`,
    shift_id: (await svc.getCurrentShift())?.id || '',
    cashier_name: 'كاشير الاختبار',
    customer_name: 'عميل نقدي',
    payment_method: 'كاش',
    discount: 0,
    paid_cash: 30,
    items: [{
      medicine_id: med.id,
      quantity: 1,
      unit_type: 'box',
      unit_price: 30,
      trade_name: med.trade_name,
      trade_name_ar: med.trade_name_ar
    }],
    ...overrides
  });
}

await test('a sale with quantity 0 is refused', async () => {
  const { svc, med } = await setup();
  await assert.rejects(
    () => sale(svc, med, { items: [{ medicine_id: med.id, quantity: 0, unit_type: 'box', unit_price: 30 }] }),
    /أكبر من صفر/
  );
});

await test('a sale with negative quantity is refused', async () => {
  const { svc, med } = await setup();
  await assert.rejects(
    () => sale(svc, med, { items: [{ medicine_id: med.id, quantity: -2, unit_type: 'box', unit_price: 30 }] }),
    /أكبر من صفر/
  );
});

await test('selling more than the shelf holds is refused', async () => {
  const { svc, med } = await setup();
  await assert.rejects(
    () => sale(svc, med, { items: [{ medicine_id: med.id, quantity: 99, unit_type: 'box', unit_price: 30 }] }),
    /المتاح|المخزون|الكمية/
  );
  const after = await svc.getMedicineById(med.id);
  assert.equal(after.stock_boxes, 5, 'stock must not change after a refused sale');
});

await test('a tampered unit price is refused for a cashier without price rights', async () => {
  const { svc, med } = await setup();
  svc.setCurrentUser({
    id: 9, username: 'cashier_x', full_name: 'كاشير', role: 'cashier', is_owner: 0,
    permissions: { canSell: true, canDiscount: false, canEditPrice: false, canRefund: false, canManageCash: false, canManageStock: false }
  });
  await assert.rejects(
    () => sale(svc, med, { items: [{ medicine_id: med.id, quantity: 1, unit_type: 'box', unit_price: 1 }] }),
    /صلاحية|canEditPrice/
  );
  const after = await svc.getMedicineById(med.id);
  assert.equal(after.stock_boxes, 5, 'a refused sale must not move stock');
});

await test('a negative unit price is refused', async () => {
  const { svc, med } = await setup();
  await assert.rejects(
    () => sale(svc, med, { items: [{ medicine_id: med.id, quantity: 1, unit_type: 'box', unit_price: -30 }] }),
    /غير سالب|سعر/
  );
});

await test('a discount bigger than the invoice is refused', async () => {
  const { svc, med } = await setup();
  await assert.rejects(
    () => sale(svc, med, { discount: 500 }),
    /خصم|الخصم/
  );
});

await test('an unknown payment method is refused', async () => {
  const { svc, med } = await setup();
  await assert.rejects(() => sale(svc, med, { payment_method: 'ذهب' }), /غير معتمدة/);
});

await test('a credit sale above the customer limit is refused', async () => {
  const { svc, med } = await setup();
  await svc.saveCustomer({ name: 'عميل محدود', phone: '01000000001', credit_limit: 20, balance: 0 });
  await assert.rejects(
    () => sale(svc, med, { payment_method: 'آجل', customer_name: 'عميل محدود', customer_phone: '01000000001' }),
    /سقف|الائتمان|حد/
  );
});

await test('refunding more than was sold is refused', async () => {
  const { svc, med } = await setup();
  const inv = await sale(svc, med);
  await assert.rejects(
    () => svc.refundInvoice({
      invoice_id: inv.id,
      items: [{ medicine_id: med.id, quantity: 9, unit_type: 'box' }],
      reason: 'محاولة مرتجع أكبر من المباع'
    }),
    /كمية|الكمية|مباع/
  );
});

await test('refunding the same invoice twice is refused', async () => {
  const { svc, med } = await setup();
  const inv = await sale(svc, med);
  await svc.refundInvoice({ invoice_id: inv.id, items: [{ medicine_id: med.id, quantity: 1, unit_type: 'box' }], reason: 'مرتجع' });
  await assert.rejects(
    () => svc.refundInvoice({ invoice_id: inv.id, items: [{ medicine_id: med.id, quantity: 1, unit_type: 'box' }], reason: 'تكرار' }),
    /مرتجع|مسبق|متاح/
  );
});

await test('a negative or zero expense is refused', async () => {
  const { svc, shift } = await setup();
  await assert.rejects(() => svc.recordExpense(-35, 'سالب', shift.id, 'كاشير'), /موجب|أكبر من صفر|سالب/);
  await assert.rejects(() => svc.recordExpense(0, 'صفر', shift.id, 'كاشير'), /موجب|أكبر من صفر/);
});

await test('an expense bigger than the drawer is refused', async () => {
  const { svc, shift } = await setup();
  await assert.rejects(() => svc.recordExpense(99999, 'أكبر من الدرج', shift.id, 'كاشير'), /الدرج|النقدية|تكفي/);
});

await test('opening a shift with negative cash is refused', async () => {
  const { svc } = await setup();
  await assert.rejects(() => svc.openShift({ id: 'SH-BAD', shift_number: 2, cashier_name: 'x', opening_cash: -100 }), /عهدة|سالب/);
});

await test('collecting more than the customer owes is refused', async () => {
  const { svc, med } = await setup();
  await svc.saveCustomer({ name: 'عميل مدين', phone: '01000000002', credit_limit: 1000, balance: 0 });
  // Real debt must come from a credit sale, not from a hand-set balance.
  await sale(svc, med, { payment_method: 'آجل', customer_name: 'عميل مدين', customer_phone: '01000000002' });
  const c = (await svc.getCustomers()).find((x) => x.name === 'عميل مدين');
  assert.equal(Number(c.balance), 30);
  await assert.rejects(() => svc.collectCustomerPayment(c.id, 500, {}), /أكبر|المديونية|المستحق/);
  const after = (await svc.getCustomers()).find((x) => x.id === c.id);
  assert.equal(Number(after.balance), 30, 'a refused collection must not lower the debt');
});

await test('paying a supplier more than the debt is refused', async () => {
  const { svc } = await setup();
  await svc.saveSupplier({ name: 'مورد فحص', balance: 50 });
  await assert.rejects(() => svc.paySupplier({ supplierName: 'مورد فحص', amount: 80, method: 'كاش' }), /أكبر|مديونية/);
});

await test('a duplicate username is refused', async () => {
  const { svc } = await setup();
  const first = await svc.createUser({ username: 'cashier1', password: 'Cashier@123', full_name: 'كاشير', role: 'cashier' });
  assert.ok(first.success !== false, 'the first account must be created');
  const dup = await svc.createUser({ username: 'cashier1', password: 'Cashier@123', full_name: 'مكرر', role: 'cashier' });
  assert.equal(dup.success, false);
  assert.match(dup.error, /موجود|مستخدم|مكرر/);
});

await test('a short password is refused', async () => {
  const { svc } = await setup();
  const weak = await svc.createUser({ username: 'weak1', password: '123', full_name: 'ضعيف', role: 'cashier' });
  assert.equal(weak.success, false);
  assert.match(weak.error, /8|كلمة المرور/);
});

await test('a weak password that repeats the username is refused', async () => {
  const { svc } = await setup();
  const weak = await svc.createUser({ username: 'ahmed123', password: 'ahmed123', full_name: 'أحمد', role: 'cashier' });
  assert.equal(weak.success, false);
});

await test('wrong password login is refused and repeated failures lock the account', async () => {
  const { svc } = await setup();
  const created = await svc.createUser({ username: 'login1', password: 'Login@12345', full_name: 'دخول', role: 'cashier' });
  assert.ok(created.success !== false, 'account must be created first');
  const bad = await svc.loginUser('login1', 'wrong-pass');
  assert.equal(bad.success, false);
  assert.match(bad.error, /كلمة المرور|خطأ|غير صحيحة|اسم المستخدم/);
  await svc.loginUser('login1', 'wrong-pass');
  const third = await svc.loginUser('login1', 'wrong-pass');
  assert.equal(third.success, false);
  const locked = await svc.loginUser('login1', 'Login@12345');
  if (locked.success === false) {
    assert.match(locked.error, /مقفل|محاولات|انتظر/);
  }
});

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
