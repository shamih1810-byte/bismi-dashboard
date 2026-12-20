import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

async function createNavVmContext() {
  const [appJs, scannerJs, warrantyJs, billingJs, reportsJs, importJs, shopJs] = await Promise.all([
    fs.readFile(path.join(PUBLIC_DIR, 'app.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'scanner.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'warranty.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'billing.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'reports.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'import.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'shop.js'), 'utf8'),
  ]);

  const byId = new Map();
  const makeEl = (id = '') => {
    const listeners = new Map();
    const el = {
      id,
      innerHTML: '',
      textContent: '',
      value: '',
      checked: false,
      hidden: false,
      open: false,
      disabled: false,
      style: {},
      dataset: {},
      elements: {},
      className: '',
      _listeners: listeners,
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
        if (this.open) {
          throw new Error("InvalidStateError: dialog is already open");
        }
        this.open = true;
      },
      close() {
        const wasOpen = this.open;
        this.open = false;
        if (wasOpen) {
          const list = listeners.get('close') || [];
          listeners.set('close', []);
          for (const entry of list) entry.fn({});
        }
      },
      addEventListener(evt, fn, opts) {
        if (!listeners.has(evt)) listeners.set(evt, []);
        listeners.get(evt).push({ fn, once: Boolean(opts?.once) });
      },
      getBoundingClientRect() {
        return { right: 300, left: 0, top: 0, bottom: 800 };
      },
      setAttribute() {},
      focus() {},
      closest() {
        return null;
      },
    };
    return el;
  };

  for (const id of [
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
    'confirmDialog',
    'confirmFields',
    'confirmActions',
  ]) {
    byId.set(id, makeEl(id));
  }

  // Real browser-like History stack + asynchronous popstate queue
  const historyEntries = [{ state: null }];
  let historyIdx = 0;
  const popListeners = [];
  let currentScrollY = 0;

  const flushPopstate = () => {
    const st = historyEntries[historyIdx]?.state || null;
    for (const fn of popListeners) fn({ state: st });
  };

  const mockHistory = {
    get length() {
      return historyEntries.length;
    },
    get state() {
      return historyEntries[historyIdx]?.state || null;
    },
    replaceState(st) {
      historyEntries[historyIdx] = { state: st };
    },
    pushState(st) {
      historyEntries.splice(historyIdx + 1);
      historyEntries.push({ state: st });
      historyIdx = historyEntries.length - 1;
    },
    back() {
      if (historyIdx > 0) {
        historyIdx -= 1;
        flushPopstate();
      }
    },
    go(delta) {
      const next = Math.max(0, Math.min(historyEntries.length - 1, historyIdx + delta));
      if (next !== historyIdx) {
        historyIdx = next;
        flushPopstate();
      }
    },
  };

  const ctx = {
    document: {
      body: makeEl('body'),
      visibilityState: 'visible',
      getElementById(id) {
        if (!byId.has(id)) byId.set(id, makeEl(id));
        if (id === 'sheetBackdrop') {
          const sh = byId.get('sheetHost');
          return sh && sh.innerHTML ? byId.get('sheetBackdrop') : null;
        }
        return byId.get(id);
      },
      querySelectorAll() {
        return [];
      },
      querySelector(sel) {
        if (sel === '#modalActions button') return makeEl('modalCloseBtn');
        return null;
      },
      addEventListener() {},
    },
    window: {
      scrollY: 0,
      scrollTo(_x, y) {
        currentScrollY = Number(y || 0);
        this.scrollY = currentScrollY;
      },
      requestAnimationFrame(cb) {
        cb();
      },
      history: mockHistory,
      addEventListener(evt, fn) {
        if (evt === 'popstate') popListeners.push(fn);
      },
    },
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
    FormData: function () {
      const list = [...(this._entries || [])];
      return { entries: () => list };
    },
    fetch: async () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      text: async () => JSON.stringify({ authenticated: false }),
      json: async () => ({ authenticated: false }),
    }),
    alert(m) {
      throw new Error(`Unexpected alert: ${m}`);
    },
    confirm: () => true,
    queueMicrotask,
    setTimeout,
    clearTimeout,
    Date,
    Intl,
    crypto,
    console,
  };
  ctx.window.document = ctx.document;
  vm.createContext(ctx);
  for (const code of [appJs, scannerJs, warrantyJs, billingJs, reportsJs, importJs, shopJs]) {
    vm.runInContext(code, ctx);
  }
  await new Promise((r) => setTimeout(r, 10));

  vm.runInContext(
    `
    authState = { checked: true, authenticated: true, username: 'owner' };
    dataState = { status: 'ready', error: '' };
    state.parties = [
      { id: 'pt1', name: 'Arjun', phone: '9876543210', open: 500, group: 'Retail', date: '2026-12-10' }
    ];
    state.products = [
      { id: 'pr1', name: 'Fast Cable', code: 'FC1', category: 'Cables', sale: 200, cost: 100, qty: 8, unit: 'Piece', archived: false }
    ];
    state.entries = [
      { id: 'en1', type: 'Sale', invoiceNo: 'INV-1', date: '2026-12-15', party: 'pt1', amount: 200, receivedAmount: 200, balanceDue: 0, items: [{ productId: 'pr1', name: 'Fast Cable', qty: 1, rate: 200, total: 200 }] }
    ];
    initBrowserHistory();
    render();
    `,
    ctx
  );

  return {
    ctx,
    byId,
    mockHistory,
    getScrollY: () => currentScrollY,
    triggerPopBack: () => mockHistory.back(),
  };
}

