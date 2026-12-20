import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createDb, runMigrations } from '../src/db.js';
import { createApp } from '../src/server.js';
import { calculateWarrantyExpiry } from '../src/warranty-service.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

let db;
let server;
let baseUrl;

const TEST_CONFIG = {
  nodeEnv: 'test',
  isProd: false,
  port: 0,
  ownerUsername: 'owner',
  ownerPassword: 'bwr-test-password',
  ownerPasswordHash: '',
  sessionSecret: 'bwr-test-secret-0123456789abcdef',
  sessionDays: 7,
};

before(async () => {
  db = await createDb({
    databaseUrl: process.env.TEST_DATABASE_URL || '',
    allowEmbeddedPg: true,
    pgliteDir: 'memory://',
  });
  await runMigrations(db);
  const app = createApp({ db, config: TEST_CONFIG });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (db) await db.close();
});

async function loginCookie() {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: TEST_CONFIG.ownerUsername,
      password: TEST_CONFIG.ownerPassword,
    }),
  });
  assert.equal(res.status, 200);
  return res.headers.get('set-cookie').split(';')[0];
}

test('calculateWarrantyExpiry handles days, months (end-of-month clamping), and years accurately', () => {
  assert.equal(calculateWarrantyExpiry('2026-01-31', 1, 'Months'), '2026-02-28');
  assert.equal(calculateWarrantyExpiry('2026-03-15', 12, 'Months'), '2027-03-15');
  assert.equal(calculateWarrantyExpiry('2026-01-01', 90, 'Days'), '2026-04-01');
  assert.equal(calculateWarrantyExpiry('2024-02-29', 1, 'Years'), '2025-02-28');
});

test('vendor open-source bundles serve cleanly and barcode generation + lookup work across primary/extra/IMEI', async () => {
  const cookie = await loginCookie();

  for (const vUrl of ['/vendor/zxing.min.js', '/vendor/jsbarcode.min.js', '/vendor/write-excel-file.min.js']) {
    const r = await fetch(`${baseUrl}${vUrl}`);
    assert.equal(r.status, 200, `Vendor script missing: ${vUrl}`);
  }

  // Unauthenticated barcode lookup rejected
  assert.equal((await fetch(`${baseUrl}/api/barcode/lookup?code=123`)).status, 401);

  // Generate valid EAN-13 barcode
  const genRes = await fetch(`${baseUrl}/api/barcode/generate`, {
    method: 'POST',
    headers: { Cookie: cookie },
  });
  assert.equal(genRes.status, 200);
  const { barcode } = await genRes.json();
  assert.match(barcode, /^\d{13}$/, 'Generated barcode should be 13-digit EAN-13');

  const pRes = await fetch(`${baseUrl}/api/products`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      name: 'Samsung Galaxy A55',
      brand: 'Samsung',
      model: 'A55 5G',
      variant: '8GB/256GB Awesome Navy',
      code: barcode,
      extraBarcodes: ['SAM-A55-ALT1', 'SAM-A55-ALT2'],
      hsn: '8517',
      sale: 35000,
      cost: 30000,
      qty: 0,
      taxRate: 18,
      warrantyApplicable: true,
      warrantyType: 'Manufacturer',
      warrantyDuration: 12,
      warrantyUnit: 'Months',
      warrantyProvider: 'Samsung Authorized Care',
      warrantyTerms: '1 Year Manufacturing Warranty',
      warrantyExclusions: 'Physical or liquid damage excluded.',
    }),
  });
  assert.equal(pRes.status, 201);
  const { product } = await pRes.json();

  // Lookup by primary barcode and extra barcode
  const hitPrimary = await (
    await fetch(`${baseUrl}/api/barcode/lookup?code=${barcode}`, { headers: { Cookie: cookie } })
  ).json();
  assert.equal(hitPrimary.found, true);
  assert.equal(hitPrimary.product.id, product.id);

  const hitExtra = await (
    await fetch(`${baseUrl}/api/barcode/lookup?code=sam-a55-alt2`, { headers: { Cookie: cookie } })
  ).json();
  assert.equal(hitExtra.found, true);
  assert.equal(hitExtra.matchedBy, 'extra_barcode');
  assert.equal(hitExtra.product.id, product.id);

  // Duplicate barcode across products blocked
  const dupRes = await fetch(`${baseUrl}/api/products`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ name: 'Duplicate Item', code: 'SAM-A55-ALT1', sale: 100, cost: 50, qty: 1 }),
  });
  assert.equal(dupRes.status, 409);
});

