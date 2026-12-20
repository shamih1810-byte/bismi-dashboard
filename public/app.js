const key = 'bismillah.inventory.v1';

const money = (n) =>
  '₹ ' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const qtyFmt = (n) =>
  Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function shortDate(val) {
  if (!val) return '';
  const d =
    typeof val === 'number'
      ? new Date(val)
      : new Date(String(val).length === 10 ? val + 'T12:00:00' : val);
  if (Number.isNaN(d.getTime())) return String(val);
  const day = String(d.getDate()).padStart(2, '0');
  const mon = MONTHS[d.getMonth()];
  const yr = String(d.getFullYear()).slice(-2);
  return `${day} ${mon}, ${yr}`;
}

function shortCode(code) {
  const s = String(code ?? '').trim();
  if (!s) return '';
  return s.length > 8 ? s.slice(0, 6) + '...' : s;
}

function stockColorClass(qty) {
  const n = Number(qty || 0);
  if (n > 0) return 'stock-pos';
  if (n < 0) return 'stock-neg';
  return 'stock-zero';
}

const ICONS = {
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>',
  dots: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  filter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h18l-7 8v5l-4 2v-7L3 5z"/></svg>',
  settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
  barcode: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7V5h2M20 7V5h-2M4 17v2h2M20 17v2h-2"/><path d="M7 8v8M10 8v8M12 8v8M15 8v8M17 8v8"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/></svg>',
  print: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>',
  excel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13l4 4M12 13l-4 4"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  userPlus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M16 11h6"/></svg>',
  plusCircle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>',
  shop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l1.5-5h15L21 9"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M5 12v8h14v-8"/><path d="M9 20v-5h6v5"/></svg>',
  parties: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="8" r="3"/><path d="M3 19c0-3 2.7-5 6-5s6 2 6 5"/><circle cx="17" cy="9" r="2.5"/><path d="M17 14c2.4 0 4.5 1.5 4.5 4"/></svg>',
  rupeeCircle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="9"/><path d="M9 8h6M9 11h6M12 11c0 2-1.5 3-3 3l4 4"/></svg>',
  network: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M4 6l8 13L20 6H4z"/><path d="M8.5 6L12 12l3.5-6"/></svg>',
  items: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1"/></svg>',
  dashboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/></svg>',
  reports: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 15l3.5-4 3 2.5L17 9"/></svg>',
  sale: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M13 11l8-8M16 3h5v5"/></svg>',
  purchase: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="20" r="1.5"/><circle cx="17" cy="20" r="1.5"/><path d="M3 4h2l2.4 11h11l2-8H6.2"/></svg>',
  expense: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M15 10h6v4h-6a2 2 0 0 1 0-4z"/></svg>',
  bank: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10h18L12 4 3 10z"/><path d="M5 10v8M10 10v8M14 10v8M19 10v8M3 20h18"/></svg>',
  sync: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M21 12a9 9 0 0 0-15.5-6.3L3 8"/><path d="M3 4v4h4"/><path d="M3 12a9 9 0 0 0 15.5 6.3L21 16"/><path d="M17 16h4v4"/></svg>',
  backup: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></svg>',
  plans: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="10" fill="#ef5b72"/><path d="M7 12.5l9-4-3.2 8.5-2-3.2L7 12.5z" fill="#fff"/></svg>',
  logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/></svg>',
  chevDown: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 9 6 6 6-6"/></svg>',
  chevUp: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m18 15-6-6-6 6"/></svg>',
  chevRight: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m9 18 6-6-6-6"/></svg>',
  crown: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 18h18v2H3v-2zm0-2L5 7l5 4 2-6 2 6 5-4 2 9H3z"/></svg>',
  play: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/></svg>',
};

function emptyStoreState() {
  return {
    shop: 'BISMILLAH MOBILES',
    email: '',
    phone: '+91 9486475357',
    websiteUrl: 'https://bismillahmobiles.in/',
    reportsTutorialDismissed: false,
    nextInvoiceSeq: 1,
    nextBillSeq: 1,
    defaultState: '',
    expenseCategories: [
      'Rent',
      'Electricity',
      'Salary',
      'Transport',
      'Internet',
      'Maintenance',
      'Miscellaneous',
    ],
    itemFieldConfig: { batch: true, serial: true, mrp: true, quality: true },
    products: [],
    log: [],
    parties: [],
    entries: [],
    serializedUnits: [],
    warranties: [],
    openClaimsCount: 0,
    accounts: { Cash: 0, Bank: 0 },
  };
}