test('multi-step back navigation preserves previous search, filters, tab, scroll, and sensible direct fallback', async () => {
  const { ctx, byId, getScrollY, triggerPopBack } = await createNavVmContext();

  // 1. Walk: Parties -> Business Dashboard -> Reports -> reportDetail
  vm.runInContext(`
    page('Business Dashboard');
    page('Reports');
    reportKey = 'saleReport';
    go('reportDetail');
  `, ctx);
  assert.equal(vm.runInContext('screen', ctx), 'reportDetail');

  // Press Android Back 3 times -> Reports -> Business Dashboard -> Parties
  triggerPopBack();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(vm.runInContext('screen', ctx), 'Reports');

  triggerPopBack();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(vm.runInContext('screen', ctx), 'Business Dashboard');

  triggerPopBack();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(vm.runInContext('screen', ctx), 'Parties');

  // 2. Preserve search query, filter, tab, and scroll position on All Parties -> Party Details -> Back
  vm.runInContext(`
    page('All Parties');
    filter = 'Arjun';
    partyFilter = { receivable: true, payable: false, groups: ['Retail'] };
    window.scrollTo(0, 420);
    partyId = 'pt1';
    backTarget = 'All Parties';
    go('party');
  `, ctx);
  assert.equal(vm.runInContext('screen', ctx), 'party');

  await vm.runInContext(`handleBackAction()`, ctx);
  assert.equal(vm.runInContext('screen', ctx), 'All Parties');
  assert.equal(vm.runInContext('filter', ctx), 'Arjun');
  assert.equal(vm.runInContext('partyFilter.receivable', ctx), true);
  assert.equal(getScrollY(), 420);

  // 3. Preserve Items tab/filter/query/scroll across Item Details -> Back
  vm.runInContext(`
    page('Items');
    itemTab = 'PRODUCT';
    itemStockFilter = 'pos';
    query = 'cable';
    window.scrollTo(0, 315);
    selected = 'pr1';
    go('detail');
  `, ctx);
  await vm.runInContext(`handleBackAction()`, ctx);
  assert.equal(vm.runInContext('screen', ctx), 'items');
  assert.equal(vm.runInContext('query', ctx), 'cable');
  assert.equal(vm.runInContext('itemStockFilter', ctx), 'pos');
  assert.equal(getScrollY(), 315);

  // 4. Direct fallback without navStack history never blank-screens
  vm.runInContext(`navStack = []; screen = 'reportDetail'; reportKey = 'saleReport';`, ctx);
  await vm.runInContext(`handleBackAction()`, ctx);
  assert.equal(vm.runInContext('screen', ctx), 'Reports');
});

test('Android back closes bottom sheet -> modal/scanner camera -> drawer -> page in exact priority without history drift', async () => {
  const { ctx, byId, triggerPopBack } = await createNavVmContext();

  let trackStopped = false;
  vm.runInContext(`
    page('Items');
    openDrawerNav();
  `, ctx);
  assert.equal(byId.get('drawer').open, true);

  // Close drawer via Android Back
  triggerPopBack();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(byId.get('drawer').open, false);
  assert.equal(vm.runInContext('screen', ctx), 'items'); // Still on Items!

  // Open filter bottom sheet -> press Back -> closes sheet cleanly, still on Items
  vm.runInContext(`openItemFilterSheet();`, ctx);
  assert.ok(byId.get('sheetHost').innerHTML.includes('Filter Items'));
  triggerPopBack();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(byId.get('sheetHost').innerHTML, '');
  assert.equal(vm.runInContext('screen', ctx), 'items');

  // Open Scanner modal with active camera stop handler -> Android Back closes modal AND releases camera!
  vm.runInContext(`
    openScannerModal({ mode: 'lookup' });
    window.activeScannerStop = () => { globalThis.__camStopped = true; };
  `, ctx);
  ctx.globalThis = ctx;
  vm.runInContext(`
    window.activeScannerStop = () => { __camStopped = true; };
  `, ctx);
  assert.equal(byId.get('modal').open, true);

  triggerPopBack();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(byId.get('modal').open, false);
  assert.equal(vm.runInContext('typeof __camStopped !== "undefined" && __camStopped', ctx), true);
  assert.equal(vm.runInContext('screen', ctx), 'items');

  // Now single Back press returns immediately from Items to Parties (zero leftover phantom overlay history!)
  triggerPopBack();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(vm.runInContext('screen', ctx), 'Parties');
});

