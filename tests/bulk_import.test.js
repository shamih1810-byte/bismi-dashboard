import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as XLSX from 'xlsx';
import { createDb, runMigrations } from '../src/db.js';
import { createApp } from '../src/server.js';
import {
  analyzeInventoryImport,
  detectColumnMapping,
  executeInventoryImport,
} from '../src/import-service.js';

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
  ownerPassword: 'import-test-password',
  ownerPasswordHash: '',
  sessionSecret: 'import-test-secret-0123456789abcdef',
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

function buildXlsxBase64(aoaRows, bookType = 'xlsx', sheetName = 'Item Report') {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(aoaRows);
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  const buf = XLSX.write(wb, { type: 'buffer', bookType });
  return Buffer.from(buf).toString('base64');
}

test('import endpoints require admin auth and reject unsupported file types', async () => {
  for (const [method, endpoint] of [
    ['GET', '/api/products/import/template'],
    ['POST', '/api/products/import/parse'],
    ['POST', '/api/products/import/preview'],
    ['POST', '/api/products/import/commit'],
  ]) {
    const r = await fetch(`${baseUrl}${endpoint}`, {
      method,
      headers: method === 'POST' ? { 'Content-Type': 'application/json' } : {},
      body: method === 'POST' ? '{}' : undefined,
    });
    assert.equal(r.status, 401, `Expected 401 for ${method} ${endpoint}`);
  }

  const cookie = await loginCookie();
  const badExt = await fetch(`${baseUrl}/api/products/import/parse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      fileName: 'notes.txt',
      fileBase64: Buffer.from('hello world').toString('base64'),
    }),
  });
  assert.equal(badExt.status, 400);
});

test('downloadable Excel import template is valid .xlsx with no dummy records', async () => {
  const cookie = await loginCookie();
  const res = await fetch(`${baseUrl}/api/products/import/template`, {
    headers: { Cookie: cookie },
  });
  assert.equal(res.status, 200);
  assert.ok(
    res.headers
      .get('content-type')
      .includes('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  );
  const buf = Buffer.from(await res.arrayBuffer());
  assert.equal(buf.slice(0, 2).toString(), 'PK'); // ZIP / OOXML signature

  const wb = XLSX.read(buf, { type: 'buffer' });
  assert.deepEqual(wb.SheetNames, ['Items', 'Instructions']);
  const itemRows = XLSX.utils.sheet_to_json(wb.Sheets.Items, { header: 1 });
  assert.equal(itemRows.length, 1); // Header row only — zero fake records
  const detected = detectColumnMapping(itemRows[0]);
  assert.equal(detected['Item Name*'], 'name');
  assert.equal(detected['Sale Price'], 'sale');
  assert.equal(detected['Opening Stock Qty'], 'qty');
  assert.equal(detected['IMEI 1'], 'imei1');
});

test('official Vyapar .xlsx with top banner rows imports accurately without creating fake bills', async () => {
  const cookie = await loginCookie();

  // Official Vyapar Item Details Export layout with 2 title rows above column headers
  const vyaparBase64 = buildXlsxBase64([
    ['BISMILLAH MOBILES'],
    ['Item Details Report - Generated on 20/12/2026'],
    [],
    [
      'Item Name*',
      'Category',
      'Item code',
      'Barcode',
      'Sale price',
      'Purchase price',
      'Opening Stock Qty',
      'Unit',
      'Tax Rate',
      'Inclusive Of Tax',
      'HSN',
      'MRP',
      'IMEI 1',
      'IMEI 2',
      'Serial No',
    ],
    [
      'Redmi Note 13 5G',
      'Mobiles',
      'RN13-BLK',
      '8901112223334',
      '17999',
      '15800',
      '1',
      'Piece',
      '18%',
      'Inclusive',
      '85171300',
      '19999',
      '356789012345601',
      '356789012345602',
      'SN-RN13-01',
    ],
    [
      '20W PD Adapter',
      'Chargers',
      'PD20',
      '',
      '799',
      '420',
      '12',
      'Piece',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
    ],
  ]);

  const parseRes = await fetch(`${baseUrl}/api/products/import/parse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ fileName: 'vyapar-items-export.xlsx', fileBase64: vyaparBase64 }),
  });
  assert.equal(parseRes.status, 200);
  const parsed = await parseRes.json();
  assert.equal(parsed.headerRowIndex, 4);
  assert.equal(parsed.totalRows, 2);
  assert.equal(parsed.detectedMapping['Item Name*'], 'name');
  assert.equal(parsed.detectedMapping['Sale price'], 'sale');
  assert.equal(parsed.detectedMapping['Tax Rate'], 'gstRate');
  assert.equal(parsed.detectedMapping['Inclusive Of Tax'], 'taxMode');

  const prevRes = await fetch(`${baseUrl}/api/products/import/preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      rows: parsed.rows,
      mapping: parsed.detectedMapping,
      mode: 'skip',
    }),
  });
  assert.equal(prevRes.status, 200);
  const preview = await prevRes.json();
  assert.equal(preview.counts.valid, 2);
  assert.equal(preview.counts.invalid, 0);
  assert.equal(preview.counts.duplicate, 0);

  // Blank optional fields on row 2 must stay empty/0 (never invented!)
  assert.equal(preview.rows[1].parsed.hsn, '');
  assert.equal(preview.rows[1].parsed.gstRate, 0);

  const commitRes = await fetch(`${baseUrl}/api/products/import/commit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      fileName: parsed.fileName,
      rows: parsed.rows,
      mapping: parsed.detectedMapping,
      mode: 'skip',
    }),
  });
  assert.equal(commitRes.status, 201);
  const committed = await commitRes.json();
  assert.equal(committed.summary.imported, 2);
  assert.equal(committed.summary.serialsAdded, 1);

  // Zero fake sales or purchase transactions created
  const txCount = await db.query('SELECT COUNT(*)::int AS cnt FROM entries');
  assert.equal(Number(txCount.rows[0].cnt), 0);

  // Opening stock logs created cleanly
  const stockRes = await db.query(
    `SELECT product_name, type, change FROM stock_logs ORDER BY log_date ASC`
  );
  assert.ok(stockRes.rows.some((r) => r.product_name === 'Redmi Note 13 5G' && r.type === 'Opening stock' && Number(r.change) === 1));
  assert.ok(stockRes.rows.some((r) => r.product_name === '20W PD Adapter' && r.type === 'Opening stock' && Number(r.change) === 12));

  // Verify primary barcode + extra item code both resolve in barcode lookup!
  const bLookup = await (
    await fetch(`${baseUrl}/api/barcode/lookup?code=8901112223334`, { headers: { Cookie: cookie } })
  ).json();
  assert.equal(bLookup.found, true);
  assert.equal(bLookup.product.name, 'Redmi Note 13 5G');

  const skuLookup = await (
    await fetch(`${baseUrl}/api/barcode/lookup?code=RN13-BLK`, { headers: { Cookie: cookie } })
  ).json();
  assert.equal(skuLookup.found, true);
  assert.equal(skuLookup.product.name, 'Redmi Note 13 5G');

  // Verify IMEI 2 resolves via serialized unit lookup
  const imeiLookup = await (
    await fetch(`${baseUrl}/api/barcode/lookup?code=356789012345602`, { headers: { Cookie: cookie } })
  ).json();
  assert.equal(imeiLookup.found, true);
  assert.equal(imeiLookup.matchedBy, 'serialized');
});