let state = emptyStoreState();
let dataState = { status: 'idle', error: '' };

let screen = 'Parties';
let backTarget = 'Parties';
let selected = '';
let query = '';
let txQuery = '';
let txFilterTypes = [];
let itemTab = 'PRODUCT';
let itemStockFilter = 'all'; // 'all' | 'pos' | 'zero' | 'neg' | 'archived'
let itemCategoryFilter = '';
let partyFilter = { receivable: false, payable: false, groups: [] };
let partySort = 'recent'; // 'recent' | 'name' | 'balance'
let reportKey = '';
let reportSearch = '';
let reportSearchOpen = false;
let selectedReportParty = '';
let drawerExpanded = {
  Parties: true,
  Sale: false,
  Purchase: false,
  'Cash & Bank': false,
  'Backup/Restore': false,
};

let navStack = [];
let navPushedDepth = 0;
let navIgnorePop = 0;
let navPopAttached = false;
let overlayHistory = [];
let modalState = { trackUnsaved: false, initialSig: '', onBack: null, submitting: false };
let modalOpenSeq = 0;
let modalProgrammaticClose = false;
let confirmOpen = false;

const product = () => state.products.find((p) => p.id === selected);
const stat = (label, val) => '<div><small>' + label + '</small>' + val + '</div>';

function matchesItemQuery(p, rawQuery) {
  const q = String(rawQuery ?? '').trim().toLowerCase();
  if (!q) return true;
  const extras = Array.isArray(p.extraBarcodes) ? p.extraBarcodes.join(' ') : '';
  return [p.name, p.desc, p.description, p.category, p.code, p.brand, p.model, extras].some((v) =>
    String(v ?? '').toLowerCase().includes(q)
  );
}

function matchesPartyQuery(p, rawQuery) {
  const q = String(rawQuery ?? '').trim().toLowerCase();
  if (!q) return true;
  return [p.name, p.phone, p.group].some((v) => String(v ?? '').toLowerCase().includes(q));
}

function matchesTxQuery(e, rawQuery) {
  const q = String(rawQuery ?? '').trim().toLowerCase();
  if (!q) return true;
  const partyName = state.parties.find((p) => p.id === e.party)?.name || 'Walk-in Cash';
  return [partyName, e.invoiceNo, e.type, e.note, e.date, e.channel, e.paymentType].some((v) =>
    String(v ?? '').toLowerCase().includes(q)
  );
}

function itemMatchesFilters(p) {
  const isArchived = Boolean(p.archived);
  if (itemStockFilter === 'archived') {
    if (!isArchived) return false;
  } else if (isArchived) {
    return false;
  }
  const kind = p.kind === 'Service' ? 'Service' : 'Product';
  if (itemTab === 'PRODUCT' && kind !== 'Product') return false;
  if (itemTab === 'SERVICE' && kind !== 'Service') return false;
  const qNum = Number(p.qty || 0);
  if (itemStockFilter === 'pos' && !(qNum > 0)) return false;
  if (itemStockFilter === 'zero' && qNum !== 0) return false;
  if (itemStockFilter === 'neg' && !(qNum < 0)) return false;
  if (itemCategoryFilter && String(p.category || '').trim() !== itemCategoryFilter) return false;
  return matchesItemQuery(p, query);
}

