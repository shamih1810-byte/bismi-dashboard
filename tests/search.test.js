import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createDb, runMigrations } from '../src/db.js';
import { createApp } from '../src/server.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_JS_PATH = path.resolve(__dirname, '..', 'public', 'app.js');

let db;
let server;
let baseUrl;

const TEST_CONFIG = {
  nodeEnv: 'test',
  isProd: false,
  port: 0,
  ownerUsername: 'owner',
  ownerPassword: 'search-test-password',
  ownerPasswordHash: '',
  sessionSecret: 'search-test-session-secret-0123456789',
  sessionDays: 7,
};

async function loadFrontendAppContext(initialProducts) {
  const source = await fs.readFile(APP_JS_PATH, 'utf8');
  const context = {
    panel: {},
    fields: {},
    form: {},
    modal: { close() {}, showModal() {} },
    window: {},
    fetch: async () => {
      throw new Error('fetch not expected in rows()');
    },
    alert: () => {},
    render: () => {},
    Number,
    String,
    Date,
    JSON,
    encodeURIComponent,
  };
  vm.createContext(context);
  vm.runInContext(source, context, { filename: 'public/app.js' });
  vm.runInContext('state.products = ' + JSON.stringify(initialProducts) + ';', context);
  return context;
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
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (db) {
    await db.close();
  }
});

test('Items search matches name, description, category, and code with case-insensitivity and trimming', async () => {
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: TEST_CONFIG.ownerUsername,
      password: TEST_CONFIG.ownerPassword,
    }),
  });
  assert.equal(loginRes.status, 200);
  const cookie = loginRes.headers.get('set-cookie').split(';')[0];

  const itemsToCreate = [
    {
      name: '1+2 Cable Devaji',
      code: 'DEV-102',
      category: 'Accessories',
      desc: 'Fast charging cable for Android phones',
      sale: 180,
      cost: 90,
      qty: 10,
    },
    {
      name: 'Plain Tempered Glass',
      code: 'TG-01',
      category: 'Protection',
      desc: '',
      sale: 120,
      cost: 40,
      qty: 5,
    },
    {
      name: 'USB-C Adapter',
      code: 'ADP-99',
      category: 'Chargers',
      desc: '',
      sale: 350,
      cost: 200,
      qty: 4,
    },
  ];

  for (const item of itemsToCreate) {
    const res = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify(item),
    });
    assert.equal(res.status, 201);
  }

  const stateRes = await fetch(`${baseUrl}/api/state`, {
    headers: { Cookie: cookie },
  });
  assert.equal(stateRes.status, 200);
  const { products } = await stateRes.json();
  assert.equal(products.length, 3);

  // Also include an edge-case in-memory item with missing/null desc to verify safety
  const ctx = await loadFrontendAppContext([
    ...products,
    { id: 'legacy-no-desc', name: 'Earphone Case', code: 'EC-1', category: 'Cases', sale: 50, cost: 20, qty: 2 },
  ]);

  const search = (q) => {
    const html = vm.runInContext(`query = ${JSON.stringify(q)}; rows()`, ctx);
    return {
      html,
      count: (html.match(/data-id="/g) || []).length,
    };
  };

  // Words appearing ONLY in description ("Android", "android", "  Android  ", "fast charg")
  for (const q of ['Android', 'android', '  Android  ', 'fast charg', '  FAST CHARG ']) {
    const res = search(q);
    assert.equal(res.count, 1, `Expected 1 match for "${q}"`);
    assert.ok(res.html.includes('1+2 Cable Devaji'), `Expected 1+2 Cable Devaji for "${q}"`);
  }

  // Partial word "charg" matches 1+2 Cable Devaji (description) and USB-C Adapter (category "Chargers")
  const chargRes = search('  charg ');
  assert.equal(chargRes.count, 2);
  assert.ok(chargRes.html.includes('1+2 Cable Devaji'));
  assert.ok(chargRes.html.includes('USB-C Adapter'));

  // Case-insensitive partial name match
  assert.equal(search('devaji').count, 1);
  assert.ok(search('devaji').html.includes('1+2 Cable Devaji'));

  // Word appearing in BOTH name and description ("cable") must show the item only once
  const cableRes = search('cable');
  assert.equal(cableRes.count, 1);
  assert.ok(cableRes.html.includes('1+2 Cable Devaji'));

  // Category & code matches
  assert.equal(search('accessories').count, 1);
  assert.equal(search('dev-102').count, 1);
  assert.ok(search('tg-01').html.includes('Plain Tempered Glass'));

  // Existing item with empty or missing description still matches by name
  assert.equal(search('glass').count, 1);
  assert.equal(search('earphone').count, 1);

  // Clearing search (empty or whitespace-only) shows all items again
  assert.equal(search('').count, 4);
  assert.equal(search('   ').count, 4);
});