test('CSV manual mapping, duplicate prevention, Skip Duplicates, Update Existing with overwrite confirmation, and .xls support', async () => {
  const cookie = await loginCookie();

  // 1. Test CSV with custom headers (manual mapping) + duplicates + invalid rows
  const csvContent = [
    'Title,Cat,Bar,Sell,Buy,Qty,GST,IMEI',
    '20W PD Adapter,Chargers,NEW-PD20,899,450,20,18,356789012345601', // Duplicate IMEI from previous test! -> Invalid
    '20W PD Adapter,Chargers,PD20,899,450,20,18,', // Matches existing '20W PD Adapter' by name & PD20
    'Type-C Cable,Cables,CAB-01,150,70,15,12,', // New valid item
    'Type-C Cable Duplicate Bar,Cables,CAB-01,160,80,5,12,', // Duplicate barcode CAB-01 inside file -> Invalid
    ',Cables,NO-NAME,100,50,1,5,', // Missing name -> Invalid
  ].join('\n');

  const parseCsvRes = await fetch(`${baseUrl}/api/products/import/parse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      fileName: 'custom-items.csv',
      fileBase64: Buffer.from(csvContent, 'utf8').toString('base64'),
    }),
  });
  assert.equal(parseCsvRes.status, 200);
  const parsedCsv = await parseCsvRes.json();

  // Explicit manual column mapping
  const manualMap = {
    Title: 'name',
    Cat: 'category',
    Bar: 'barcode',
    Sell: 'sale',
    Buy: 'cost',
    Qty: 'qty',
    GST: 'gstRate',
    IMEI: 'imei1',
  };

  const skipPrev = await (
    await fetch(`${baseUrl}/api/products/import/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ rows: parsedCsv.rows, mapping: manualMap, mode: 'skip' }),
    })
  ).json();

  assert.equal(skipPrev.counts.valid, 1); // Type-C Cable
  assert.equal(skipPrev.counts.duplicate, 1); // Existing 20W PD Adapter
  assert.equal(skipPrev.counts.invalid, 3); // Dup IMEI + Dup file barcode + Missing name

  // Update mode on '20W PD Adapter' (changes sale 799 -> 899, cost 420 -> 450, qty 12 -> 20)
  const updPrev = await (
    await fetch(`${baseUrl}/api/products/import/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ rows: parsedCsv.rows, mapping: manualMap, mode: 'update' }),
    })
  ).json();

  assert.equal(updPrev.counts.valid, 1);
  assert.equal(updPrev.counts.update, 1);
  assert.equal(updPrev.counts.invalid, 3);
  assert.equal(updPrev.requiresOverwriteConfirmation, true);

  // Without confirmOverwrite: true, commit MUST reject with 400
  const unconfirmedCommit = await fetch(`${baseUrl}/api/products/import/commit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      fileName: 'custom-items.csv',
      rows: parsedCsv.rows,
      mapping: manualMap,
      mode: 'update',
      confirmOverwrite: false,
    }),
  });
  assert.equal(unconfirmedCommit.status, 400);

  // With confirmOverwrite: true, updates existing and adds valid item atomically
  const confirmedCommit = await fetch(`${baseUrl}/api/products/import/commit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      fileName: 'custom-items.csv',
      rows: parsedCsv.rows,
      mapping: manualMap,
      mode: 'update',
      confirmOverwrite: true,
    }),
  });
  assert.equal(confirmedCommit.status, 201);
  const resBody = await confirmedCommit.json();
  assert.equal(resBody.summary.imported, 1);
  assert.equal(resBody.summary.updated, 1);
  assert.equal(resBody.summary.invalid, 3);

  const pdRow = await db.query(`SELECT sale, cost, qty FROM products WHERE name = '20W PD Adapter'`);
  assert.equal(Number(pdRow.rows[0].sale), 899);
  assert.equal(Number(pdRow.rows[0].cost), 450);
  assert.equal(Number(pdRow.rows[0].qty), 20);

  // Audit history recorded batch import
  const aud = await db.query(
    `SELECT action, details_json FROM audit_logs WHERE entity_type = 'inventory_import' ORDER BY id DESC LIMIT 1`
  );
  assert.equal(aud.rows[0].action, 'bulk_import');

  // 2. Test BIFF8 legacy .xls workbook support
  const xlsBase64 = buildXlsxBase64(
    [
      ['Item Name', 'Category', 'Barcode', 'Sale Price', 'Purchase Price', 'Qty'],
      ['Silicone Case', 'Cases', 'SC-009', '299', '90', '8'],
    ],
    'xls'
  );
  const xlsParse = await fetch(`${baseUrl}/api/products/import/parse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ fileName: 'legacy-vyapar.xls', fileBase64: xlsBase64 }),
  });
  assert.equal(xlsParse.status, 200);
  const xlsData = await xlsParse.json();
  assert.equal(xlsData.totalRows, 1);
  assert.equal(xlsData.detectedMapping['Item Name'], 'name');
});