function rows() {
  const found = state.products.filter(itemMatchesFilters);
  if (!found.length) {
    if (itemStockFilter === 'archived' && !String(query || '').trim()) {
      return '<div class="empty">No archived items.</div>';
    }
    if (!state.products.some((p) => !p.archived)) {
      const addAct = itemTab === 'SERVICE' ? 'New Service' : 'New Item';
      const addLabel = itemTab === 'SERVICE' ? 'Add service' : 'Add item';
      return (
        '<div class="empty">No items yet.<div style="margin-top:12px">' +
        '<button type="button" class="primary" data-act="' +
        addAct +
        '">' +
        addLabel +
        '</button></div></div>'
      );
    }
    return '<div class="empty">No matching items.</div>';
  }

  return found
    .map((p) => {
      const sc = shortCode(p.code);
      const cls = stockColorClass(p.qty);
      const cat = String(p.category || '').trim();
      return (
        '<div class="item-compact" data-id="' +
        esc(p.id) +
        '" role="button" tabindex="0">' +
        '<div class="item-compact-top">' +
        '<div style="min-width:0">' +
        '<span class="item-title">' +
        esc(p.name) +
        '</span>' +
        (sc ? '<span class="item-code">(' + esc(sc) + ')</span>' : '') +
        (cat ? '<span class="item-cat">' + esc(cat) + '</span>' : '') +
        (p.archived
          ? '<span class="item-cat" style="background:#fff1f3;color:#d8233a">Archived</span>'
          : '') +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:4px;flex-shrink:0">' +
        '<button type="button" class="mini-ico" data-share-item="' +
        esc(p.id) +
        '" aria-label="Share item">' +
        ICONS.share +
        '</button>' +
        '<button type="button" class="mini-ico" data-menu-item="' +
        esc(p.id) +
        '" aria-label="Item actions">' +
        ICONS.dots +
        '</button>' +
        '</div>' +
        '</div>' +
        '<div class="item-stats-compact">' +
        '<div><small>Sale Price</small><span>' +
        money(p.sale) +
        '</span></div>' +
        '<div><small>Purchase Price</small><span>' +
        money(p.cost) +
        '</span></div>' +
        '<div><small>In Stock</small><span class="' +
        cls +
        '">' +
        qtyFmt(p.qty) +
        '</span></div>' +
        '</div></div>'
      );
    })
    .join('');
}

function ledger(id) {
  return (
    state.log
      .filter((t) => !id || t.id === id)
      .slice()
      .reverse()
      .map((t) => {
        const p = state.products.find((x) => x.id === t.id);
        const totalAmt =
          t.totalAmount !== undefined && t.totalAmount !== null
            ? Number(t.totalAmount)
            : Math.abs(Number(t.change || 0)) * Number(p?.cost || 0);
        return (
          '<div class="list-row"><div class="line"><strong>' +
          esc(t.type) +
          '</strong><b>' +
          (t.change > 0 ? '+' : '') +
          qtyFmt(t.change) +
          '</b></div><div class="line" style="margin-top:3px"><small class="muted">' +
          esc(shortDate(t.date)) +
          ' · ' +
          new Date(t.date).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) +
          (t.reason ? ' · ' + esc(t.reason) : '') +
          '</small><small class="muted">Total: ' +
          money(totalAmt) +
          '</small></div></div>'
        );
      })
      .join('') || '<div class="empty">No stock transactions yet.</div>'
  );
}

function input(label, fieldKey, value = '', attrs = '') {
  return (
    '<label>' +
    label +
    '<input name="' +
    fieldKey +
    '" value="' +
    esc(value) +
    '" ' +
    attrs +
    '></label>'
  );
}

function pushHistoryToken(meta = {}) {
  if (typeof window === 'undefined' || !window.history || typeof window.history.pushState !== 'function') {
    return false;
  }
  navPushedDepth += 1;
  try {
    window.history.pushState({ bmNav: true, bmDepth: navPushedDepth, ...meta }, '');
  } catch {}
  return true;
}

function syncHistoryBack(steps = 1) {
  const n = Math.min(steps, navPushedDepth);
  if (n <= 0) return;
  if (typeof window === 'undefined' || !window.history || typeof window.history.back !== 'function') {
    navPushedDepth = Math.max(0, navPushedDepth - n);
    return;
  }
  navPushedDepth = Math.max(0, navPushedDepth - n);
  navIgnorePop += 1;
  try {
    if (n === 1 || typeof window.history.go !== 'function') {
      window.history.back();
    } else {
      window.history.go(-n);
    }
  } catch {
    navIgnorePop = Math.max(0, navIgnorePop - 1);
  }
}

function captureNavSnapshot() {
  return {
    screen,
    backTarget,
    partyId,
    selected,
    reportKey,
    itemTab,
    itemStockFilter,
    itemCategoryFilter,
    query,
    filter,
    txQuery,
    txFilterTypes: [...txFilterTypes],
    partyFilter: {
      receivable: Boolean(partyFilter?.receivable),
      payable: Boolean(partyFilter?.payable),
      groups: [...(partyFilter?.groups || [])],
    },
    partySort,
    scrollY: typeof window !== 'undefined' ? Number(window.scrollY || 0) : 0,
  };
}