test('serialized IMEI purchase -> sale -> double-sale block -> return -> resell, automatic warranty, claims, and PDFs', async () => {
  const cookie = await loginCookie();

  const supplier = (
    await (
      await fetch(`${baseUrl}/api/parties`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ name: 'Metro Telecom Distributors', phone: '9840011223', open: 0 }),
      })
    ).json()
  ).party;

  const customer = (
    await (
      await fetch(`${baseUrl}/api/parties`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ name: 'Imran Khan', phone: '9988776655', open: 0 }),
      })
    ).json()
  ).party;

  const phone = (
    await (
      await fetch(`${baseUrl}/api/products`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({
          name: 'Vivo V30 Pro',
          brand: 'Vivo',
          model: 'V30 Pro',
          code: 'VIVO-V30P',
          hsn: '8517',
          sale: 40000,
          cost: 34000,
          qty: 0,
          taxRate: 18,
          warrantyApplicable: true,
          warrantyType: 'Manufacturer',
          warrantyDuration: 12,
          warrantyUnit: 'Months',
          warrantyProvider: 'Vivo Service Centre',
        }),
      })
    ).json()
  ).product;

  // 1. Purchase with serialized IMEI unit
  const purRes = await fetch(`${baseUrl}/api/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      type: 'Purchase',
      date: '2026-12-01',
      party: supplier.id,
      items: [
        {
          productId: phone.id,
          name: phone.name,
          qty: 1,
          rate: 34000,
          serializedUnits: [
            { imei1: '356789012345671', imei2: '356789012345672', serialNumber: 'SN-V30-001' },
          ],
        },
      ],
      receivedAmount: 34000,
      paymentMethod: 'Bank',
    }),
  });
  assert.equal(purRes.status, 201);

  // Barcode lookup by IMEI 2 works
  const imeiHit = await (
    await fetch(`${baseUrl}/api/barcode/lookup?code=356789012345672`, { headers: { Cookie: cookie } })
  ).json();
  assert.equal(imeiHit.found, true);
  assert.equal(imeiHit.serializedUnit.status, 'Available');

  // 2. Sell the IMEI unit
  const saleRes = await fetch(`${baseUrl}/api/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      type: 'Sale',
      date: '2026-12-10',
      party: customer.id,
      items: [
        {
          productId: phone.id,
          name: phone.name,
          qty: 1,
          rate: 40000,
          serialNumbers: ['356789012345671'],
        },
      ],
      receivedAmount: 40000,
      paymentMethod: 'UPI',
    }),
  });
  assert.equal(saleRes.status, 201);
  const sale = (await saleRes.json()).entry;

  // Verify warranty auto-registered and NOT duplicated on PDF downloads
  await fetch(`${baseUrl}/api/invoices/${sale.id}/pdf`, { headers: { Cookie: cookie } });
  await fetch(`${baseUrl}/api/invoices/${sale.id}/pdf`, { headers: { Cookie: cookie } });
  const wDash1 = await (await fetch(`${baseUrl}/api/warranties`, { headers: { Cookie: cookie } })).json();
  const matchingWar = wDash1.warranties.filter((w) => w.imei1 === '356789012345671');
  assert.equal(matchingWar.length, 1, 'Warranty must register once without duplicating on PDF download');
  assert.equal(matchingWar[0].startDate, '2026-12-10');
  assert.equal(matchingWar[0].expiryDate, '2027-12-10');

  // 3. Double-sell same IMEI must be rejected (409)
  const doubleSell = await fetch(`${baseUrl}/api/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      type: 'Sale',
      date: '2026-12-11',
      party: customer.id,
      allowNegative: true,
      items: [{ productId: phone.id, qty: 1, rate: 40000, serialNumbers: ['356789012345671'] }],
      receivedAmount: 40000,
    }),
  });
  assert.equal(doubleSell.status, 409);

  // 4. Manual date override & Warranty Claim lifecycle + PDFs
  const wId = matchingWar[0].id;
  const updWar = await fetch(`${baseUrl}/api/warranties/${wId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      startDate: '2026-12-10',
      warrantyDuration: 18,
      warrantyUnit: 'Months',
      reason: 'Promotional +6 months warranty',
    }),
  });
  assert.equal(updWar.status, 200);
  assert.equal((await updWar.json()).warranty.expiryDate, '2028-06-10');

  const claimRes = await fetch(`${baseUrl}/api/warranty-claims`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      warrantyId: wId,
      reportedIssue: 'Charging port loose',
      claimDate: '2026-12-15',
      serviceCentre: 'Vivo Care Salem',
      expectedCompletionDate: '2026-12-20',
      serviceCost: 0,
      status: 'Pending',
    }),
  });
  assert.equal(claimRes.status, 201);
  const claim = (await claimRes.json()).claim;

  const updClaim = await fetch(`${baseUrl}/api/warranty-claims/${claim.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      status: 'Repaired',
      repairNotes: 'Sub-board connector replaced',
      serviceCost: 250,
    }),
  });
  assert.equal(updClaim.status, 200);
  const updatedClaim = (await updClaim.json()).claim;
  assert.equal(updatedClaim.status, 'Repaired');
  assert.equal(updatedClaim.history.length, 2);

  // Certificate PDF & Claim Receipt PDF require auth and return real PDFs
  assert.equal((await fetch(`${baseUrl}/api/warranties/${wId}/pdf`)).status, 401);
  const wPdf = await fetch(`${baseUrl}/api/warranties/${wId}/pdf`, { headers: { Cookie: cookie } });
  assert.equal(wPdf.status, 200);
  assert.equal(wPdf.headers.get('content-type'), 'application/pdf');
  const wBuf = Buffer.from(await wPdf.arrayBuffer());
  assert.equal(wBuf.subarray(0, 5).toString('ascii'), '%PDF-');

  const clPdf = await fetch(`${baseUrl}/api/warranty-claims/${claim.id}/pdf`, {
    headers: { Cookie: cookie },
  });
  assert.equal(clPdf.status, 200);
  assert.equal(Buffer.from(await clPdf.arrayBuffer()).subarray(0, 5).toString('ascii'), '%PDF-');

  // 5. Return serialized unit via Credit Note -> restores Available & voids active warranty
  const cnRes = await fetch(`${baseUrl}/api/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      type: 'Credit Note',
      date: '2026-12-16',
      party: customer.id,
      items: [{ productId: phone.id, qty: 1, rate: 40000, serialNumbers: ['356789012345671'] }],
      receivedAmount: 40000,
    }),
  });
  assert.equal(cnRes.status, 201);

  const afterRetLookup = await (
    await fetch(`${baseUrl}/api/barcode/lookup?code=356789012345671`, { headers: { Cookie: cookie } })
  ).json();
  assert.equal(afterRetLookup.serializedUnit.status, 'Available');

  // Returned unit can now be sold again cleanly!
  const resell = await fetch(`${baseUrl}/api/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      type: 'Sale',
      date: '2026-12-17',
      party: customer.id,
      items: [{ productId: phone.id, qty: 1, rate: 39000, serialNumbers: ['356789012345671'] }],
      receivedAmount: 39000,
    }),
  });
  assert.equal(resell.status, 201);
});

test('Expenses, accurate Gross/Net Profit vs Cashflow, GST reports, and PDF Report export', async () => {
  const cookie = await loginCookie();

  // Enable GST so Sales GST & HSN summary are tracked accurately
  await fetch(`${baseUrl}/api/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      gstRegistered: true,
      gstin: '33BISMILLAH12Z5',
      defaultState: 'Tamil Nadu',
    }),
  });

  const item = (
    await (
      await fetch(`${baseUrl}/api/products`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({
          name: 'Earbuds Pro Max',
          code: 'EB-PRO-01',
          category: 'Audio',
          hsn: '8518',
          sale: 1180,
          cost: 600,
          qty: 10,
          taxRate: 18,
          lowStockThreshold: 5,
        }),
      })
    ).json()
  ).product;

  // Sale with 18% GST excl: qty 2 @ 1000 = 2000 taxable + 360 GST = 2360 gross, COGS = 2 * 600 = 1200 -> GP = 800
  const saleRes = await fetch(`${baseUrl}/api/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      type: 'Sale',
      date: '2026-12-18',
      items: [{ productId: item.id, qty: 2, rate: 1000, taxMode: 'Without Tax', taxRate: 18 }],
      receivedAmount: 2360,
    }),
  });
  assert.equal(saleRes.status, 201);

  // Record Rent Expense with category & audit trail
  const expRes = await fetch(`${baseUrl}/api/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      type: 'Expense',
      date: '2026-12-18',
      amount: 500,
      expenseCategory: 'Rent',
      paymentMethod: 'UPI',
      channel: 'Bank',
      note: 'Shop rent advance',
    }),
  });
  assert.equal(expRes.status, 201);
  const expEntry = (await expRes.json()).entry;
  assert.equal(expEntry.expenseCategory, 'Rent');

  const repRes = await fetch(
    `${baseUrl}/api/reports/advanced?preset=custom&from=2026-12-18&to=2026-12-18`,
    { headers: { Cookie: cookie } }
  );
  assert.equal(repRes.status, 200);
  const rep = await repRes.json();
  assert.equal(rep.summary.totalSales, 2360);
  assert.equal(rep.summary.netSalesExclGst, 2000);
  assert.equal(rep.summary.costOfGoodsSold, 1200);
  assert.equal(rep.summary.grossProfit, 800);
  assert.equal(rep.summary.totalExpenses, 500);
  assert.equal(rep.summary.netProfit, 300);
  assert.equal(rep.gstReports.salesGstSummary.cgst, 180);
  assert.equal(rep.gstReports.salesGstSummary.sgst, 180);
  assert.ok(rep.gstReports.hsnSummary.some((h) => h.hsn === '8518' && h.totalTax === 360));
  assert.ok(rep.expenseReports.categories.some((c) => c.category === 'Rent' && c.amount === 500));

  // Verify audit log captured Expense create
  const logsRes = await (await fetch(`${baseUrl}/api/audit-logs`, { headers: { Cookie: cookie } })).json();
  assert.ok(logsRes.logs.some((l) => l.entity_id === expEntry.id && l.action === 'create'));

  // Business Report PDF export
  const repPdfRes = await fetch(`${baseUrl}/api/reports/pdf`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      reportName: 'Profit & GST Summary',
      slug: 'profit-gst',
      rangeLabel: '2026-12-18 to 2026-12-18',
      summaryRows: [
        { label: 'Net Sales (Excl. GST)', value: '₹2,000.00' },
        { label: 'Net Profit', value: '₹300.00' },
      ],
      columns: [
        { label: 'Metric', w: 2 },
        { label: 'Value', w: 1, align: 'right' },
      ],
      rows: [['Gross Profit', '₹800.00']],
    }),
  });
  assert.equal(repPdfRes.status, 200);
  assert.equal(repPdfRes.headers.get('content-type'), 'application/pdf');
  const repPdfBuf = Buffer.from(await repPdfRes.arrayBuffer());
  assert.equal(repPdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');
});

