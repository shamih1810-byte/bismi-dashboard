import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createDb, runMigrations } from '../src/db.js';
import { createApp } from '../src/server.js';
import { generateInvoicePdfBuffer, sanitizeInvoiceFilename } from '../src/pdf-invoice.js';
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

function parseCMap(cmapText) {
  const map = new Map();
  const rangeArrRe = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*\[([^\]]+)\]/g;
  let m;
  while ((m = rangeArrRe.exec(cmapText)) !== null) {
    let code = parseInt(m[1], 16);
    const items = m[3].match(/<([0-9a-fA-F\s]+)>/g) || [];
    for (const item of items) {
      const hex = item.slice(1, -1).replace(/\s+/g, '');
      let str = '';
      for (let i = 0; i + 4 <= hex.length; i += 4) {
        const cp = parseInt(hex.slice(i, i + 4), 16);
        if (cp) str += String.fromCodePoint(cp);
      }
      map.set(code, str);
      code += 1;
    }
  }
  const bfCharRe = /beginbfchar([\s\S]*?)endbfchar/g;
  while ((m = bfCharRe.exec(cmapText)) !== null) {
    const pairRe = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g;
    let p;
    while ((p = pairRe.exec(m[1])) !== null) {
      const src = parseInt(p[1], 16);
      const cp = parseInt(p[2], 16);
      map.set(src, cp ? String.fromCodePoint(cp) : '');
    }
  }
  return map;
}