function restoreNavSnapshot(snap) {
  if (!snap) return;
  screen = snap.screen || 'Parties';
  backTarget = snap.backTarget || 'Parties';
  partyId = snap.partyId ?? '';
  selected = snap.selected ?? '';
  reportKey = snap.reportKey ?? '';
  itemTab = snap.itemTab || 'PRODUCT';
  itemStockFilter = snap.itemStockFilter || 'all';
  itemCategoryFilter = snap.itemCategoryFilter || '';
  query = snap.query ?? '';
  filter = snap.filter ?? '';
  txQuery = snap.txQuery ?? '';
  txFilterTypes = Array.isArray(snap.txFilterTypes) ? [...snap.txFilterTypes] : [];
  partyFilter = snap.partyFilter
    ? {
        receivable: Boolean(snap.partyFilter.receivable),
        payable: Boolean(snap.partyFilter.payable),
        groups: [...(snap.partyFilter.groups || [])],
      }
    : { receivable: false, payable: false, groups: [] };
  partySort = snap.partySort || 'recent';

  if (typeof document !== 'undefined' && document.body?.classList) {
    document.body.classList.remove('kbd-open');
  }
  render();
  const y = Number(snap.scrollY || 0);
  if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => window.scrollTo(0, y));
    } else {
      window.scrollTo(0, y);
    }
  }
}

function resetNavigationHistory() {
  navStack = [];
  overlayHistory = [];
  if (navPushedDepth > 0) {
    syncHistoryBack(navPushedDepth);
  }
}

function serializeCurrentFormData() {
  try {
    if (typeof FormData !== 'function' || !form) return '';
    return JSON.stringify([...new FormData(form).entries()]);
  } catch {
    return '';
  }
}

function snapshotModalForm() {
  modalState.initialSig = serializeCurrentFormData();
}

function isModalFormDirty() {
  if (!modalState.trackUnsaved || !modal?.open) return false;
  return serializeCurrentFormData() !== modalState.initialSig;
}

function openConfirmDialog({
  title = 'Discard unsaved changes?',
  message = 'You have unsaved changes that will be lost if you go back.',
  keepLabel = 'Continue Editing',
  discardLabel = 'Discard Changes',
} = {}) {
  const dlg = typeof document !== 'undefined' ? document.getElementById('confirmDialog') : null;
  const fEl = typeof document !== 'undefined' ? document.getElementById('confirmFields') : null;
  const aEl = typeof document !== 'undefined' ? document.getElementById('confirmActions') : null;
  if (!dlg || !fEl || !aEl || typeof dlg.showModal !== 'function') {
    return Promise.resolve(typeof confirm === 'function' ? Boolean(confirm(message)) : true);
  }

  return new Promise((resolve) => {
    confirmOpen = true;
    fEl.innerHTML =
      '<h2 style="margin:0 0 8px">' +
      esc(title) +
      '</h2>' +
      '<p class="muted" style="margin:0;font-size:14px;line-height:1.45">' +
      esc(message) +
      '</p>';
    aEl.innerHTML =
      '<button type="button" id="confirmKeepBtn">' +
      esc(keepLabel) +
      '</button>' +
      '<button type="button" class="red" id="confirmDiscardBtn">' +
      esc(discardLabel) +
      '</button>';

    const finish = (discard) => {
      confirmOpen = false;
      try {
        if (dlg.open) dlg.close();
      } catch {}
      resolve(Boolean(discard));
    };

    const keepBtn = document.getElementById('confirmKeepBtn');
    const discBtn = document.getElementById('confirmDiscardBtn');
    if (keepBtn) keepBtn.onclick = () => finish(false);
    if (discBtn) discBtn.onclick = () => finish(true);
    if (typeof dlg.addEventListener === 'function') {
      dlg.addEventListener(
        'cancel',
        (ev) => {
          ev.preventDefault();
          finish(false);
        },
        { once: true }
      );
    }
    if (!dlg.open) dlg.showModal();
  });
}

function removeOverlayToken(kind, { silentHistory = false, fromPopState = false } = {}) {
  const idx = overlayHistory.lastIndexOf(kind);
  if (idx >= 0) {
    overlayHistory.splice(idx, 1);
    if (!fromPopState && !silentHistory) {
      syncHistoryBack(1);
    }
  }
}

