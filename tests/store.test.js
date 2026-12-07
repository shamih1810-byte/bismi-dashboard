import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createDb, runMigrations } from '../src/db.js';
import { createApp } from '../src/server.js';

let db;
let server;
let baseUrl;

const TEST_CONFIG = {
  nodeEnv: 'test',
  isProd: false,
  port: 0,
  ownerUsername: 'owner',
  ownerPassword: 'test-owner-password-123',
  ownerPasswordHash: '',
  sessionSecret: 'test-session-secret-0123456789abcdef',
  sessionDays: 7,
};

async function request(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${baseUrl}${path}`, { ...options, headers });
  const text = await res.text();
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  return { status: res.status, headers: res.headers, text, json };
}

async function loginAsOwner() {
  const res = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      username: TEST_CONFIG.ownerUsername,
      password: TEST_CONFIG.ownerPassword,
    }),
  });
  assert.equal(res.status, 200);
  const rawCookie = res.headers.get('set-cookie');
  assert.ok(rawCookie, 'Expected session cookie');
  return rawCookie.split(';')[0];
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
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (db) {
    await db.close();
  }
});

test('private owner authentication protects all store endpoints', async () => {
  const health = await request('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.json.ok, true);

  const meAnon = await request('/api/auth/me');
  assert.equal(meAnon.status, 200);
  assert.equal(meAnon.json.authenticated, false);

  const unauthState = await request('/api/state');
  assert.equal(unauthState.status, 401);

  const unauthTx = await request('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({ type: 'Expense', amount: 10, channel: 'Cash', note: 'test' }),
  });
  assert.equal(unauthTx.status, 401);

  const badLogin = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username: 'owner', password: 'wrong' }),
  });
  assert.equal(badLogin.status, 401);

  const cookie = await loginAsOwner();
  const meAuth = await request('/api/auth/me', { headers: { Cookie: cookie } });
  assert.equal(meAuth.json.authenticated, true);
  assert.equal(meAuth.json.username, 'owner');

  const logout = await request('/api/auth/logout', {
    method: 'POST',
    headers: { Cookie: cookie },
  });
  assert.equal(logout.status, 200);

  const afterLogout = await request('/api/state', { headers: { Cookie: cookie } });
  assert.equal(afterLogout.status, 401);
});

test('full daily workflow: purchase 5 cables, sell 2 on credit, collect payment, record expense', async () => {
  const laptopCookie = await loginAsOwner();
  const phoneCookie = await loginAsOwner();

  // 1. Add item "USB Cable" and customer "Ameen"
  const prodRes = await request('/api/products', {
    method: 'POST',
    headers: { Cookie: laptopCookie },
    body: JSON.stringify({
      name: 'USB Cable',
      code: 'CBL-001',
      category: 'Accessories',
      desc: 'Type-C fast charging cable',
      sale: 100,
      cost: 50,
      qty: 0,
    }),
  });
  assert.equal(prodRes.status, 201);
  const cable = prodRes.json.product;

  const partyRes = await request('/api/parties', {
    method: 'POST',
    headers: { Cookie: laptopCookie },
    body: JSON.stringify({
      name: 'Ameen',
      phone: '9876543210',
      open: 0,
    }),
  });
  assert.equal(partyRes.status, 201);
  const customer = partyRes.json.party;

  // 2. Purchase 5 cables via Cash (5 * 50 = 250)
  const purchaseRes = await request('/api/transactions', {
    method: 'POST',
    headers: { Cookie: laptopCookie },
    body: JSON.stringify({
      type: 'Purchase',
      item: cable.id,
      qty: 5,
      rate: 50,
      channel: 'Cash',
      note: 'Wholesale stock',
      date: '2026-12-06',
    }),
  });
  assert.equal(purchaseRes.status, 201);
  let state = purchaseRes.json.state;
  assert.equal(state.products.find((p) => p.id === cable.id).qty, 5);
  assert.equal(state.accounts.Cash, -250);
  assert.equal(state.reports.totals.Purchase, 250);

  // 3. Sell 2 cables on Credit to Ameen (2 * 100 = 200)
  const saleRes = await request('/api/transactions', {
    method: 'POST',
    headers: { Cookie: phoneCookie },
    body: JSON.stringify({
      type: 'Sale',
      party: customer.id,
      item: cable.id,
      qty: 2,
      rate: 100,
      channel: 'Credit',
      note: 'Credit bill #1',
      date: '2026-12-06',
    }),
  });
  assert.equal(saleRes.status, 201);
  state = saleRes.json.state;
  assert.equal(state.products.find((p) => p.id === cable.id).qty, 3);
  assert.equal(state.parties.find((p) => p.id === customer.id).balance, 200);
  assert.equal(state.reports.youWillGet, 200);
  assert.equal(state.accounts.Cash, -250);

  // 4. Collect the payment of 200 in Cash from Ameen
  const payRes = await request('/api/transactions', {
    method: 'POST',
    headers: { Cookie: laptopCookie },
    body: JSON.stringify({
      type: 'Take Payment',
      party: customer.id,
      amount: 200,
      channel: 'Cash',
      note: 'Settled credit bill #1',
      date: '2026-12-06',
    }),
  });
  assert.equal(payRes.status, 201);
  state = payRes.json.state;
  assert.equal(state.parties.find((p) => p.id === customer.id).balance, 0);
  assert.equal(state.reports.youWillGet, 0);
  assert.equal(state.accounts.Cash, -50);
  assert.equal(state.reports.totals['Take Payment'], 200);

  // 5. Record an expense of 50 via Cash
  const expRes = await request('/api/transactions', {
    method: 'POST',
    headers: { Cookie: phoneCookie },
    body: JSON.stringify({
      type: 'Expense',
      amount: 50,
      channel: 'Cash',
      note: 'Shop tea and snacks',
      date: '2026-12-06',
    }),
  });
  assert.equal(expRes.status, 201);

  // 6. Verify from laptop session: 3 cables remain, customer balance clears, expense appears in reports
  const laptopStateRes = await request('/api/state', {
    headers: { Cookie: laptopCookie },
  });
  assert.equal(laptopStateRes.status, 200);
  const finalState = laptopStateRes.json;

  assert.equal(finalState.products.find((p) => p.id === cable.id).qty, 3);
  assert.equal(finalState.parties.find((p) => p.id === customer.id).balance, 0);
  assert.equal(finalState.accounts.Cash, -100);
  assert.equal(finalState.reports.totals.Sale, 200);
  assert.equal(finalState.reports.totals.Purchase, 250);
  assert.equal(finalState.reports.totals.Expense, 50);
  assert.equal(finalState.reports.inventoryValue, 150);
  assert.equal(finalState.reports.expenses.length, 1);
  assert.equal(finalState.reports.expenses[0].note, 'Shop tea and snacks');
  assert.equal(finalState.reports.expenses[0].amount, 50);

  // 7. Overselling is rejected atomically without mutating balances
  const oversell = await request('/api/transactions', {
    method: 'POST',
    headers: { Cookie: laptopCookie },
    body: JSON.stringify({
      type: 'Sale',
      party: customer.id,
      item: cable.id,
      qty: 10,
      rate: 100,
      channel: 'Credit',
      note: 'Too many',
      date: '2026-12-06',
    }),
  });
  assert.equal(oversell.status, 400);
  const afterFail = (await request('/api/state', { headers: { Cookie: laptopCookie } })).json;
  assert.equal(afterFail.products.find((p) => p.id === cable.id).qty, 3);
  assert.equal(afterFail.parties.find((p) => p.id === customer.id).balance, 0);
});

test('backup export preserves legacy format and restore imports records accurately', async () => {
  const cookie = await loginAsOwner();

  const backupRes = await request('/api/backup', {
    headers: { Cookie: cookie },
  });
  assert.equal(backupRes.status, 200);
  const exported = backupRes.json;

  assert.equal(typeof exported.shop, 'string');
  assert.ok(Array.isArray(exported.products));
  assert.ok(Array.isArray(exported.log));
  assert.ok(Array.isArray(exported.parties));
  assert.ok(Array.isArray(exported.entries));
  assert.equal(exported.products[0].name, 'USB Cable');
  assert.equal(exported.products[0].qty, 3);
  assert.equal(exported.accounts, undefined, 'Exported backup must match legacy JSON format');

  // Restore a legacy backup (e.g. from browser localStorage)
  const legacyBackup = {
    shop: 'Bismillah Mobiles Main',
    products: [
      {
        id: 'prod-1',
        name: 'Tempered Glass',
        code: 'TG-100',
        category: 'Protection',
        desc: '9D Glass',
        sale: 150,
        cost: 40,
        qty: 8,
      },
    ],
    log: [
      {
        id: 'prod-1',
        name: 'Tempered Glass',
        type: 'Opening stock',
        change: 10,
        date: 1733500000000,
      },
      {
        id: 'prod-1',
        name: 'Tempered Glass',
        type: 'Sale',
        change: -2,
        date: 1733503600000,
      },
    ],
    parties: [
      {
        id: 'party-1',
        name: 'Imran',
        phone: '9000011111',
        open: 100,
        date: '2026-12-01',
      },
    ],
    entries: [
      {
        type: 'Sale',
        date: '2026-12-02',
        party: 'party-1',
        amount: 300,
        note: 'Tempered Glass × 2',
        channel: 'Credit',
        due: 300,
        cash: 0,
      },
      {
        type: 'Expense',
        date: '2026-12-03',
        party: '',
        amount: 75,
        note: 'Shop rent advance',
        channel: 'Bank',
        due: 0,
        cash: -75,
      },
    ],
  };

  const restoreRes = await request('/api/restore', {
    method: 'POST',
    headers: { Cookie: cookie },
    body: JSON.stringify(legacyBackup),
  });
  assert.equal(restoreRes.status, 200);
  const restored = restoreRes.json.state;
  assert.equal(restored.shop, 'Bismillah Mobiles Main');
  assert.equal(restored.products[0].qty, 8);
  assert.equal(restored.parties[0].balance, 400); // 100 open + 300 due
  assert.equal(restored.accounts.Bank, -75);
  assert.equal(restored.reports.totals.Expense, 75);
});