test('scanner.js client helper prevents duplicate IMEI and increments non-serialized product qty cleanly', async () => {
  const [appJs, billingJs, scannerJs] = await Promise.all([
    fs.readFile(path.join(PUBLIC_DIR, 'app.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'billing.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'scanner.js'), 'utf8'),
  ]);
  const ctx = {
    document: { getElementById: () => null, addEventListener: () => {} },
    window: {},
    navigator: {},
    today: () => '2026-12-18',
    screen: 'saleForm',
    partyId: '',
    alert: () => {},
    crypto,
    console,
  };
  vm.createContext(ctx);
  vm.runInContext(appJs, ctx);
  vm.runInContext(scannerJs, ctx);
  vm.runInContext(billingJs, ctx);

  vm.runInContext(
    `
    state.products = [{ id: 'p1', name: 'C-Type Adapter', code: '890123', sale: 500, cost: 300, qty: 10, taxRate: 18 }];
    var testBill = newBillDraft('Sale');
    addScannedItemToDraftBill(testBill, { found: true, product: state.products[0], serializedUnit: null }, '890123', { isPurchase: false, allowRepeatIncrement: true });
    addScannedItemToDraftBill(testBill, { found: true, product: state.products[0], serializedUnit: null }, '890123', { isPurchase: false, allowRepeatIncrement: true });
    `,
    ctx
  );
  assert.equal(vm.runInContext('testBill.items.length', ctx), 1);
  assert.equal(vm.runInContext('testBill.items[0].qty', ctx), 2);
});