function closeModalNow(opts = {}) {
  if (typeof window !== 'undefined' && typeof window.activeScannerStop === 'function') {
    try {
      window.activeScannerStop();
    } catch {}
  }
  modalState = { trackUnsaved: false, initialSig: '', onBack: null, submitting: false };
  modalProgrammaticClose = true;
  try {
    if (modal?.open && typeof modal.close === 'function') modal.close();
  } finally {
    modalProgrammaticClose = false;
  }
  removeOverlayToken('modal', opts);
}

async function requestCloseModal(opts = {}) {
  if (!modal?.open) return true;
  if (modalState.trackUnsaved && isModalFormDirty()) {
    const discard = await openConfirmDialog({
      title: 'Discard unsaved changes?',
      message: 'You have unsaved form details. Do you want to continue editing or discard changes?',
    });
    if (!discard) {
      if (opts.fromPopState) pushHistoryToken({ kind: 'modal' });
      return false;
    }
  }
  const onBackFn = !opts.afterSave ? modalState.onBack : null;
  if (typeof onBackFn === 'function') {
    modalState.trackUnsaved = false;
    modalState.onBack = null;
    if (opts.fromPopState && !overlayHistory.includes('modal')) {
      overlayHistory.push('modal');
      pushHistoryToken({ kind: 'modal' });
    }
    onBackFn();
    return true;
  }
  closeModalNow(opts);
  return true;
}

if (typeof modal !== 'undefined' && modal && typeof modal.addEventListener === 'function') {
  modal.addEventListener('cancel', (e) => {
    e.preventDefault();
    requestCloseModal();
  });
  modal.addEventListener('close', () => {
    if (modalProgrammaticClose) return;
    if (typeof window !== 'undefined' && typeof window.activeScannerStop === 'function') {
      try {
        window.activeScannerStop();
      } catch {}
    }
    modalState = { trackUnsaved: false, initialSig: '', onBack: null, submitting: false };
    removeOverlayToken('modal');
  });
}

function openForm(titleText, html, save, opts = {}) {
  closeSheet({ silentHistory: true });
  if (typeof drawer !== 'undefined' && drawer?.open) {
    closeDrawerNav({ silentHistory: true });
  }

  fields.innerHTML = '<h2>' + titleText + '</h2>' + html;
  const actionsEl = document.getElementById('modalActions');
  if (opts.infoOnly) {
    actionsEl.innerHTML =
      '<button type="button" class="primary" id="modalCloseBtn">' +
      esc(opts.closeLabel || 'Close') +
      '</button>';
  } else {
    actionsEl.innerHTML =
      '<button type="button" id="modalCancelBtn">' +
      esc(opts.cancelLabel || 'Cancel') +
      '</button>' +
      '<button class="' +
      (opts.btnClass || 'red') +
      '" id="modalSave">' +
      esc(opts.saveLabel || 'Save') +
      '</button>';
  }
  const cBtn = document.getElementById('modalCloseBtn') || document.getElementById('modalCancelBtn');
  if (cBtn) cBtn.onclick = () => requestCloseModal();

  const activeSave = document.getElementById('modalSave');
  if (activeSave) activeSave.disabled = false;

  const alreadyOpen = Boolean(modal?.open);
  modalOpenSeq += 1;
  modalState = {
    trackUnsaved: !opts.infoOnly && Boolean(save) && opts.trackUnsaved !== false,
    initialSig: '',
    onBack: typeof opts.onBack === 'function' ? opts.onBack : null,
    submitting: false,
  };

  form.onsubmit = async (e) => {
    e.preventDefault();
    if (opts.infoOnly || !save) {
      requestCloseModal({ afterSave: true });
      return;
    }
    if (modalState.submitting) return;
    modalState.submitting = true;
    const seqBefore = modalOpenSeq;
    if (activeSave) activeSave.disabled = true;
    try {
      await save(Object.fromEntries(new FormData(form)));
      if (modalOpenSeq === seqBefore) {
        closeModalNow();
      }
      render();
    } catch (err) {
      alert(err.message || 'Could not save.');
    } finally {
      modalState.submitting = false;
      if (activeSave) activeSave.disabled = false;
    }
  };

  if (!alreadyOpen && typeof modal?.showModal === 'function') {
    modal.showModal();
  }
  if (!overlayHistory.includes('modal')) {
    overlayHistory.push('modal');
    pushHistoryToken({ kind: 'modal' });
  }
  snapshotModalForm();
  if (typeof queueMicrotask === 'function') {
    queueMicrotask(() => {
      if (modal?.open) snapshotModalForm();
    });
  }
}

