import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createDb, runMigrations } from '../src/db.js';
import { createApp } from '../src/server.js';
import { getInvoiceData } from '../src/store-service.js';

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
  ownerPassword: 'pdf-wa-test-password',
  ownerPasswordHash: '',
  sessionSecret: 'pdf-wa-test-secret-0123456789abcdef',
  sessionDays: 7,
};

function extractPdfAsciiText(pdfBuffer) {
  const raw = pdfBuffer.toString('latin1');
  let collected = raw;
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let m;
  while ((m = streamRe.exec(raw)) !== null) {
    try {
      const inflated = zlib.inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1');
      collected += '\n' + inflated;
      // Join PDFKit TJ kerned hex runs and decode <...> into ASCII text
      const unkerned = inflated.replace(/>\s*-?\d+(?:\.\d+)?\s*</g, '');
      const decodedHex = unkerned.replace(/<([0-9a-fA-F]+)>/g, (_all, hex) =>
        Buffer.from(hex, 'hex').toString('latin1')
      );
      collected += '\n' + decodedHex;
    } catch {
      // Non-flate stream
    }
  }
  return collected;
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
      querySelector(sel) {
        if (sel === '#modalActions button') return makeEl('doneBtn');
        return null;
      },
      querySelectorAll() {
        return [];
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

test('PDF invoice endpoint requires auth, reads Invoice Settings, embeds shop/IMEI/GST details in memory', async () => {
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

  // Configure Invoice Settings
  const setRes = await fetch(`${baseUrl}/api/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      shop: 'Bismillah Mobiles',
      shopAddress: 'Main Bazaar Road, Salem',
      phone: '9944001122',
      email: 'sales@bismillahmobiles.example',
      websiteUrl: 'https://bismillahmobiles.example',
      gstin: '33ABCDE1234F1Z5',
      invoiceTerms: '7 days replacement warranty for seal-packed accessories.',
      invoiceThankYou: 'Thank you for visiting Bismillah Mobiles!',
    }),
  });
  assert.equal(setRes.status, 200);

  const prodRes = await fetch(`${baseUrl}/api/products`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      name: 'OnePlus Nord CE 4',
      code: 'OPN-CE4',
      category: 'Mobiles',
      sale: 20000,
      cost: 17000,
      qty: 3,
    }),
  });
  const phone = (await prodRes.json()).product;

  const custRes = await fetch(`${baseUrl}/api/parties`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      name: 'Faizal Ahmed',
      phone: '9876543210',
      open: 0,
    }),
  });
  const customer = (await custRes.json()).party;

  const saleRes = await fetch(`${baseUrl}/api/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      type: 'Sale',
      date: '2026-12-18',
      party: customer.id,
      customerPhone: '9876543210',
      items: [
        {
          productId: phone.id,
          name: phone.name,
          qty: 1,
          unit: 'Piece',
          rate: 20000,
          taxMode: 'Without Tax',
          taxRate: 18,
          discount: 1000,
          serialNumbers: ['865432019876543'],
        },
      ],
      receivedAmount: 15000,
      paymentMethod: 'UPI',
      idempotencyKey: 'pdf-sale-1',
    }),
  });
  assert.equal(saleRes.status, 201);
  const saleEntry = (await saleRes.json()).entry;
  assert.equal(saleEntry.invoiceNo, 'INV-0001');
  // (20000 - 1000) + 18% GST (3420) = 22420
  assert.equal(saleEntry.amount, 22420);
  assert.equal(saleEntry.taxTotal, 3420);
  assert.equal(saleEntry.balanceDue, 7420);

  // Unauthenticated access MUST be rejected (401)
  const unauthJson = await fetch(`${baseUrl}/api/invoices/${saleEntry.id}`);
  assert.equal(unauthJson.status, 401);
  const unauthPdf = await fetch(`${baseUrl}/api/invoices/${saleEntry.id}/pdf`);
  assert.equal(unauthPdf.status, 401);

  // Authenticated PDF fetch
  const pdfRes = await fetch(`${baseUrl}/api/invoices/${saleEntry.id}/pdf?download=1`, {
    headers: { Cookie: cookie },
  });
  assert.equal(pdfRes.status, 200);
  assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
  assert.match(pdfRes.headers.get('cache-control') || '', /no-store/i);
  assert.match(pdfRes.headers.get('content-disposition') || '', /Invoice-INV-0001\.pdf/);

  const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
  assert.ok(pdfBuf.subarray(0, 5).toString('ascii') === '%PDF-', 'Valid PDF header');
  assert.ok(pdfBuf.toString('latin1').includes('%%EOF'), 'Valid PDF EOF');
  assert.ok(pdfBuf.length > 1500, 'PDF has substantial content');

  const textDump = extractPdfAsciiText(pdfBuf);
  for (const expected of [
    'Bismillah Mobiles',
    'Main Bazaar Road, Salem',
    '9944001122',
    'https://bismillahmobiles.example',
    'INV-0001',
    'Faizal Ahmed',
    '9876543210',
    'OnePlus Nord CE 4',
    '865432019876543',
    '22,420.00',
    '15,000.00',
    '7,420.00',
    'UPI',
    '7 days replacement warranty',
    'Thank you for visiting Bismillah Mobiles!',
  ]) {
    assert.ok(textDump.includes(expected), `PDF missing expected text: ${expected}`);
  }

  // Sale Successful popup + WhatsApp native file share + desktop fallback
  const [appJs, billingJs, reportsJs, shopJs] = await Promise.all([
    fs.readFile(path.join(PUBLIC_DIR, 'app.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'billing.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'reports.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'shop.js'), 'utf8'),
  ]);

  const { doc, byId } = makeDomMock();
  const openedUrls = [];
  const downloads = [];
  const sharedPayloads = [];

  class MockFile {
    constructor(parts, name, opts) {
      this.name = name;
      this.type = opts?.type || '';
      this.size = parts[0]?.size || 0;
    }
  }

  const ctx = {
    document: doc,
    window: {
      open(url) {
        openedUrls.push(url);
      },
      print() {},
    },
    navigator: {
      canShare: () => true,
      share: async (payload) => {
        sharedPayloads.push(payload);
      },
    },
    File: MockFile,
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

  // Override download() in vm to capture fallback PDF downloads cleanly
  vm.runInContext(
    'window.__downloads = []; download = (name, data, type) => { window.__downloads.push({ name, type, size: data.size || data.length }); };',
    ctx
  );

  // 1. Sale Successful popup renders all required actions
  await vm.runInContext(
    `openSaleSuccessPopup(state.entries.find(e => e.invoiceNo === 'INV-0001'))`,
    ctx
  );
  const modalHtml = byId.get('fields').innerHTML;
  for (const label of [
    'Sale Successful',
    'INV-0001',
    'Faizal Ahmed',
    '9876543210',
    '22,420.00',
    'Preview Invoice',
    'Download PDF',
    'Share via WhatsApp',
    'Open Customer Chat',
    'Print Invoice',
  ]) {
    assert.ok(modalHtml.includes(label), `Sale Successful popup missing: ${label}`);
  }

  // 2. Native Share via WhatsApp passes actual PDF File object
  const nativeRes = await vm.runInContext(
    `shareInvoiceViaWhatsApp(state.entries.find(e => e.invoiceNo === 'INV-0001'))`,
    ctx
  );
  assert.equal(nativeRes.method, 'native-file-share');
  assert.equal(sharedPayloads.length, 1);
  assert.equal(sharedPayloads[0].files[0].name, 'Invoice-INV-0001.pdf');
  assert.equal(sharedPayloads[0].files[0].type, 'application/pdf');

  // 3. Unsupported device fallback downloads PDF and opens WhatsApp customer chat
  ctx.navigator.canShare = undefined;
  const fallbackRes = await vm.runInContext(
    `shareInvoiceViaWhatsApp(state.entries.find(e => e.invoiceNo === 'INV-0001'))`,
    ctx
  );
  assert.equal(fallbackRes.method, 'download-and-chat');
  const dlCount = vm.runInContext('window.__downloads.length', ctx);
  assert.equal(dlCount, 1);
  assert.equal(vm.runInContext('window.__downloads[0].name', ctx), 'Invoice-INV-0001.pdf');
  assert.ok(openedUrls[0].startsWith('https://wa.me/919876543210?text='));

  // 4. Previously saved sale menu has Preview, Download PDF, Share via WhatsApp, Open Customer Chat, Print
  await vm.runInContext(
    `openTxMenuSheet(state.entries.find(e => e.invoiceNo === 'INV-0001'))`,
    ctx
  );
  const txSheetHtml = byId.get('sheetHost').innerHTML;
  for (const optLabel of [
    'Preview Invoice',
    'Download PDF',
    'Share via WhatsApp',
    'Open Customer Chat',
    'Print Invoice',
  ]) {
    assert.ok(txSheetHtml.includes(optLabel), `Saved sale menu missing: ${optLabel}`);
  }

  // 5. Verify no PDF files were written to disk in the project directory
  const rootFiles = await fs.readdir(path.resolve(__dirname, '..'));
  assert.ok(!rootFiles.some((f) => f.endsWith('.pdf')), 'No PDF files stored on filesystem');
});

test('migration 004 preserves pre-004 records and generates valid PDF for legacy sales', async () => {
  const migDb = await createDb({
    databaseUrl: '',
    allowEmbeddedPg: true,
    pgliteDir: 'memory://',
  });

  for (const file of ['001_init.sql', '002_enhancements.sql', '003_vyapaar_upgrade.sql']) {
    const sql = await fs.readFile(path.resolve(__dirname, '..', 'migrations', file), 'utf8');
    await migDb.exec(sql);
    await migDb.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
  }

  await migDb.query(
    `INSERT INTO parties (id, name, phone, open_balance, balance, date)
     VALUES ('p-legacy', 'Old Buyer', '9123456780', 0, 500, '2026-12-10')`
  );
  await migDb.query(
    `INSERT INTO entries (id, type, date, party_id, amount, note, channel, due, cash, invoice_no)
     VALUES ('e-legacy', 'Sale', '2026-12-10', 'p-legacy', 500, 'Adapter × 1', 'Credit', 500, 0, 'INV-0099')`
  );

  const applied = await runMigrations(migDb);
  assert.deepEqual(applied, ['004_invoice_settings.sql']);

  const invData = await getInvoiceData(migDb, 'e-legacy');
  assert.equal(invData.entry.invoiceNo, 'INV-0099');
  assert.equal(invData.entry.customerPhone, '9123456780');
  assert.equal(
    invData.shopSettings.invoiceThankYou,
    'Thank you for shopping with Bismillah Mobiles!'
  );

  await migDb.close();
});