test('atomic rollback prevents partial import on database failure', async () => {
  const beforeCount = (await db.query('SELECT COUNT(*)::int AS cnt FROM products')).rows[0].cnt;

  // Trigger a DB error inside tx on row 2 by injecting an excessively long code/bad state or wrapping db.withTransaction
  // Here we force a real runtime failure during executeInventoryImport's tx on the 2nd INSERT by temporarily mocking tx.query
  const origWithTx = db.withTransaction.bind(db);
  const failingDb = {
    query: (...args) => db.query(...args),
    withTransaction: (fn) =>
      origWithTx(async (tx) => {
        let inserts = 0;
        const wrappedTx = {
          query: async (sql, params) => {
            if (/INSERT INTO products/i.test(sql)) {
              inserts += 1;
              if (inserts === 2) {
                throw new Error('Simulated DB failure mid-batch');
              }
            }
            return tx.query(sql, params);
          },
        };
        return fn(wrappedTx);
      }),
  };

  await assert.rejects(
    () =>
      executeInventoryImport(failingDb, {
        rows: [
          { rowNumber: 2, raw: { Name: 'Rollback Item 1', Qty: '5' } },
          { rowNumber: 3, raw: { Name: 'Rollback Item 2', Qty: '5' } },
        ],
        mapping: { Name: 'name', Qty: 'qty' },
        mode: 'skip',
      }),
    /Simulated DB failure mid-batch/
  );

  const afterCount = (await db.query('SELECT COUNT(*)::int AS cnt FROM products')).rows[0].cnt;
  assert.equal(afterCount, beforeCount); // Zero partial rows left behind
});