function closeSheet(opts = {}) {
  const host = document.getElementById('sheetHost');
  const hadSheet = Boolean(host && host.innerHTML);
  if (host) host.innerHTML = '';
  if (hadSheet) {
    removeOverlayToken('sheet', opts);
  }
}

function openSheet(titleText, bodyHtml, onMount) {
  const host = document.getElementById('sheetHost');
  if (!host) return;
  if (typeof drawer !== 'undefined' && drawer?.open) {
    closeDrawerNav({ silentHistory: true });
  }
  const alreadyOpen = Boolean(host.innerHTML);
  host.innerHTML =
    '<div class="sheet-backdrop" id="sheetBackdrop">' +
    '<div class="sheet-panel" role="dialog" aria-modal="true" aria-label="' +
    esc(titleText) +
    '">' +
    '<div class="sheet-head"><h3>' +
    esc(titleText) +
    '</h3><button type="button" class="icon-btn" id="sheetCloseBtn" aria-label="Close">' +
    ICONS.close +
    '</button></div>' +
    bodyHtml +
    '</div></div>';

  const backdrop = document.getElementById('sheetBackdrop');
  const closeBtn = document.getElementById('sheetCloseBtn');
  if (closeBtn) closeBtn.onclick = () => closeSheet();
  if (backdrop) {
    backdrop.onclick = (e) => {
      if (e.target === backdrop) closeSheet();
    };
  }
  if (!alreadyOpen && !overlayHistory.includes('sheet')) {
    overlayHistory.push('sheet');
    pushHistoryToken({ kind: 'sheet' });
  }
  if (typeof onMount === 'function') onMount(host);
}

let drawerProgrammaticClose = false;
function openDrawerNav() {
  closeSheet({ silentHistory: true });
  if (typeof renderDrawerContent === 'function') renderDrawerContent();
  if (typeof drawer !== 'undefined' && drawer && !drawer.open && typeof drawer.showModal === 'function') {
    drawer.showModal();
  }
  if (!overlayHistory.includes('drawer')) {
    overlayHistory.push('drawer');
    pushHistoryToken({ kind: 'drawer' });
  }
}

function closeDrawerNav(opts = {}) {
  const wasOpen = Boolean(typeof drawer !== 'undefined' && drawer?.open);
  drawerProgrammaticClose = true;
  try {
    if (wasOpen && typeof drawer.close === 'function') drawer.close();
  } finally {
    drawerProgrammaticClose = false;
  }
  if (wasOpen || overlayHistory.includes('drawer')) {
    removeOverlayToken('drawer', opts);
  }
}

async function api(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  let reqBody = options.body;
  const isFormData = typeof FormData === 'function' && reqBody instanceof FormData;
  const isBinary =
    (typeof Blob === 'function' && reqBody instanceof Blob) ||
    (typeof ArrayBuffer === 'function' && reqBody instanceof ArrayBuffer);
  if (isFormData) {
    // Allow browser to set multipart/form-data Content-Type with boundary automatically
    delete headers['Content-Type'];
    delete headers['content-type'];
  } else if (reqBody && typeof reqBody === 'object' && !isBinary) {
    reqBody = JSON.stringify(reqBody);
  }
  if (reqBody && !isFormData && !isBinary && !headers['Content-Type'] && !headers['content-type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    body: reqBody,
    headers,
  });
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (res.status === 401) {
    if (typeof window.onAuthExpired === 'function') window.onAuthExpired();
    throw new Error((data && data.error) || 'Session expired. Please sign in again.');
  }
  if (!res.ok) {
    throw new Error((data && data.error) || `Request failed (${res.status})`);
  }
  return data;
}

