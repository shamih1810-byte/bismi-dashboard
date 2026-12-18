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
  ownerPassword: 'pwa-test-password',
  ownerPasswordHash: '',
  sessionSecret: 'pwa-test-secret-0123456789abcdef',
  sessionDays: 7,
};

function readPngDimensions(buf) {
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'Valid PNG signature');
  assert.equal(buf.subarray(12, 16).toString('ascii'), 'IHDR');
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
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

test('PWA manifest, 192x192 & 512x512 icons, no-store headers, and safe service worker', async () => {
  const manifestRes = await fetch(`${baseUrl}/manifest.webmanifest`);
  assert.equal(manifestRes.status, 200);
  assert.match(manifestRes.headers.get('content-type') || '', /application\/manifest\+json/i);
  const manifest = await manifestRes.json();
  assert.equal(manifest.name, 'Bismillah Mobiles');
  assert.equal(manifest.short_name, 'Bismillah Mobiles');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.some((i) => i.sizes === '192x192' && i.src === '/icons/icon-192.png'));
  assert.ok(manifest.icons.some((i) => i.sizes === '512x512' && i.src === '/icons/icon-512.png'));

  const icon192Res = await fetch(`${baseUrl}/icons/icon-192.png`);
  assert.equal(icon192Res.status, 200);
  assert.equal(icon192Res.headers.get('content-type'), 'image/png');
  assert.deepEqual(readPngDimensions(Buffer.from(await icon192Res.arrayBuffer())), {
    width: 192,
    height: 192,
  });

  const icon512Res = await fetch(`${baseUrl}/icons/icon-512.png`);
  assert.equal(icon512Res.status, 200);
  assert.equal(icon512Res.headers.get('content-type'), 'image/png');
  assert.deepEqual(readPngDimensions(Buffer.from(await icon512Res.arrayBuffer())), {
    width: 512,
    height: 512,
  });

  const htmlRes = await fetch(`${baseUrl}/`);
  assert.equal(htmlRes.status, 200);
  assert.match(htmlRes.headers.get('cache-control') || '', /no-store/i);
  const html = await htmlRes.text();
  assert.ok(html.includes('<link rel="manifest" href="/manifest.webmanifest">'));
  assert.ok(html.includes('<meta name="mobile-web-app-capable" content="yes">'));
  assert.ok(html.includes('<meta name="theme-color" content="#0d84e8">'));
  assert.ok(html.includes('<title>Bismillah Mobiles</title>'));

  const swRes = await fetch(`${baseUrl}/sw.js`);
  assert.equal(swRes.status, 200);
  const swText = await swRes.text();
  assert.ok(swText.includes("url.pathname.startsWith('/api/')"));
  assert.ok(swText.includes("request.mode === 'navigate'"));
  assert.ok(swText.includes("cache: 'no-store'"));

  const authMeRes = await fetch(`${baseUrl}/api/auth/me`);
  assert.match(authMeRes.headers.get('cache-control') || '', /no-store/i);

  // Confirm no placeholder= attributes remain in any frontend file
  const files = ['index.html', 'app.js', 'billing.js', 'reports.js', 'shop.js'];
  for (const f of files) {
    const src = await fs.readFile(path.join(PUBLIC_DIR, f), 'utf8');
    assert.ok(!/placeholder\s*=/i.test(src), `Found placeholder attribute in ${f}`);
  }
});

test('UI renders explicit loading, error+retry, honest empty states, and clears memory on logout', async () => {
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: TEST_CONFIG.ownerUsername,
      password: TEST_CONFIG.ownerPassword,
    }),
  });
  const cookie = loginRes.headers.get('set-cookie').split(';')[0];

  const [appJs, billingJs, reportsJs, shopJs] = await Promise.all([
    fs.readFile(path.join(PUBLIC_DIR, 'app.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'billing.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'reports.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'shop.js'), 'utf8'),
  ]);

  // 1. Simulate /api/state failure -> must show error + Retry without fake ₹ 0.00 totals
  {
    const { doc, byId } = makeDomMock();
    let seenLoadingHtml = '';
    const customFetch = async (url, opts = {}) => {
      if (url === '/api/state') {
        seenLoadingHtml = byId.get('panel').innerHTML;
        return new Response(JSON.stringify({ error: 'Database offline' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return fetch(`${baseUrl}${url}`, {
        ...opts,
        headers: { ...(opts.headers || {}), Cookie: cookie },
      });
    };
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
      fetch: customFetch,
      alert: () => {},
      confirm: () => true,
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

    assert.ok(seenLoadingHtml.includes('Loading store records…'));
    const errHtml = byId.get('panel').innerHTML;
    assert.ok(errHtml.includes('Could not load store data'));
    assert.ok(errHtml.includes('Database offline'));
    assert.ok(errHtml.includes('Retry'));
    assert.ok(!errHtml.includes('₹ 0.00'));
  }

  // 2. Real empty DB -> shows "No parties yet." + "Add party", "No items yet." + "Add item", and clears memory on logout
  {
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
      alert: () => {},
      confirm: () => true,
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

    assert.ok(byId.get('panel').innerHTML.includes('No parties yet.'));
    assert.ok(byId.get('panel').innerHTML.includes('Add party'));

    await vm.runInContext(`act('Items')`, ctx);
    assert.ok(byId.get('panel').innerHTML.includes('No items yet.'));
    assert.ok(byId.get('panel').innerHTML.includes('Add item'));

    await vm.runInContext(`act('logout')`, ctx);
    assert.equal(vm.runInContext('dataState.status', ctx), 'idle');
    assert.equal(vm.runInContext('state.products.length', ctx), 0);
    assert.ok(byId.get('panel').innerHTML.includes('Owner Sign In'));
  }
});