function extractPdfText(pdfBuffer) {
  const raw = pdfBuffer.toString('latin1');

  // Index indirect objects so we can locate font -> ToUnicode CMaps
  const objects = new Map();
  const objRe = /(\d+)\s+0\s+obj\b([\s\S]*?)endobj/g;
  let m;
  while ((m = objRe.exec(raw)) !== null) {
    objects.set(m[1], m[2]);
  }

  function inflateObjBody(body) {
    const sm = /stream\r?\n([\s\S]*?)\r?\nendstream/.exec(body);
    if (!sm) return '';
    try {
      return zlib.inflateSync(Buffer.from(sm[1], 'latin1')).toString('latin1');
    } catch {
      return sm[1];
    }
  }

  // Map font resource key (e.g. "F2") -> Unicode CMap
  const fontCMaps = new Map();
  const fontRefRe = /\/(F\d+)\s+(\d+)\s+0\s+R/g;
  while ((m = fontRefRe.exec(raw)) !== null) {
    const [, fontKey, fontObjId] = m;
    const fontBody = objects.get(fontObjId) || '';
    const uniMatch = /\/ToUnicode\s+(\d+)\s+0\s+R/.exec(fontBody);
    if (uniMatch) {
      const cmapBody = objects.get(uniMatch[1]) || '';
      const cmapText = inflateObjBody(cmapBody);
      if (cmapText) fontCMaps.set(fontKey, parseCMap(cmapText));
    }
  }

  let output = raw + '\n';
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  while ((m = streamRe.exec(raw)) !== null) {
    let inflated = m[1];
    try {
      inflated = zlib.inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1');
    } catch {
      // Uncompressed stream
    }
    output += inflated + '\n';

    let currentFont = null;
    const lines = inflated.split(/\r?\n/);
    for (const line of lines) {
      const fm = /\/(F\d+)\s+[\d.]+\s+Tf/.exec(line);
      if (fm) currentFont = fm[1];
      if (!line.includes('TJ') && !line.includes('Tj')) continue;

      const cmap = currentFont ? fontCMaps.get(currentFont) : null;
      const hexMatches = line.match(/<([0-9a-fA-F]+)>/g) || [];
      let lineText = '';
      for (const hm of hexMatches) {
        const hex = hm.slice(1, -1);
        if (cmap) {
          for (let i = 0; i + 4 <= hex.length; i += 4) {
            const gid = parseInt(hex.slice(i, i + 4), 16);
            lineText += cmap.get(gid) ?? '';
          }
        } else {
          lineText += Buffer.from(hex, 'hex').toString('latin1');
        }
      }
      if (lineText) output += lineText + '\n';
    }
  }
  return output;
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

test('sanitizeInvoiceFilename formats Bismillah-Mobiles-INV-* without duplicating prefix', () => {
  assert.equal(sanitizeInvoiceFilename({ invoiceNo: 'INV-0001' }), 'Bismillah-Mobiles-INV-0001.pdf');
  assert.equal(sanitizeInvoiceFilename({ invoiceNo: 'INV-2026-09' }), 'Bismillah-Mobiles-INV-2026-09.pdf');
  assert.equal(sanitizeInvoiceFilename({ invoiceNo: '0042' }), 'Bismillah-Mobiles-INV-0042.pdf');
  assert.equal(sanitizeInvoiceFilename({ invoiceNo: 'BM-0007' }), 'Bismillah-Mobiles-INV-BM-0007.pdf');
});

test('Unregistered shop issues RETAIL INVOICE with zero GST and does not apply 18% GST automatically', async () => {
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: TEST_CONFIG.ownerUsername,
      password: TEST_CONFIG.ownerPassword,
    }),
  });
  const cookie = loginRes.headers.get('set-cookie').split(';')[0];

  // Confirm defaults are official Bismillah Mobiles with unregistered GST & no invented GSTIN/address
  const initState = await (await fetch(`${baseUrl}/api/state`, { headers: { Cookie: cookie } })).json();
  assert.equal(initState.shop, 'BISMILLAH MOBILES');
  assert.equal(initState.phone, '+91 9486475357');
  assert.equal(initState.websiteUrl, 'https://bismillahmobiles.in/');
  assert.equal(initState.gstRegistered, false);
  assert.equal(initState.gstin, '');

  const prodRes = await fetch(`${baseUrl}/api/products`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      name: 'Back Case Cover',
      code: 'CASE-01',
      sale: 300,
      cost: 120,
      qty: 5,
      taxRate: 18,
    }),
  });
  const item = (await prodRes.json()).product;

  const saleRes = await fetch(`${baseUrl}/api/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      type: 'Sale',
      date: '2026-12-18',
      items: [{ productId: item.id, name: item.name, qty: 2, unit: 'Piece', rate: 300, taxRate: 18 }],
      receivedAmount: 600,
      paymentMethod: 'Cash',
    }),
  });
  assert.equal(saleRes.status, 201);
  const sale = (await saleRes.json()).entry;
  assert.equal(sale.gstRegistered, false);
  assert.equal(sale.taxTotal, 0);
  assert.equal(sale.amount, 600);

  const pdfRes = await fetch(`${baseUrl}/api/invoices/${sale.id}/pdf`, { headers: { Cookie: cookie } });
  assert.equal(pdfRes.status, 200);
  const pdfText = extractPdfText(Buffer.from(await pdfRes.arrayBuffer()));
  assert.ok(pdfText.includes('RETAIL INVOICE'), 'Unregistered shop must issue RETAIL INVOICE');
  assert.ok(!pdfText.includes('TAX INVOICE'), 'Unregistered shop must not issue TAX INVOICE');
  assert.ok(pdfText.includes('₹600.00'), 'PDF must render rupee symbol cleanly');
  assert.ok(pdfText.includes('https://bismillahmobiles.in/'));
  assert.ok(pdfText.includes('tel:+919486475357'));
});

test('GST TAX INVOICE supports multi-rate GST (18% excl & 5% incl), CGST/SGST vs IGST, PDF sharing & no text-only fallback', async () => {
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

  // Enabling gstRegistered without GSTIN must be rejected
  const badSet = await fetch(`${baseUrl}/api/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ gstRegistered: true, gstin: '' }),
  });
  assert.equal(badSet.status, 400);

  // Enable GST Registered with valid GSTIN & Tamil Nadu state
  const setRes = await fetch(`${baseUrl}/api/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      shop: 'BISMILLAH MOBILES',
      shopAddress: 'Main Bazaar Road, Salem',
      phone: '+91 9486475357',
      email: 'sales@bismillahmobiles.example',
      websiteUrl: 'https://bismillahmobiles.in/',
      gstRegistered: true,
      gstin: '33ABCDE1234F1Z5',
      defaultState: 'Tamil Nadu',
      warrantyInfo: '1 Year Manufacturer Warranty on Sealed Handsets.',
      signatureText: 'Proprietor',
      invoiceTerms: 'Goods once sold will not be taken back.',
      invoiceThankYou: 'Thank you for shopping with Bismillah Mobiles!',
    }),
  });
  assert.equal(setRes.status, 200);

  const prod1 = (
    await (
      await fetch(`${baseUrl}/api/products`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({
          name: 'OnePlus Nord CE 4',
          code: 'OPN-CE4',
          hsn: '8517',
          category: 'Mobiles',
          sale: 20000,
          cost: 17000,
          qty: 4,
          taxRate: 18,
        }),
      })
    ).json()
  ).product;

  const prod2 = (
    await (
      await fetch(`${baseUrl}/api/products`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({
          name: 'Type-C Cable',
          code: 'CAB-5P',
          hsn: '8544',
          category: 'Accessories',
          sale: 210,
          cost: 90,
          qty: 10,
          taxRate: 5,
          basis: 'With tax',
        }),
      })
    ).json()
  ).product;

  const customer = (
    await (
      await fetch(`${baseUrl}/api/parties`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({
          name: 'Faizal Ahmed',
          phone: '9876543210',
          address: '42 Five Roads, Salem',
          state: 'Tamil Nadu',
          gstin: '33PARTY1234F1Z2',
          open: 0,
        }),
      })
    ).json()
  ).party;

  // Multi-item intra-state sale:
  // Item 1 (18% Without Tax): 20000 - 1000 disc = 19000 taxable, tax = 3420, total = 22420
  // Item 2 (5% With Tax): 2 * 210 = 420 total, taxable = 420 / 1.05 = 400, tax = 20
  // Combined: taxable = 19400, tax = 3440 (CGST 1720 + SGST 1720), grand = 22840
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
          productId: prod1.id,
          name: prod1.name,
          hsn: '8517',
          qty: 1,
          unit: 'Piece',
          rate: 20000,
          taxMode: 'Without Tax',
          taxRate: 18,
          discount: 1000,
          description: '8GB RAM / 128GB Storage',
          serialNumbers: ['865432019876543'],
        },
        {
          productId: prod2.id,
          name: prod2.name,
          hsn: '8544',
          qty: 2,
          unit: 'Piece',
          rate: 210,
          taxMode: 'With Tax',
          taxRate: 5,
          discount: 0,
        },
      ],
      receivedAmount: 15000,
      paymentMethod: 'UPI',
      idempotencyKey: 'gst-multi-sale-1',
    }),
  });
  assert.equal(saleRes.status, 201);
  const saleEntry = (await saleRes.json()).entry;
  assert.equal(saleEntry.invoiceNo, 'INV-0002');
  assert.equal(saleEntry.gstRegistered, true);
  assert.equal(saleEntry.taxableTotal, 19400);
  assert.equal(saleEntry.taxTotal, 3440);
  assert.equal(saleEntry.cgstTotal, 1720);
  assert.equal(saleEntry.sgstTotal, 1720);
  assert.equal(saleEntry.igstTotal, 0);
  assert.equal(saleEntry.amount, 22840);
  assert.equal(saleEntry.balanceDue, 7840);
  assert.equal(saleEntry.gstSummary.length, 2);

  // Inter-state sale to Kerala uses IGST instead of CGST+SGST
  const igstSaleRes = await fetch(`${baseUrl}/api/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      type: 'Sale',
      date: '2026-12-18',
      party: customer.id,
      stateOfSupply: 'Kerala',
      items: [{ productId: prod1.id, qty: 1, rate: 10000, taxMode: 'Without Tax', taxRate: 18 }],
      receivedAmount: 11800,
      autoRoundOff: false,
    }),
  });
  assert.equal(igstSaleRes.status, 201);
  const igstSale = (await igstSaleRes.json()).entry;
  assert.equal(igstSale.igstTotal, 1800);
  assert.equal(igstSale.cgstTotal, 0);
  assert.equal(igstSale.sgstTotal, 0);

  // Unauthenticated access MUST be rejected (401)
  assert.equal((await fetch(`${baseUrl}/api/invoices/${saleEntry.id}`)).status, 401);
  assert.equal((await fetch(`${baseUrl}/api/invoices/${saleEntry.id}/pdf`)).status, 401);

  // Authenticated PDF fetch for multi-rate CGST/SGST sale
  const pdfRes = await fetch(`${baseUrl}/api/invoices/${saleEntry.id}/pdf?download=1`, {
    headers: { Cookie: cookie },
  });
  assert.equal(pdfRes.status, 200);
  assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
  assert.match(pdfRes.headers.get('cache-control') || '', /no-store/i);
  assert.match(pdfRes.headers.get('content-disposition') || '', /Bismillah-Mobiles-INV-0002\.pdf/);

  const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
  assert.equal(pdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');
  const textDump = extractPdfText(pdfBuf);
  for (const expected of [
    'BISMILLAH MOBILES',
    'TAX INVOICE',
    'Main Bazaar Road, Salem',
    '+91 9486475357',
    'https://bismillahmobiles.in/',
    '33ABCDE1234F1Z5',
    'INV-0002',
    'Faizal Ahmed',
    '9876543210',
    '42 Five Roads, Salem',
    '33PARTY1234F1Z2',
    'OnePlus Nord CE 4',
    '865432019876543',
    '8517',
    'Type-C Cable',
    '8544',
    '₹19,400.00',
    '₹1,720.00',
    '₹22,840.00',
    '₹15,000.00',
    '₹7,840.00',
    'Twenty Two Thousand Eight Hundred Forty',
    '1 Year Manufacturer Warranty',
    'Proprietor',
    'Page 1 of 1',
  ]) {
    assert.ok(textDump.includes(expected), `PDF missing expected text: ${expected}`);
  }

  // Client VM tests: Pre-prepared PDF WhatsApp share, filename without INV- duplication, manual fallback without text-only share
  const [appJs, billingJs, reportsJs, shopJs] = await Promise.all([
    fs.readFile(path.join(PUBLIC_DIR, 'app.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'billing.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'reports.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'shop.js'), 'utf8'),
  ]);
  assert.ok(!billingJs.includes('buildInvoiceShareText'), 'Old text-only share handler must be removed');

  const { doc, byId } = makeDomMock();
  const openedUrls = [];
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
    Blob,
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

  vm.runInContext(
    'window.__downloads = []; download = (name, data, type) => { window.__downloads.push({ name, type, size: data.size || data.length }); };',
    ctx
  );

  // 1. Sale Successful popup renders and pre-prepares the PDF file
  await vm.runInContext(
    `openSaleSuccessPopup(state.entries.find(e => e.invoiceNo === 'INV-0002'))`,
    ctx
  );
  // Allow background pre-fetch microtask/Promise to resolve
  await new Promise((r) => setTimeout(r, 150));

  const modalHtml = byId.get('fields').innerHTML;
  for (const label of [
    'Sale Successful',
    'INV-0002',
    'Faizal Ahmed',
    '9876543210',
    '22,840.00',
    'Preview Invoice',
    'Download PDF',
    'Share PDF via WhatsApp',
    'Open Customer Chat',
    'Print Invoice',
  ]) {
    assert.ok(modalHtml.includes(label), `Sale Successful popup missing: ${label}`);
  }

  // 2. Native Share via WhatsApp passes Bismillah-Mobiles-INV-0002.pdf directly without extra fetch delay
  const nativeRes = await vm.runInContext(
    `shareInvoiceViaWhatsApp(state.entries.find(e => e.invoiceNo === 'INV-0002'))`,
    ctx
  );
  assert.equal(nativeRes.method, 'native-file-share');
  assert.equal(sharedPayloads.length, 1);
  assert.equal(sharedPayloads[0].files[0].name, 'Bismillah-Mobiles-INV-0002.pdf');
  assert.equal(sharedPayloads[0].files[0].type, 'application/pdf');
  assert.equal(sharedPayloads[0].text, undefined, 'Must share PDF file, not plain-text bill summary');

  // 3. Unsupported device downloads PDF + opens manual instructions modal (never silently falls back to text-only wa.me)
  ctx.navigator.canShare = undefined;
  const fallbackRes = await vm.runInContext(
    `shareInvoiceViaWhatsApp(state.entries.find(e => e.invoiceNo === 'INV-0002'))`,
    ctx
  );
  assert.equal(fallbackRes.method, 'download-manual-attach');
  assert.equal(vm.runInContext('window.__downloads.length', ctx), 1);
  assert.equal(vm.runInContext('window.__downloads[0].name', ctx), 'Bismillah-Mobiles-INV-0002.pdf');
  assert.equal(openedUrls.length, 0, 'Should present manual attach instructions instead of auto text-only link');
  assert.ok(byId.get('fields').innerHTML.includes('Attach PDF in WhatsApp'));
  assert.ok(byId.get('fields').innerHTML.includes('Open Customer Chat'));

  // Clicking Open Customer Chat opens clean wa.me link without text dump
  vm.runInContext(`openCustomerWhatsAppChat(state.entries.find(e => e.invoiceNo === 'INV-0002'))`, ctx);
  assert.equal(openedUrls[0], 'https://wa.me/919876543210');
});

test('Multi-page PDF renders repeated table headers and Page X of Y numbering', async () => {
  const manyItems = Array.from({ length: 18 }, (_, i) => ({
    name: `Mobile Spare Part #${i + 1} with Long Wrapping Model Description`,
    hsn: '8517',
    qty: 1,
    unit: 'Piece',
    rate: 500,
    taxableAmount: 500,
    taxRate: 18,
    taxAmount: 90,
    discount: 0,
    total: 590,
    description: 'High quality replacement flex module & connector assembly',
    serialNumbers: [`IMEI100000000${i + 1}`],
  }));

  const pdfBuf = await generateInvoicePdfBuffer({
    entry: {
      id: 'multi-1',
      type: 'Sale',
      invoiceNo: 'INV-0100',
      date: '2026-12-18',
      entryTime: '02:15 PM',
      amount: 16520,
      subtotal: 14000,
      taxableTotal: 14000,
      cgstTotal: 1260,
      sgstTotal: 1260,
      igstTotal: 0,
      taxTotal: 2520,
      receivedAmount: 16520,
      balanceDue: 0,
      gstRegistered: true,
      gstSummary: [
        { taxRate: 18, taxableAmount: 14000, cgstRate: 9, cgstAmount: 1260, sgstRate: 9, sgstAmount: 1260, totalTax: 2520 },
      ],
    },
    items: manyItems,
    party: { name: 'Multi Page Customer', phone: '9876500000' },
    shopSettings: {
      shop: 'BISMILLAH MOBILES',
      phone: '+91 9486475357',
      websiteUrl: 'https://bismillahmobiles.in/',
      gstRegistered: true,
      gstin: '33ABCDE1234F1Z5',
      defaultState: 'Tamil Nadu',
    },
  });

  const text = extractPdfText(pdfBuf);
  assert.ok(text.includes('Page 1 of 2'), 'Multi-page PDF must show Page 1 of 2');
  assert.ok(text.includes('Page 2 of 2'), 'Multi-page PDF must show Page 2 of 2');
  assert.ok(text.includes('(Continued)'), 'Additional pages must show continuation header');
});

test('migrations 004 & 005 preserve legacy records and historical non-GST invoices', async () => {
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
  assert.deepEqual(applied, [
    '004_invoice_settings.sql',
    '005_gst_invoice_upgrade.sql',
    '006_barcode_warranty_reports.sql',
    '007_product_archiving.sql',
  ]);

  // Enable GST later in settings — historical non-GST sale must remain non-GST (RETAIL INVOICE)
  await migDb.query(
    `UPDATE store_settings SET gst_registered = TRUE, gstin = '33ABCDE1234F1Z5' WHERE id = 1`
  );
  const invData = await getInvoiceData(migDb, 'e-legacy');
  assert.equal(invData.entry.invoiceNo, 'INV-0099');
  assert.equal(invData.entry.customerPhone, '9123456780');
  assert.equal(invData.entry.gstRegistered, false);
  assert.equal(invData.shopSettings.shop, 'BISMILLAH MOBILES');
  assert.equal(invData.shopSettings.phone, '+91 9486475357');
  assert.equal(invData.shopSettings.websiteUrl, 'https://bismillahmobiles.in/');

  await migDb.close();
});
