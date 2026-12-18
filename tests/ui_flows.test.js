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
  ownerPassword: 'ui-flow-test-password',
  ownerPasswordHash: '',
  sessionSecret: 'ui-flow-test-secret-0123456789abcdef',
  sessionDays: 7,
};

function makeDomMock() {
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

  const doc = {
    body: makeEl('body'),
    visibilityState: 'visible',
    getElementById(id) {
      if (!byId.has(id)) byId.set(id, makeEl(id));
      return byId.get(id);
    },
    addEventListener() {},
  };

  return { doc, byId };
}

async function createUiRuntime(cookie) {
  const [appJs, billingJs, reportsJs, shopJs] = await Promise.all([
    fs.readFile(path.join(PUBLIC_DIR, 'app.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'billing.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'reports.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'shop.js'), 'utf8'),
  ]);

  const { doc, byId } = makeDomMock();
  const wrappedFetch = (url, opts = {}) =>
    fetch(`${baseUrl}${url}`, {
      ...opts,
      headers: { ...(opts.headers || {}), Cookie: cookie },
    });

  const context = {
    document: doc,
    window: {},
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
    fetch: wrappedFetch,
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

  vm.createContext(context);
  vm.runInContext(appJs, context, { filename: 'public/app.js' });
  vm.runInContext(billingJs, context, { filename: 'public/billing.js' });
  vm.runInContext(reportsJs, context, { filename: 'public/reports.js' });
  vm.runInContext(shopJs, context, { filename: 'public/shop.js' });
  await vm.runInContext('boot()', context);

  return { context, byId };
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

test('fresh DB has no screenshot names or sample amounts', async () => {
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: TEST_CONFIG.ownerUsername,
      password: TEST_CONFIG.ownerPassword,
    }),
  });
  const cookie = loginRes.headers.get('set-cookie').split(';')[0];
  const stateRes = await fetch(`${baseUrl}/api/state`, { headers: { Cookie: cookie } });
  const state = await stateRes.json();

  assert.equal(state.shop, 'BISMILLAH MOBILES');
  assert.equal(state.email, '');
  assert.equal(state.phone, '+91 9486475357');
  assert.equal(state.websiteUrl, 'https://bismillahmobiles.in/');
  assert.equal(state.gstin, '');
  assert.equal(state.shopAddress, '');
  assert.equal(state.products.length, 0);
  assert.equal(state.parties.length, 0);
  assert.equal(state.entries.length, 0);
  const serialized = JSON.stringify(state);
  assert.ok(!serialized.includes('Punarnava'));
  assert.ok(!serialized.includes('Muruganandham'));
  assert.ok(!serialized.includes('rajeeahamed.786@gmail.com'));
});