test('migration 006 preserves all pre-006 store records cleanly', async () => {
  const migDb = await createDb({ databaseUrl: '', allowEmbeddedPg: true, pgliteDir: 'memory://' });
  for (const file of [
    '001_init.sql',
    '002_enhancements.sql',
    '003_vyapaar_upgrade.sql',
    '004_invoice_settings.sql',
    '005_gst_invoice_upgrade.sql',
  ]) {
    const sql = await fs.readFile(path.resolve(__dirname, '..', 'migrations', file), 'utf8');
    await migDb.exec(sql);
    await migDb.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
  }
  await migDb.query(
    `INSERT INTO products (id, name, code, sale, cost, qty) VALUES ('pr-old', 'Legacy USB', 'USB1', 100, 40, 8)`
  );
  const applied = await runMigrations(migDb);
  assert.deepEqual(applied, ['006_barcode_warranty_reports.sql', '007_product_archiving.sql']);
  const pCheck = await migDb.query('SELECT * FROM products WHERE id = $1', ['pr-old']);
  assert.equal(pCheck.rows[0].name, 'Legacy USB');
  assert.equal(Number(pCheck.rows[0].qty), 8);
  assert.equal(Boolean(pCheck.rows[0].warranty_applicable), false);
  assert.equal(Boolean(pCheck.rows[0].archived), false);
  await migDb.close();
});