function go(s, opts = {}) {
  if (typeof document !== 'undefined' && document.body?.classList) {
    document.body.classList.remove('kbd-open');
  }
  closeSheet({ silentHistory: true });
  if (typeof drawer !== 'undefined' && drawer?.open) {
    closeDrawerNav({ silentHistory: true });
  }

  const authed = typeof authState !== 'undefined' && authState?.authenticated;
  if (authed && !opts.fromBack && !opts.replace) {
    const isSwitchingHomeTabs =
      ['Transactions', 'homeItems'].includes(s) &&
      ['Transactions', 'homeItems'].includes(screen) &&
      navStack.length === 1 &&
      navStack[0]?.screen === 'Parties';

    if (s === 'Parties' && opts.clearStack) {
      resetNavigationHistory();
    } else if (!isSwitchingHomeTabs) {
      const sameCurrent =
        screen === s &&
        !opts.forcePush &&
        ((s !== 'detail' && s !== 'party' && s !== 'reportDetail') || false);
      if (!sameCurrent) {
        const snap = captureNavSnapshot();
        const top = navStack[navStack.length - 1];
        const duplicateTop =
          top &&
          top.screen === snap.screen &&
          top.selected === snap.selected &&
          top.partyId === snap.partyId &&
          top.reportKey === snap.reportKey;
        if (!duplicateTop) {
          navStack.push(snap);
          if (navStack.length > 50) navStack.shift();
          pushHistoryToken({ kind: 'screen', screen: s });
        }
      }
    }
  }

  if (opts.resetSearch) {
    query = '';
    filter = '';
  }

  screen = s;
  render();
  if (!opts.fromBack && typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
    window.scrollTo(0, 0);
  }
}

function popToScreen(targetScreen, fallbackScreen = 'Transactions') {
  closeSheet({ silentHistory: true });
  let popSteps = 0;
  let foundSnap = null;
  while (navStack.length > 0) {
    const cand = navStack.pop();
    popSteps += 1;
    if (cand.screen === targetScreen) {
      foundSnap = cand;
      break;
    }
  }
  if (foundSnap) {
    syncHistoryBack(popSteps);
    restoreNavSnapshot(foundSnap);
    return;
  }
  syncHistoryBack(popSteps);
  go(fallbackScreen, { fromBack: true });
}

function fallbackBackScreen() {
  if (screen === 'addLineItem') {
    const isP =
      typeof draftBill !== 'undefined' &&
      draftBill &&
      ['Purchase', 'Purchase Order', 'Debit Note'].includes(draftBill.type);
    return isP ? 'purchaseForm' : 'saleForm';
  }
  if (screen === 'saleForm' || screen === 'purchaseForm') {
    return typeof draftBill !== 'undefined' &&
      draftBill?.returnScreen &&
      !['saleForm', 'purchaseForm', 'addLineItem'].includes(draftBill.returnScreen)
      ? draftBill.returnScreen
      : 'Transactions';
  }
  if (screen === 'reportDetail') return 'Reports';
  if (screen === 'detail') return backTarget === 'homeItems' ? 'homeItems' : 'items';
  if (screen === 'party') return backTarget === 'All Parties' ? 'All Parties' : 'Parties';
  if (screen !== 'Parties') return 'Parties';
  return null;
}