test('billing Add Items preserves bill draft without nav loop and dirty forms prompt Continue vs Discard without losing modal fields', async () => {
  const { ctx, byId } = await createNavVmContext();

  // 1. Add Sale -> add note/customer -> Add Items -> Save line -> returns to saleForm with no loop
  vm.runInContext(`
    go('Transactions');
    startSaleOrPurchasePage('Sale');
    draftBill.party = 'pt1';
    draftBill.note = 'Screen guard included';
    startAddLineItem(-1, state.products[0]);
    draftLine.qty = 2;
  `, ctx);
  assert.equal(vm.runInContext('screen', ctx), 'addLineItem');

  // Simulate saving line item via popToScreen
  vm.runInContext(`
    draftBill.items.push({ productId: 'pr1', name: 'Fast Cable', qty: 2, rate: 200, total: 400 });
    draftLine = null;
    popToScreen('saleForm', 'saleForm');
  `, ctx);
  assert.equal(vm.runInContext('screen', ctx), 'saleForm');
  assert.equal(vm.runInContext('draftBill.party', ctx), 'pt1');
  assert.equal(vm.runInContext('draftBill.note', ctx), 'Screen guard included');
  assert.equal(vm.runInContext('draftBill.items.length', ctx), 1);

  // Dirty Sale form Back press triggers confirmation popup: Continue Editing keeps draftBill!
  const keepPromise = vm.runInContext(`handleBackAction()`, ctx);
  assert.equal(byId.get('confirmDialog').open, true);
  assert.ok(byId.get('confirmFields').innerHTML.includes('Discard unsaved bill?'));
  byId.get('confirmKeepBtn').onclick();
  const keptRes = await keepPromise;
  assert.equal(keptRes, false);
  assert.equal(vm.runInContext('screen', ctx), 'saleForm');
  assert.ok(vm.runInContext('draftBill !== null', ctx));

  // Second Back press -> Discard Changes clears draftBill and returns to Transactions (NOT addLineItem!)
  const discPromise = vm.runInContext(`handleBackAction()`, ctx);
  byId.get('confirmDiscardBtn').onclick();
  const discRes = await discPromise;
  assert.equal(discRes, true);
  assert.equal(vm.runInContext('screen', ctx), 'Transactions');
  assert.equal(vm.runInContext('draftBill', ctx), null);

  // 2. Sale Successful -> Preview Invoice does NOT throw InvalidStateError and Back returns to Sale Successful
  vm.runInContext(`openSaleSuccessPopup(state.entries[0]);`, ctx);
  assert.equal(byId.get('modal').open, true);
  vm.runInContext(`document.getElementById('ssPreviewBtn').onclick();`, ctx);
  assert.equal(byId.get('modal').open, true);
  assert.ok(byId.get('fields').innerHTML.includes('Invoice Preview'));
  await vm.runInContext(`requestCloseModal()`, ctx);
  assert.equal(byId.get('modal').open, true);
  assert.ok(byId.get('fields').innerHTML.includes('Sale Successful'));
  await vm.runInContext(`requestCloseModal()`, ctx);
  assert.equal(byId.get('modal').open, false);

  // 3. Import Items with parsed file prompts before discarding setup
  vm.runInContext(`
    screen = 'importItems';
    importState.step = 'preview';
  `, ctx);
  const impKeep = vm.runInContext(`handleBackAction()`, ctx);
  assert.equal(byId.get('confirmDialog').open, true);
  byId.get('confirmKeepBtn').onclick();
  await impKeep;
  assert.equal(vm.runInContext('screen', ctx), 'importItems');
});

test('SW cache bumped to v7 and HTML enforces safe SVG pointer-events & dialog layers', async () => {
  const [swJs, html] = await Promise.all([
    fs.readFile(path.join(PUBLIC_DIR, 'sw.js'), 'utf8'),
    fs.readFile(path.join(PUBLIC_DIR, 'index.html'), 'utf8'),
  ]);
  assert.ok(swJs.includes("STATIC_CACHE = 'bm-static-v7'"));
  assert.ok(swJs.includes("'/import.js'"));
  assert.ok(html.includes('<dialog id="confirmDialog">'));
  assert.ok(html.includes('pointer-events:none'));
  assert.ok(html.includes('#sheetHost{position:relative;z-index:40}'));
});
