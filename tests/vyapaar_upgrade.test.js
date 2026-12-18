import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createDb, runMigrations } from '../src/db.js';
import { createApp } from '../src/server.js';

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
  ownerPassword: 'vyapaar-upgrade-password',
  ownerPasswordHash: '',
  sessionSecret: 'vyapaar-upgrade-secret-0123456789',
  sessionDays: 7,
};

async function req(p, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (opts.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${p}`, { ...opts, headers });
  const json = await res.json().catch(() => null);
  return { status: res.status, headers: res.headers, json };
}

async function loginCookie() {
  const res = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      username: TEST_CONFIG.ownerUsername,
      password: TEST_CONFIG.ownerPassword,
    }),
  });
  assert.equal(res.status, 200);
  return res.headers.get('set-cookie').split(';')[0];
}

function makeDomMock() {
  const makeEl = (id = '') => ({
    id,
    innerHTML: '',
    textContent: '',
    value: '',
    hidden: false,
    open: false,
    disabled: false,
    checked: false,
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
    scrollIntoView() {},
  });

  const byId = new Map(
    [
      'topbarInner',
      'mainWrap',
      'fabHost',
      'footerNote',
      'panel',
      'dock',
      'drawer',
      'modal',
      'form',
      'fields',
      'modalActions',
      'modalSave',
      'sheetHost',
      'printArea',
    ].map((k) => [k, makeEl(k)])
  );

  return {
    doc: {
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
    byId,
  };
}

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

test('multi-item sale & purchase, IMEI serials, partial/split payments, idempotency, orders/notes, and edit/delete reversals', async () => {
  const cookie = await loginCookie();

  // 1. Create phone item, cable item, customer (Wholesale group), and supplier (General group)
  const phoneRes = await req('/api/products', {
    method: 'POST',
    headers: { Cookie: cookie },
    body: JSON.stringify({
      name: 'Redmi Note 14',
      code: 'RN14-BLK',
      category: 'Mobiles',
      desc: '5G Smartphone 128GB',
      sale: 15000,
      cost: 12000,
      qty: 5,
      mrp: 16999,
      quality: 'Original',
    }),
  });
  assert.equal(phoneRes.status, 201);
  const phoneItem = phoneRes.json.product;

  const cableRes = await req('/api/products', {
    method: 'POST',
    headers: { Cookie: cookie },
    body: JSON.stringify({
      name: 'Zero Stock Item',
      code: 'ZERO-1',
      category: 'Cables',
      sale: 100,
      cost: 50,
      qty: 0,
    }),
  });
  assert.equal(cableRes.status, 201);
  const zeroItem = cableRes.json.product;

  const custRes = await req('/api/parties', {
    method: 'POST',
    headers: { Cookie: cookie },
    body: JSON.stringify({
      name: 'Bismillah Retail Buyer',
      phone: '9000012345',
      group: 'Wholesale',
      open: 0,
    }),
  });
  assert.equal(custRes.status, 201);
  const customer = custRes.json.party;
  assert.equal(customer.group, 'Wholesale');

  const supRes = await req('/api/parties', {
    method: 'POST',
    headers: { Cookie: cookie },
    body: JSON.stringify({
      name: 'Main Mobile Distributor',
      phone: '9000054321',
      group: 'Suppliers',
      open: 0,
    }),
  });
  assert.equal(supRes.status, 201);
  const supplier = supRes.json.party;

  // 2. Full-screen Purchase with split payments (Cash + Bank), discount, tax, attachments, terms
  const purIdem = 'pur-idem-001';
  const purPayload = {
    type: 'Purchase',
    date: '2026-12-18',
    party: supplier.id,
    items: [
      {
        productId: phoneItem.id,
        name: phoneItem.name,
        qty: 2,
        unit: 'Piece',
        rate: 12000,
        taxMode: 'Without Tax',
        taxRate: 0,
        discount: 0,
        serialNumbers: ['IMEI111111111111111', 'IMEI222222222222222'],
        batch: 'B-DEC26',
        mrp: 16999,
        quality: 'Original',
        barcode: 'RN14-BLK',
      },
    ],
    discountTotal: 1000, // 24000 - 1000 = 23000
    payments: [
      { method: 'Cash', account: 'Cash', amount: 10000 },
      { method: 'UPI', account: 'Bank', amount: 5000 },
    ],
    stateOfSupply: 'Tamil Nadu',
    note: 'Dec stock lot',
    terms: '7 days warranty check',
    attachments: [
      {
        name: 'bill.txt',
        type: 'text/plain',
        size: 12,
        data: 'data:text/plain;base64,SGVsbG8=',
      },
    ],
    idempotencyKey: purIdem,
  };

  const pur1 = await req('/api/transactions', {
    method: 'POST',
    headers: { Cookie: cookie },
    body: JSON.stringify(purPayload),
  });
  assert.equal(pur1.status, 201);
  const purEntry = pur1.json.entry;
  assert.equal(purEntry.invoiceNo, 'BILL-0001');
  assert.equal(purEntry.amount, 23000);
  assert.equal(purEntry.receivedAmount, 15000);
  assert.equal(purEntry.balanceDue, 8000);
  assert.equal(purEntry.paymentType, 'Multiple');

  let st = pur1.json.state;
  assert.equal(st.products.find((p) => p.id === phoneItem.id).qty, 7); // 5 + 2
  assert.equal(st.accounts.Cash, -10000);
  assert.equal(st.accounts.Bank, -5000);
  assert.equal(st.parties.find((p) => p.id === supplier.id).balance, -8000); // You'll Give 8000

  // Duplicate save with same idempotencyKey must NOT duplicate stock or balances
  const purDup = await req('/api/transactions', {
    method: 'POST',
    headers: { Cookie: cookie },
    body: JSON.stringify(purPayload),
  });
  assert.equal(purDup.status, 201);
  assert.equal(purDup.json.entry.id, purEntry.id);
  st = purDup.json.state;
  assert.equal(st.products.find((p) => p.id === phoneItem.id).qty, 7);
  assert.equal(st.accounts.Cash, -10000);

  // 3. Sale with partial payment + IMEI + tax
  const saleRes = await req('/api/transactions', {
    method: 'POST',
    headers: { Cookie: cookie },
    body: JSON.stringify({
      type: 'Sale',
      date: '2026-12-18',
      party: customer.id,
      items: [
        {
          productId: phoneItem.id,
          name: phoneItem.name,
          qty: 2,
          unit: 'Piece',
          rate: 15000,
          taxMode: 'Without Tax',
          taxRate: 0,
          discount: 500,
          serialNumbers: ['IMEI111111111111111', 'IMEI222222222222222'],
        },
      ],
      receivedAmount: 20000,
      paymentMethod: 'Cash',
      idempotencyKey: 'sale-idem-001',
    }),
  });
  assert.equal(saleRes.status, 201);
  const saleEntry = saleRes.json.entry;
  assert.equal(saleEntry.invoiceNo, 'INV-0001');
  assert.equal(saleEntry.amount, 29500);
  assert.equal(saleEntry.balanceDue, 9500);
  st = saleRes.json.state;
  assert.equal(st.products.find((p) => p.id === phoneItem.id).qty, 5); // 7 - 2
  assert.equal(st.parties.find((p) => p.id === customer.id).balance, 9500); // You'll Get 9500
  assert.equal(st.accounts.Cash, 10000); // -10000 + 20000

  // 4. Sale Order does NOT change stock
  const soRes = await req('/api/transactions', {
    method: 'POST',
    headers: { Cookie: cookie },
    body: JSON.stringify({
      type: 'Sale Order',
      date: '2026-12-18',
      party: customer.id,
      items: [{ productId: phoneItem.id, name: phoneItem.name, qty: 1, rate: 15000 }],
      receivedAmount: 0,
    }),
  });
  assert.equal(soRes.status, 201);
  assert.equal(soRes.json.state.products.find((p) => p.id === phoneItem.id).qty, 5);

  // 5. Credit Note returns 1 phone to stock & lowers customer receivable
  const cnRes = await req('/api/transactions', {
    method: 'POST',
    headers: { Cookie: cookie },
    body: JSON.stringify({
      type: 'Credit Note',
      date: '2026-12-18',
      party: customer.id,
      items: [{ productId: phoneItem.id, name: phoneItem.name, qty: 1, rate: 14500 }],
      receivedAmount: 0,
    }),
  });
  assert.equal(cnRes.status, 201);
  st = cnRes.json.state;
  assert.equal(st.products.find((p) => p.id === phoneItem.id).qty, 6);
  assert.equal(st.parties.find((p) => p.id === customer.id).balance, -5000); // 9500 - 14500

  // 6. Edit Sale (change qty 2 -> 1, received 20000 -> 10000) reverses old stock & balances cleanly
  const editSaleRes = await req(`/api/transactions/${saleEntry.id}`, {
    method: 'PUT',
    headers: { Cookie: cookie },
    body: JSON.stringify({
      type: 'Sale',
      date: '2026-12-18',
      party: customer.id,
      items: [{ productId: phoneItem.id, name: phoneItem.name, qty: 1, rate: 15000 }],
      receivedAmount: 10000,
      paymentMethod: 'Cash',
    }),
  });
  assert.equal(editSaleRes.status, 200);
  st = editSaleRes.json.state;
  assert.equal(st.products.find((p) => p.id === phoneItem.id).qty, 7); // 6 + 2 (reversed) - 1 (new)
  assert.equal(st.accounts.Cash, 0); // 10000 - 20000 + 10000
  // Customer balance: old was -5000 (included +9500 from old sale). Reversed -9500 + new due +5000 = -9500
  assert.equal(st.parties.find((p) => p.id === customer.id).balance, -9500);

  // 7. Delete Credit Note reverses its stock (+1 -> -1) and customer balance (-14500 -> +14500)
  const delCn = await req(`/api/transactions/${cnRes.json.entry.id}`, {
    method: 'DELETE',
    headers: { Cookie: cookie },
  });
  assert.equal(delCn.status, 200);
  st = delCn.json.state;
  assert.equal(st.products.find((p) => p.id === phoneItem.id).qty, 6);
  assert.equal(st.parties.find((p) => p.id === customer.id).balance, 5000); // exact remaining due of 15000 - 10000

  // 8. Stock Adjustment with Decrease into negative stock + reason & date on zeroItem
  const adjRes = await req(`/api/products/${zeroItem.id}/adjust`, {
    method: 'POST',
    headers: { Cookie: cookie },
    body: JSON.stringify({
      type: 'Decrease',
      qty: 2,
      date: '2026-12-18',
      reason: 'Damaged pieces',
    }),
  });
  assert.equal(adjRes.status, 200);
  assert.equal(adjRes.json.product.qty, -2);
  const adjLog = adjRes.json.state.log.find((l) => l.id === zeroItem.id);
  assert.equal(adjLog.reason, 'Damaged pieces');
  assert.equal(adjLog.change, -2);

  // 9. Verify UI renders Home scrollable cards, fixed buttons, compact Items colors (green/red), Item Details, Sale/Purchase/Add Line Item pages
  const [appJs, billingJs, reportsJs, shopJs] = await Promise.all([
    fs.readFile(path.join(PUBLIC_DIR, 'app.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'billing.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'reports.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'shop.js'), 'utf8'),
  ]);
  const { doc, byId } = makeDomMock();
  const ctx = {
    document: doc,
    window: {},
    navigator: {},
    localStorage: { getItem: () => null, setItem: () => {} },
    panel: byId.get('panel'),
    dock: byId.get('dock'),
    drawer: byId.get('drawer'),
    modal: byId.get('modal'),
    form: byId.get('form'),
    fields: byId.get('fields'),
    fetch: (url, opts = {}) =>
      fetch(`${baseUrl}${url}`, {
        ...opts,
        headers: { ...(opts.headers || {}), Cookie: cookie },
      }),
    alert: (m) => {
      throw new Error('Unexpected alert: ' + m);
    },
    confirm: () => true,
    crypto,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Math,
    Date,
    JSON,
    Map,
    Set,
    Promise,
    Error,
    FormData,
    encodeURIComponent,
    setTimeout,
  };
  vm.createContext(ctx);
  vm.runInContext(appJs, ctx);
  vm.runInContext(billingJs, ctx);
  vm.runInContext(reportsJs, ctx);
  vm.runInContext(shopJs, ctx);
  await vm.runInContext('boot()', ctx);

  // Home Dashboard checks
  const homeHtml = byId.get('panel').innerHTML;
  assert.ok(homeHtml.includes('You’ll Get'));
  assert.ok(homeHtml.includes('You’ll Give'));
  assert.ok(homeHtml.includes('Total Sales'));
  assert.ok(homeHtml.includes('Total Purchases'));
  assert.ok(byId.get('dock').innerHTML.includes('Add Purchase'));
  assert.ok(byId.get('dock').innerHTML.includes('Add Sale'));

  // Transactions tab checks
  await vm.runInContext(`act('Transactions')`, ctx);
  const txHtml = byId.get('panel').innerHTML;
  assert.ok(txHtml.includes('INV-0001'));
  assert.ok(txHtml.includes('BILL-0001'));
  assert.ok(txHtml.includes('data-print-tx='));
  assert.ok(txHtml.includes('data-share-tx='));
  assert.ok(txHtml.includes('data-menu-tx='));

  // Items tab checks: green positive & red negative stock
  await vm.runInContext(`act('homeItems')`, ctx);
  const itemsHtml = byId.get('panel').innerHTML;
  assert.ok(itemsHtml.includes('stock-pos'));
  assert.ok(itemsHtml.includes('stock-neg'));

  // Item Details page checks
  await vm.runInContext(`selected = ${JSON.stringify(zeroItem.id)}; go('detail')`, ctx);
  assert.ok(byId.get('panel').innerHTML.includes('Damaged pieces'));
  assert.ok(byId.get('fabHost').innerHTML.includes('Adjust Stock'));

  // Dedicated Add Sale + Add Items full-screen pages
  await vm.runInContext(`act('Add Sale')`, ctx);
  assert.equal(vm.runInContext('screen', ctx), 'saleForm');
  assert.ok(byId.get('fabHost').innerHTML.includes('Save &amp; New'));
  await vm.runInContext(`startAddLineItem(-1)`, ctx);
  assert.equal(vm.runInContext('screen', ctx), 'addLineItem');
  assert.ok(byId.get('panel').innerHTML.includes('Add Serial / IMEI Number'));

  // Dedicated Add Purchase page
  await vm.runInContext(`act('Add Purchase')`, ctx);
  assert.equal(vm.runInContext('screen', ctx), 'purchaseForm');
  assert.ok(byId.get('panel').innerHTML.includes('Existing Balance'));
  assert.ok(byId.get('panel').innerHTML.includes('Multiple Payments'));

  // Party filter bottom sheet (Receivable / Payable / Party Groups / Clear / Apply / Close)
  await vm.runInContext(`act('openPartyFilter')`, ctx);
  const partySheet = byId.get('sheetHost').innerHTML;
  assert.ok(partySheet.includes('Receivable'));
  assert.ok(partySheet.includes('Payable'));
  assert.ok(partySheet.includes('Party Groups'));
  assert.ok(partySheet.includes('Wholesale'));
  assert.ok(partySheet.includes('General'));
  assert.ok(partySheet.includes('Clear'));
  assert.ok(partySheet.includes('Apply'));

  await vm.runInContext(`partyFilter = { receivable: true, payable: false, groups: ['Wholesale'] }; closeSheet(); go('All Parties')`, ctx);
  assert.ok(byId.get('panel').innerHTML.includes('Bismillah Retail Buyer'));
  assert.ok(!byId.get('panel').innerHTML.includes('Main Mobile Distributor'));

  // Transaction filter bottom sheet (Sale, Sale Order, Credit Note, Purchase, Purchase Order, Debit Note)
  await vm.runInContext(`act('openTxFilter')`, ctx);
  const txSheet = byId.get('sheetHost').innerHTML;
  for (const label of ['Sale', 'Sale Order', 'Credit Note', 'Purchase', 'Purchase Order', 'Debit Note', 'Clear', 'Apply']) {
    assert.ok(txSheet.includes(label), `Missing tx filter: ${label}`);
  }
  await vm.runInContext(`txFilterTypes = ['Sale Order']; closeSheet(); go('Transactions')`, ctx);
  assert.ok(byId.get('panel').innerHTML.includes('Sale Order'));
  assert.ok(!byId.get('panel').innerHTML.includes('BILL-0001'));

  // Print invoice builds #printArea cleanly
  await vm.runInContext(`printTransaction(state.entries.find(e => e.invoiceNo === 'INV-0001'))`, ctx);
  assert.ok(byId.get('printArea').innerHTML.includes('INV-0001'));
  assert.ok(byId.get('printArea').innerHTML.includes('Redmi Note 14'));
});
