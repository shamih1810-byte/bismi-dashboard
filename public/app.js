const key = 'bismillah.inventory.v1';

const money = (n) =>
  '₹ ' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const qtyFmt = (n) =>
  Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function shortDate(val) {
  if (!val) return '';
  const d = typeof val === 'number' ? new Date(val) : new Date(String(val).length === 10 ? val + 'T12:00:00' : val);
  if (Number.isNaN(d.getTime())) return String(val);
  const day = String(d.getDate()).padStart(2, '0');
  const mon = MONTHS[d.getMonth()];
  const yr = String(d.getFullYear()).slice(-2);
  return `${day} ${mon}, ${yr}`;
}

function shortCode(code) {
  const s = String(code ?? '').trim();
  if (!s) return '';
  return s.length > 6 ? s.slice(0, 4) + '...' : s;
}

const ICONS = {
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>',
  dots: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  filter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h18l-7 8v5l-4 2v-7L3 5z"/></svg>',
  settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
  barcode: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7V5h2M20 7V5h-2M4 17v2h2M20 17v2h-2"/><path d="M7 8v8M10 8v8M12 8v8M15 8v8M17 8v8"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M14 9V5l7 7-7 7v-4.1c-5 0-8.5 1.6-11 5.1 1-5 4-10 11-11z"/></svg>',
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
};

function emptyStoreState() {
  return {
    shop: 'Bismillah Mobiles',
    email: '',
    phone: '',
    reportsTutorialDismissed: false,
    products: [],
    log: [],
    parties: [],
    entries: [],
    accounts: { Cash: 0, Bank: 0 },
  };
}

let state = emptyStoreState();
let dataState = { status: 'idle', error: '' };

let screen = 'Parties';
let backTarget = 'Parties';
let selected = '';
let query = '';
let itemTab = 'PRODUCT';
let itemStockFilter = 'all'; // 'all' | 'in' | 'out'
let itemCategoryFilter = '';
let partyFilter = 'all'; // 'all' | 'get' | 'give' | 'settled'
let partySort = 'recent'; // 'recent' | 'name' | 'balance'
let partyFilterOpen = false;
let reportKey = '';
let reportSearch = '';
let reportSearchOpen = false;
let selectedReportParty = '';
let drawerExpanded = { Parties: true, Sale: false, Purchase: false, 'Cash & Bank': false, 'Backup/Restore': false };

const product = () => state.products.find((p) => p.id === selected);
const stat = (label, val) => '<div><small>' + label + '</small>' + val + '</div>';

function matchesItemQuery(p, rawQuery) {
  const q = String(rawQuery ?? '').trim().toLowerCase();
  if (!q) return true;
  return [p.name, p.desc, p.description, p.category, p.code].some((v) =>
    String(v ?? '').toLowerCase().includes(q)
  );
}

function matchesPartyQuery(p, rawQuery) {
  const q = String(rawQuery ?? '').trim().toLowerCase();
  if (!q) return true;
  return [p.name, p.phone].some((v) => String(v ?? '').toLowerCase().includes(q));
}

function itemMatchesFilters(p) {
  const kind = p.kind === 'Service' ? 'Service' : 'Product';
  if (itemTab === 'PRODUCT' && kind !== 'Product') return false;
  if (itemTab === 'SERVICE' && kind !== 'Service') return false;
  if (itemStockFilter === 'in' && !(Number(p.qty) > 0)) return false;
  if (itemStockFilter === 'out' && Number(p.qty) > 0) return false;
  if (itemCategoryFilter && String(p.category || '').trim() !== itemCategoryFilter) return false;
  return matchesItemQuery(p, query);
}

function rows() {
  const found = state.products.filter(itemMatchesFilters);
  if (!found.length) {
    if (!state.products.length) {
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
      const stockClass = Number(p.qty) > 0 ? 'green' : 'pink';
      const cat = String(p.category || '').trim();
      return (
        '<div class="list-row" data-id="' +
        esc(p.id) +
        '" role="button" tabindex="0">' +
        '<div class="item-row-top"><div>' +
        '<span class="item-title">' +
        esc(p.name) +
        (sc ? '<span class="item-code">(' + esc(sc) + ')</span>' : '') +
        '</span>' +
        (cat ? '<div><span class="item-cat">' + esc(cat.toUpperCase()) + '</span></div>' : '') +
        '</div>' +
        '<button type="button" class="share-ico" data-share-item="' +
        esc(p.id) +
        '" aria-label="Share item">' +
        ICONS.share +
        '</button></div>' +
        '<div class="item-stats">' +
        '<div><small>Sale Price</small><span>' +
        money(p.sale) +
        '</span></div>' +
        '<div><small>Purchase Price</small><span>' +
        money(p.cost) +
        '</span></div>' +
        '<div><small>In Stock</small><span class="' +
        stockClass +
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
      .map(
        (t) =>
          '<div class="list-row"><div class="line"><strong>' +
          esc(t.type) +
          '</strong><b>' +
          (t.change > 0 ? '+' : '') +
          t.change +
          '</b></div><div class="party-date">' +
          esc(t.name) +
          ' · ' +
          new Date(t.date).toLocaleString('en-IN') +
          '</div></div>'
      )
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

function openForm(titleText, html, save, opts = {}) {
  fields.innerHTML = '<h2>' + titleText + '</h2>' + html;
  const actionsEl = document.getElementById('modalActions');
  const saveBtn = document.getElementById('modalSave');
  if (opts.infoOnly) {
    actionsEl.innerHTML = '<button type="button" class="primary" onclick="modal.close()">Close</button>';
  } else {
    actionsEl.innerHTML =
      '<button type="button" onclick="modal.close()">Cancel</button>' +
      '<button class="red" id="modalSave">' +
      esc(opts.saveLabel || 'Save') +
      '</button>';
  }
  const activeSave = document.getElementById('modalSave');
  if (activeSave) activeSave.disabled = false;
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (opts.infoOnly || !save) {
      modal.close();
      return;
    }
    if (activeSave) activeSave.disabled = true;
    try {
      await save(Object.fromEntries(new FormData(form)));
      modal.close();
      render();
    } catch (err) {
      alert(err.message || 'Could not save.');
    } finally {
      if (activeSave) activeSave.disabled = false;
    }
  };
  modal.showModal();
}

async function api(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...options,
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
  if (res.status === 401 && typeof window.onAuthExpired === 'function') {
    window.onAuthExpired();
  }
  if (!res.ok) {
    throw new Error((data && data.error) || `Request failed (${res.status})`);
  }
  return data;
}

function go(s) {
  screen = s;
  render();
}

function adjustStock() {
  openForm(
    'Adjust stock',
    '<label>Transaction<select name="type"><option>Purchase</option><option>Sale</option></select></label>' +
      input('Quantity', 'qty', 1, 'type="number" min="1" step="1" required'),
    async (d) => {
      const res = await api('/api/products/' + encodeURIComponent(selected) + '/adjust', {
        method: 'POST',
        body: JSON.stringify({ type: d.type, qty: Number(d.qty) }),
      });
      if (res && res.state) state = res.state;
    }
  );
}