async function handleBackAction({ fromPopState = false } = {}) {
  // 1. Active confirmation popup
  if (confirmOpen) {
    const keepBtn = typeof document !== 'undefined' ? document.getElementById('confirmKeepBtn') : null;
    if (keepBtn && typeof keepBtn.click === 'function') keepBtn.click();
    if (fromPopState) pushHistoryToken({ kind: 'confirm' });
    return true;
  }

  // 2. Active bottom sheet / menu / filter popup
  const sheetBackdrop =
    typeof document !== 'undefined' ? document.getElementById('sheetBackdrop') : null;
  if (sheetBackdrop) {
    closeSheet({ fromPopState });
    return true;
  }

  // 3. Active modal dialog or Barcode Scanner
  if (typeof modal !== 'undefined' && modal?.open) {
    await requestCloseModal({ fromPopState });
    return true;
  }

  // 4. Active navigation drawer
  if (typeof drawer !== 'undefined' && drawer?.open) {
    closeDrawerNav({ fromPopState });
    return true;
  }

  // 5. Unsaved full-page form protection
  if (screen === 'importItems' && typeof importState !== 'undefined' && importState) {
    if (importState.step === 'importing') {
      if (fromPopState) pushHistoryToken({ kind: 'screen', screen });
      return true;
    }
    if (importState.step === 'map' || importState.step === 'preview') {
      const discard = await openConfirmDialog({
        title: 'Discard import setup?',
        message: 'Your uploaded file and column mapping have not been imported yet.',
      });
      if (!discard) {
        if (fromPopState) pushHistoryToken({ kind: 'screen', screen });
        return false;
      }
      if (typeof resetImportState === 'function') resetImportState();
    }
  }

  if (
    (screen === 'saleForm' || screen === 'purchaseForm') &&
    typeof isDraftBillDirty === 'function' &&
    isDraftBillDirty()
  ) {
    const discard = await openConfirmDialog({
      title: 'Discard unsaved bill?',
      message: 'You have unsaved changes in this transaction. Continue editing or discard?',
    });
    if (!discard) {
      if (fromPopState) pushHistoryToken({ kind: 'screen', screen });
      return false;
    }
    if (typeof draftBill !== 'undefined') draftBill = null;
  } else if (screen === 'saleForm' || screen === 'purchaseForm') {
    if (typeof draftBill !== 'undefined') draftBill = null;
  }

  if (screen === 'addLineItem' && typeof isDraftLineDirty === 'function' && isDraftLineDirty()) {
    const discard = await openConfirmDialog({
      title: 'Discard unsaved item?',
      message: 'Changes to this line item are not added to the bill yet.',
    });
    if (!discard) {
      if (fromPopState) pushHistoryToken({ kind: 'screen', screen });
      return false;
    }
    if (typeof draftLine !== 'undefined') draftLine = null;
  } else if (screen === 'addLineItem') {
    if (typeof draftLine !== 'undefined') draftLine = null;
  }

  // 6. Navigate back through history stack or deterministic fallback
  if (navStack.length > 0) {
    const prev = navStack.pop();
    if (!fromPopState) syncHistoryBack(1);
    restoreNavSnapshot(prev);
    return true;
  }

  const fallback = fallbackBackScreen();
  if (fallback) {
    if (!fromPopState) syncHistoryBack(1);
    go(fallback, { fromBack: true });
    return true;
  }

  return false;
}

function initBrowserHistory() {
  if (typeof window === 'undefined') return;
  if (!navPopAttached && typeof window.addEventListener === 'function') {
    navPopAttached = true;
    if (window.history && typeof window.history.replaceState === 'function') {
      try {
        window.history.replaceState({ bmNav: true, bmDepth: 0, screen: 'Parties' }, '');
      } catch {}
    }
    window.addEventListener('popstate', () => {
      if (navIgnorePop > 0) {
        navIgnorePop -= 1;
        return;
      }
      navPushedDepth = Math.max(0, navPushedDepth - 1);
      handleBackAction({ fromPopState: true });
    });
  }
}

function adjustStock() {
  const p = product();
  if (!p) return;
  const todayStr = new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
  openForm(
    'Adjust Stock · ' + esc(p.name),
    '<div class="line" style="margin-bottom:8px"><span class="muted">Current stock: <b>' +
      qtyFmt(p.qty) +
      '</b></span>' +
      '<button type="button" id="adjScanProdBtn" style="padding:5px 10px;font-size:12px">Scan Item</button></div>' +
      '<label>Adjustment type<select name="type"><option value="Increase">Add / Increase stock</option><option value="Decrease">Reduce / Decrease stock</option></select></label>' +
      input('Quantity', 'qty', 1, 'type="number" min="1" step="1" required') +
      input('Adjustment date', 'date', todayStr, 'type="date" required') +
      input('Adjustment reason', 'reason', '', 'maxlength="160" required'),
    async (d) => {
      const res = await api('/api/products/' + encodeURIComponent(selected) + '/adjust', {
        method: 'POST',
        body: JSON.stringify({
          type: d.type,
          qty: Number(d.qty),
          date: d.date,
          reason: d.reason,
        }),
      });
      if (res && res.state) state = res.state;
    },
    { btnClass: 'primary', saveLabel: 'Save Adjustment' }
  );
  const scanBtn = document.getElementById('adjScanProdBtn');
  if (scanBtn && typeof openScannerModal === 'function') {
    scanBtn.onclick = () => {
      const prevId = selected;
      openScannerModal({
        mode: 'lookup',
        onResult: (_c, lookup) => {
          if (lookup?.product) {
            selected = lookup.product.id;
            adjustStock();
          } else {
            throw new Error('No product matched that barcode.');
          }
        },
        onCancel: () => {
          selected = prevId;
          adjustStock();
        },
      });
    };
  }
}