test('drawer-to-ledger, description-only search, and sale+expense updating dashboard and reports', async () => {
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: TEST_CONFIG.ownerUsername,
      password: TEST_CONFIG.ownerPassword,
    }),
  });
  const cookie = loginRes.headers.get('set-cookie').split(';')[0];
  const todayStr = new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);

  // Create settings, 1+2 Cable Devaji, older item without desc, and a party
  await fetch(`${baseUrl}/api/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      shop: 'Bismillah Mobiles',
      email: 'store@bismillah.test',
      phone: '9000000001',
    }),
  });

  const prodRes = await fetch(`${baseUrl}/api/products`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      name: '1+2 Cable Devaji',
      code: '38691234',
      category: 'Cables',
      desc: 'Fast charging cable for Android phones',
      sale: 100,
      cost: 50,
      qty: 5,
    }),
  });
  const cable = (await prodRes.json()).product;

  await fetch(`${baseUrl}/api/products`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      name: 'Older Charger',
      code: '',
      category: '',
      desc: '',
      sale: 200,
      cost: 0,
      qty: 2,
    }),
  });

  const partyRes = await fetch(`${baseUrl}/api/parties`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      name: 'Karthik Mobiles',
      phone: '9876501234',
      open: 0,
      date: todayStr,
    }),
  });
  const party = (await partyRes.json()).party;

  // Record a sale (₹100, cost ₹50) and an expense (₹30)
  const saleRes = await fetch(`${baseUrl}/api/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      type: 'Sale',
      party: party.id,
      item: cable.id,
      qty: 1,
      rate: 100,
      channel: 'Credit',
      note: 'Cable sale',
      date: todayStr,
    }),
  });
  assert.equal(saleRes.status, 201);

  // Also record a sale of the item with cost 0 so unitCost is null ("Cost unavailable")
  const allState = await (await fetch(`${baseUrl}/api/state`, { headers: { Cookie: cookie } })).json();
  const olderProd = allState.products.find((p) => p.name === 'Older Charger');
  const legacySaleRes = await fetch(`${baseUrl}/api/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      type: 'Sale',
      party: party.id,
      item: olderProd.id,
      qty: 1,
      rate: 200,
      channel: 'Cash',
      note: 'Legacy sale without cost',
      date: todayStr,
    }),
  });
  assert.equal(legacySaleRes.status, 201);

  const expRes = await fetch(`${baseUrl}/api/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      type: 'Expense',
      amount: 30,
      channel: 'Cash',
      note: 'Courier charges',
      date: todayStr,
    }),
  });
  assert.equal(expRes.status, 201);

  // Boot the real frontend scripts against this backend
  const { context, byId } = await createUiRuntime(cookie);

  // 1. Drawer-to-ledger flow
  await vm.runInContext(`act('menu')`, context);
  assert.equal(byId.get('drawer').open, true);
  assert.ok(byId.get('drawer').innerHTML.includes('BISMILLAH MOBILES'));
  assert.ok(byId.get('drawer').innerHTML.includes('store@bismillah.test'));
  assert.ok(byId.get('drawer').innerHTML.includes('Party Details'));
  assert.ok(byId.get('drawer').innerHTML.includes('Loyalty Points'));
  assert.ok(byId.get('drawer').innerHTML.includes('Vyapar Network'));
  assert.ok(byId.get('drawer').innerHTML.includes('data-act="Add Expense"'));

  // Toggle Parties collapsed & expanded in-place without closing drawer
  await vm.runInContext(`act('toggleDrawer:Parties')`, context);
  assert.equal(byId.get('drawer').open, true);
  assert.ok(!byId.get('drawer').innerHTML.includes('Party Details'));
  await vm.runInContext(`act('toggleDrawer:Parties')`, context);
  assert.equal(byId.get('drawer').open, true);
  assert.ok(byId.get('drawer').innerHTML.includes('Party Details'));

  // Open All Parties via Party Details
  await vm.runInContext(`act('All Parties')`, context);
  assert.equal(byId.get('drawer').open, false);
  assert.equal(vm.runInContext('screen', context), 'All Parties');
  assert.ok(byId.get('panel').innerHTML.includes('Karthik Mobiles'));
  assert.ok(byId.get('panel').innerHTML.includes('You’ll Get'));
  assert.ok(byId.get('fabHost').innerHTML.includes('New Party'));

  // Open Karthik Mobiles ledger
  await vm.runInContext(`partyId = ${JSON.stringify(party.id)}; go('party')`, context);
  assert.ok(byId.get('topbarInner').innerHTML.includes('Karthik Mobiles'));
  assert.ok(byId.get('panel').innerHTML.includes('Cable sale'));

  // 2. Items screen + description-only search ("android")
  await vm.runInContext(`act('Items')`, context);
  assert.equal(vm.runInContext('screen', context), 'items');
  assert.ok(byId.get('panel').innerHTML.includes('PRODUCT'));
  assert.ok(byId.get('panel').innerHTML.includes('SERVICE'));
  assert.ok(byId.get('panel').innerHTML.includes('CATEGORIES'));
  assert.ok(byId.get('panel').innerHTML.includes('UNIT'));
  assert.ok(byId.get('panel').innerHTML.includes('38691234'));

  const androidHtml = vm.runInContext(`query = 'android'; rows()`, context);
  assert.equal((androidHtml.match(/data-id="/g) || []).length, 1);
  assert.ok(androidHtml.includes('1+2 Cable Devaji'));

  // 3. Expense "+" button opens Expense modal directly
  await vm.runInContext(`act('Add Expense')`, context);
  assert.equal(byId.get('modal').open, true);
  assert.ok(byId.get('fields').innerHTML.includes('Expense category or description'));
  byId.get('modal').close();

  // 4. Business Dashboard reflects Sale (₹300), Expense (₹30), Cash (₹170), Receivable (₹100) & handles zero prior month without misleading %
  await vm.runInContext(`act('Business Dashboard')`, context);
  const dashHtml = byId.get('panel').innerHTML;
  assert.ok(dashHtml.includes('See Reports'));
  assert.ok(dashHtml.includes('300.00'));
  assert.ok(dashHtml.includes('30.00'));
  assert.ok(dashHtml.includes('170.00'));
  assert.ok(dashHtml.includes('100.00'));
  assert.ok(dashHtml.includes('no prior month sales'));
  assert.ok(!dashHtml.includes('Infinity%'));
  assert.ok(dashHtml.includes('<svg class="chart-svg"'));
  assert.ok(dashHtml.includes('stroke-dasharray="5,4"'));

  // 5. Reports screen & every report opens with real data + "Cost unavailable"
  await vm.runInContext(`act('Reports')`, context);
  const repListHtml = byId.get('panel').innerHTML;
  const repListText = repListHtml.replace(/&amp;/g, '&');
  for (const label of [
    'Sale Report',
    'Purchase Report',
    'Day Book',
    'All Transactions',
    'Bill Wise Profit',
    'Profit & Loss',
    'Cashflow',
    'Balance Sheet',
    'Party Statement',
    'Party Wise Profit & Loss',
    'All Parties Report',
    'Party Report by Items',
    'Sale/Purchase by Party',
  ]) {
    assert.ok(repListText.includes(label), `Missing report: ${label}`);
  }
  assert.ok(repListHtml.includes('DISMISS'));
  assert.ok(repListHtml.includes('WATCH NOW'));

  // Dismiss tutorial persists
  await vm.runInContext(`act('dismissTutorial')`, context);
  assert.ok(!byId.get('panel').innerHTML.includes('Boost Business Growth with Reports'));

  // Verify every report opens without error and Bill Wise Profit shows "Cost unavailable" for missing cost sale
  for (const key of [
    'sale-report',
    'purchase-report',
    'day-book',
    'all-transactions',
    'bill-wise-profit',
    'profit-loss',
    'cashflow',
    'balance-sheet',
    'party-statement',
    'party-wise-profit',
    'all-parties-report',
    'party-by-items',
    'sale-purchase-by-party',
  ]) {
    await vm.runInContext(`reportKey = ${JSON.stringify(key)}; go('reportDetail')`, context);
    const detailHtml = byId.get('panel').innerHTML;
    assert.ok(detailHtml.includes('Export CSV'), `Report ${key} failed to render`);
    if (key === 'bill-wise-profit' || key === 'profit-loss' || key === 'party-wise-profit') {
      assert.ok(detailHtml.includes('Cost unavailable'), `Report ${key} missing Cost unavailable notice`);
    }
    if (key === 'profit-loss') {
      assert.ok(detailHtml.includes('Courier charges'));
    }
  }
});