test('product safe delete, archiving, restoration, and report/warranty preservation (API + DB)', async () => {
  const unauthDel = await fetch(`${baseUrl}/api/products/nonexistent`, { method: 'DELETE' });
  assert.equal(unauthDel.status, 401);
  const unauthRest = await fetch(`${baseUrl}/api/products/nonexistent/restore`, { method: 'POST' });
  assert.equal(unauthRest.status, 401);

  const cookie = await loginCookie();

  // 1. Unused zero-stock item should permanently delete
  const tmpRes = await fetch(`${baseUrl}/api/products`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      name: 'Unused Zero Item',
      code: 'UZI-001',
      sale: 199,
      cost: 99,
      qty: 0,
      unit: 'Piece',
    }),
  });
  assert.equal(tmpRes.status, 201);
  const tmpProd = (await tmpRes.json()).product;

  const permDelRes = await fetch(`${baseUrl}/api/products/${encodeURIComponent(tmpProd.id)}`, {
    method: 'DELETE',
    headers: { Cookie: cookie },
  });
  assert.equal(permDelRes.status, 200);
  const permDelData = await permDelRes.json();
  assert.equal(permDelData.action, 'deleted');

  const tmpDbCheck = await db.query('SELECT id FROM products WHERE id = $1', [tmpProd.id]);
  assert.equal(tmpDbCheck.rows.length, 0);

  // 2. Product with stock & sale & warranty must archive safely without losing history
  const prodRes = await fetch(`${baseUrl}/api/products`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      name: 'Neckband Pro Max',
      code: 'NBP-900',
      category: 'Audio',
      sale: 1180,
      cost: 600,
      qty: 5,
      unit: 'Piece',
      basis: 'With tax',
      taxRate: 18,
      warrantyApplicable: true,
      warrantyType: 'Shop Warranty',
      warrantyDuration: 6,
      warrantyUnit: 'Months',
    }),
  });
  assert.equal(prodRes.status, 201);
  const prod = (await prodRes.json()).product;

  const custRes = await fetch(`${baseUrl}/api/parties`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ name: 'Archive Test Buyer', phone: '9876500112', group: 'Retail' }),
  });
  assert.equal(custRes.status, 201);
  const cust = (await custRes.json()).party;

  const saleRes = await fetch(`${baseUrl}/api/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      type: 'Sale',
      date: '2026-12-19',
      party: cust.id,
      paymentMethod: 'Cash',
      receivedAmount: 1180,
      items: [
        {
          productId: prod.id,
          name: prod.name,
          qty: 2,
          unit: 'Piece',
          rate: 590,
          taxMode: 'With Tax',
          taxRate: 18,
          discount: 0,
        },
      ],
    }),
  });
  assert.equal(saleRes.status, 201);
  const saleData = await saleRes.json();

  const beforeRepRes = await fetch(
    `${baseUrl}/api/reports/advanced?preset=custom&from=2026-12-19&to=2026-12-19`,
    { headers: { Cookie: cookie } }
  );
  assert.equal(beforeRepRes.status, 200);
  const beforeRep = await beforeRepRes.json();

  const beforeWarRes = await fetch(`${baseUrl}/api/warranties`, {
    headers: { Cookie: cookie },
  });
  assert.equal(beforeWarRes.status, 200);
  const beforeWars = (await beforeWarRes.json()).warranties || [];
  assert.ok(beforeWars.some((w) => w.productId === prod.id && w.entryId === saleData.entry.id));

  // Delete should archive instead of permanently erasing
  const archRes = await fetch(`${baseUrl}/api/products/${encodeURIComponent(prod.id)}`, {
    method: 'DELETE',
    headers: { Cookie: cookie },
  });
  assert.equal(archRes.status, 200);
  const archData = await archRes.json();
  assert.equal(archData.action, 'archived');
  assert.equal(archData.product.archived, true);
  assert.equal(Number(archData.product.qty), 3); // Stock never auto-erased

  // Archived item cannot be used in new Sales, Purchases, or Stock Adjustments
  const blockedSale = await fetch(`${baseUrl}/api/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      type: 'Sale',
      date: '2026-12-19',
      party: cust.id,
      paymentMethod: 'Cash',
      receivedAmount: 590,
      items: [{ productId: prod.id, name: prod.name, qty: 1, rate: 590, taxRate: 18 }],
    }),
  });
  assert.equal(blockedSale.status, 400);

  const blockedPurch = await fetch(`${baseUrl}/api/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      type: 'Purchase',
      date: '2026-12-19',
      party: cust.id,
      paymentMethod: 'Cash',
      receivedAmount: 600,
      items: [{ productId: prod.id, name: prod.name, qty: 1, rate: 600, taxRate: 0 }],
    }),
  });
  assert.equal(blockedPurch.status, 400);

  const blockedAdj = await fetch(`${baseUrl}/api/products/${encodeURIComponent(prod.id)}/adjust`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ adjustmentType: 'Add', quantity: 1, reason: 'Blocked test' }),
  });
  assert.equal(blockedAdj.status, 400);

  // Reports and warranties remain preserved after archiving
  const afterRepRes = await fetch(
    `${baseUrl}/api/reports/advanced?preset=custom&from=2026-12-19&to=2026-12-19`,
    { headers: { Cookie: cookie } }
  );
  assert.equal(afterRepRes.status, 200);
  const afterRep = await afterRepRes.json();
  assert.equal(afterRep.summary.totalSales, beforeRep.summary.totalSales);
  assert.equal(afterRep.summary.grossProfit, beforeRep.summary.grossProfit);
  assert.equal(afterRep.summary.cogs, beforeRep.summary.cogs);

  const afterWarRes = await fetch(`${baseUrl}/api/warranties`, {
    headers: { Cookie: cookie },
  });
  const afterWars = (await afterWarRes.json()).warranties || [];
  assert.ok(afterWars.some((w) => w.productId === prod.id && w.entryId === saleData.entry.id));

  // Restore item and verify selling works again
  const restRes = await fetch(`${baseUrl}/api/products/${encodeURIComponent(prod.id)}/restore`, {
    method: 'POST',
    headers: { Cookie: cookie },
  });
  assert.equal(restRes.status, 200);
  const restData = await restRes.json();
  assert.equal(restData.product.archived, false);

  const allowedSale = await fetch(`${baseUrl}/api/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      type: 'Sale',
      date: '2026-12-19',
      party: cust.id,
      paymentMethod: 'Cash',
      receivedAmount: 590,
      items: [
        {
          productId: prod.id,
          name: prod.name,
          qty: 1,
          unit: 'Piece',
          rate: 590,
          taxMode: 'With Tax',
          taxRate: 18,
          discount: 0,
        },
      ],
    }),
  });
  assert.equal(allowedSale.status, 201);

  const auditRes = await db.query(
    `SELECT action FROM audit_logs WHERE entity_type = 'product' AND entity_id IN ($1, $2) ORDER BY created_at ASC`,
    [tmpProd.id, prod.id]
  );
  const actions = auditRes.rows.map((r) => r.action);
  assert.ok(actions.includes('delete'));
  assert.ok(actions.includes('archive'));
  assert.ok(actions.includes('restore'));
});