test('UI VM renders Import Items entry point, column mapper, overwrite gate, and summary cleanly', async () => {
  const [appJs, scannerJs, warrantyJs, billingJs, reportsJs, importJs, shopJs] = await Promise.all([
    fs.readFile(path.join(PUBLIC_DIR, 'app.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'scanner.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'warranty.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'billing.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'reports.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'import.js'), 'utf8'),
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
    classList: { set: new Set(), toggle() {}, add() {}, remove() {} },
    showModal() { this.open = true; },
    close() { this.open = false; },
    addEventListener() {},
    setAttribute() {},
    focus() {},
  });

  const byId = new Map(
    ['topbarInner', 'mainWrap', 'fabHost', 'footerNote', 'panel', 'dock', 'drawer', 'modal', 'form', 'fields', 'modalActions', 'sheetHost', 'printArea']
      .map((id) => [id, makeEl(id)])
  );

  const ctx = {
    document: {
      body: makeEl('body'),
      visibilityState: 'visible',
      getElementById(id) {
        if (!byId.has(id)) byId.set(id, makeEl(id));
        return byId.get(id);
      },
      querySelectorAll: () => [],
      querySelector: () => null,
      addEventListener() {},
    },
    window: { addEventListener() {} },
    navigator: {},
    localStorage: { getItem: () => null, setItem: () => {} },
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
    FormData: function () { this.entries = () => []; },
    fetch: async () => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({}) }),
    alert: (m) => { throw new Error(`Unexpected alert: ${m}`); },
    confirm: () => true,
    setTimeout,
    Date,
    Intl,
    crypto,
    console,
  };
  ctx.window.document = ctx.document;
  vm.createContext(ctx);
  for (const s of [appJs, scannerJs, warrantyJs, billingJs, reportsJs, importJs, shopJs]) {
    vm.runInContext(s, ctx);
  }

  // Items page exposes Import Items button
  vm.runInContext(`
    authState = { checked: true, authenticated: true, username: 'owner' };
    dataState = { status: 'ready', error: '' };
    screen = 'items';
    render();
  `, ctx);
  assert.ok(byId.get('panel').innerHTML.includes('data-act="importItems"'));

  // Import preview with overwrite gate disables commit until confirmed
  vm.runInContext(`
    screen = 'importItems';
    importState = {
      step: 'preview',
      fileName: 'vyapar.xlsx',
      fileBase64: 'QQ==',
      sheetNames: ['Items'],
      selectedSheet: 'Items',
      headerRowIndex: 1,
      headers: ['Item Name', 'Sale price'],
      fields: [{ key: 'name', label: 'Item Name *' }, { key: 'sale', label: 'Sale Price' }],
      mapping: { 'Item Name': 'name', 'Sale price': 'sale' },
      mode: 'update',
      confirmOverwrite: false,
      totalRows: 1,
      sampleRows: [{ raw: { 'Item Name': 'Charger', 'Sale price': '300' } }],
      rows: [{ rowNumber: 2, raw: { 'Item Name': 'Charger', 'Sale price': '300' } }],
      preview: {
        mode: 'update',
        requiresOverwriteConfirmation: true,
        counts: { total: 1, valid: 0, update: 1, duplicate: 0, invalid: 0, overwriteCount: 1 },
        rows: [{
          rowNumber: 2,
          status: 'update',
          reasons: ['Will overwrite existing Sale price 250 -> 300'],
          parsed: { name: 'Charger', sale: 300, cost: 150, qty: 4, unit: 'Piece' }
        }]
      },
      previewFilter: 'all',
      result: null,
      error: '',
      progressText: ''
    };
    render();
  `, ctx);
  const importHtml = byId.get('panel').innerHTML;
  assert.ok(importHtml.includes('Download Excel Template (.xlsx)'));
  assert.ok(importHtml.includes('Column Mapping'));
  assert.ok(importHtml.includes('Explicit Confirmation Required'));
  assert.ok(importHtml.includes('id="impCommitBtn" disabled'));
});