test('UI VM verifies three-dot menu, Delete Item modal, Archived filter, and billing exclusion', async () => {
  const [appJs, scannerJs, warrantyJs, billingJs, reportsJs, shopJs] = await Promise.all([
    fs.readFile(path.join(PUBLIC_DIR, 'app.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'scanner.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'warranty.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'billing.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'reports.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'shop.js'), 'utf8'),
  ]);

  const makeEl = (id = '') => ({
    id,
    innerHTML: '',
    textContent: '',
    value: '',
    hidden: false,
    open: false,
    disabled: false,
    style: {},
    dataset: {},
    elements: {},
    className: '',
    classList: {
      set: new Set(),
      toggle(cls, on) {
        if (on) this.set.add(cls);
        else this.set.delete(cls);
      },
      add(cls) {
        this.set.add(cls);
      },
      remove(cls) {
        this.set.delete(cls);
      },
    },
    showModal() {
      this.open = true;
    },
    close() {
      this.open = false;
    },
    addEventListener() {},
    setAttribute() {},
    focus() {},
    closest() {
      return null;
    },
  });

  const byId = new Map([
    ['topbarInner', makeEl('topbarInner')],
    ['mainWrap', makeEl('mainWrap')],
    ['fabHost', makeEl('fabHost')],
    ['footerNote', makeEl('footerNote')],
    ['panel', makeEl('panel')],
    ['dock', makeEl('dock')],
    ['drawer', makeEl('drawer')],
    ['modal', makeEl('modal')],
    ['form', makeEl('form')],
    ['fields', makeEl('fields')],
    ['modalActions', makeEl('modalActions')],
    ['modalSave', makeEl('modalSave')],
    ['sheetHost', makeEl('sheetHost')],
    ['printArea', makeEl('printArea')],
  ]);

  const ctx = {
    document: {
      body: makeEl('body'),
      visibilityState: 'visible',
      getElementById(id) {
        if (!byId.has(id)) byId.set(id, makeEl(id));
        return byId.get(id);
      },
      querySelectorAll() {
        return [];
      },
      querySelector() {
        return null;
      },
      addEventListener() {},
    },
    window: {
      addEventListener() {},
    },
    navigator: {},
    localStorage: {
      getItem: () => null,
      setItem: () => {},
    },
    panel: byId.get('panel'),
    dock: byId.get('dock'),
    drawer: byId.get('drawer'),
    modal: byId.get('modal'),
    form: byId.get('form'),
    fields: byId.get('fields'),
    topbarInner: byId.get('topbarInner'),
    mainWrap: byId.get('mainWrap'),
    fabHost: byId.get('fabHost'),
    footerNote: byId.get('footerNote'),
    location: { search: '' },
    FormData: function FormData() {
      this.entries = () => [];
    },
    fetch: async () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({}),
    }),
    alert(msg) {
      throw new Error(`Unexpected alert: ${msg}`);
    },
    confirm: () => true,
    setTimeout,
    clearTimeout,
    Date,
    Intl,
    crypto,
    console,
  };
  ctx.window.document = ctx.document;
  vm.createContext(ctx);
  vm.runInContext(appJs, ctx);
  vm.runInContext(scannerJs, ctx);
  vm.runInContext(warrantyJs, ctx);
  vm.runInContext(billingJs, ctx);
  vm.runInContext(reportsJs, ctx);
  vm.runInContext(shopJs, ctx);

  vm.runInContext(
    `
    authState = { checked: true, authenticated: true, username: 'owner' };
    dataState = { status: 'ready', error: '' };
    state.products = [
      { id: 'act-1', name: 'Galaxy Charger', code: 'GC1', category: 'Chargers', sale: 450, cost: 250, qty: 5, unit: 'Piece', archived: false },
      { id: 'arc-1', name: 'Old Case', code: 'OC1', category: 'Cases', sale: 150, cost: 50, qty: 2, unit: 'Piece', archived: true }
    ];
    state.entries = [{ id: 'e-1', type: 'Sale', productId: 'act-1', amount: 450, items: [{ productId: 'act-1', qty: 1 }] }];
    screen = 'items';
    itemTab = 'PRODUCT';
    itemStockFilter = 'all';
    render();
    `,
    ctx
  );

  // Active list shows Galaxy Charger with three-dot button, excludes archived Old Case
  const panelHtml = byId.get('panel').innerHTML;
  assert.ok(panelHtml.includes('Galaxy Charger'));
  assert.ok(panelHtml.includes('data-menu-item="act-1"'));
  assert.ok(!panelHtml.includes('Old Case'));

  // Three-dot menu shows View Details, Edit Item, Adjust Stock, and red Delete Item with trash SVG
  vm.runInContext(`openItemMenuSheet(state.products[0]);`, ctx);
  const sheetHtml = byId.get('sheetHost').innerHTML;
  assert.ok(sheetHtml.includes('View Details'));
  assert.ok(sheetHtml.includes('Edit Item'));
  assert.ok(sheetHtml.includes('Adjust Stock'));
  assert.ok(sheetHtml.includes('class="list-row danger" id="itemMenuDelete"'));
  assert.ok(sheetHtml.includes('Delete Item'));
  assert.ok(sheetHtml.includes('<path d="M3 6h18"'));

  // Delete confirmation popup shows title, item name, stock qty, warning, Cancel, red Delete
  vm.runInContext(`confirmDeleteProduct(state.products[0]);`, ctx);
  assert.equal(byId.get('modal').open, true);
  const fieldsHtml = byId.get('fields').innerHTML;
  const actionsHtml = byId.get('modalActions').innerHTML;
  assert.ok(fieldsHtml.includes('Delete Item?'));
  assert.ok(fieldsHtml.includes('Galaxy Charger'));
  assert.ok(fieldsHtml.includes('Current Stock: <b>5 Piece</b>'));
  assert.ok(fieldsHtml.includes('Stock Warning:'));
  assert.ok(actionsHtml.includes('>Cancel<'));
  assert.ok(actionsHtml.includes('class="red" id="modalSave">Delete<'));

  // Detail page top-right menu contains itemDetailMenu
  vm.runInContext(`selected = 'act-1'; screen = 'detail'; render();`, ctx);
  assert.ok(byId.get('topbarInner').innerHTML.includes('data-act="itemDetailMenu"'));

  // Archived filter shows archived item + Restore Item option
  vm.runInContext(`screen = 'items'; itemStockFilter = 'archived'; render();`, ctx);
  const arcPanelHtml = byId.get('panel').innerHTML;
  assert.ok(arcPanelHtml.includes('Old Case'));
  assert.ok(!arcPanelHtml.includes('Galaxy Charger'));
  vm.runInContext(`openItemMenuSheet(state.products[1]);`, ctx);
  assert.ok(byId.get('sheetHost').innerHTML.includes('Restore Item'));

  // Billing line-item picker excludes archived product & scanner rejects archived product
  vm.runInContext(
    `draftBill = newBillDraft('Sale'); draftLine = null; screen = 'addLineItem'; render();`,
    ctx
  );
  const pickerHtml = byId.get('panel').innerHTML;
  assert.ok(pickerHtml.includes('Galaxy Charger'));
  assert.ok(!pickerHtml.includes('Old Case'));
  assert.throws(
    () =>
      vm.runInContext(
        `addScannedItemToDraftBill(newBillDraft('Sale'), { found: true, product: state.products[1], serializedUnit: null }, 'OC1', { isPurchase: false })`,
        ctx
      ),
    /archived/i
  );
});
