const topbarInner = document.getElementById('topbarInner');
const mainWrap = document.getElementById('mainWrap');
const fabHost = document.getElementById('fabHost');
const footerNote = document.getElementById('footerNote');

let partyId = '';
let filter = '';
let authState = { checked: false, authenticated: false, username: '' };
let loginError = '';

function normalize() {
  state.parties ??= [];
  state.entries ??= [];
  state.products ??= [];
  state.log ??= [];
  state.accounts ??= { Cash: 0, Bank: 0 };
  state.shop ??= 'Bismillah Mobiles';
  state.email ??= '';
  state.phone ??= '';
}

const btn = (name, action, cls = '') =>
  '<button type="button" class="' + cls + '" data-act="' + esc(action) + '">' + esc(name) + '</button>';

const opt = (label, name, options) =>
  '<label>' +
  esc(label) +
  '<select name="' +
  name +
  '">' +
  options.map(([val, lbl]) => '<option value="' + esc(val) + '">' + esc(lbl) + '</option>').join('') +
  '</select></label>';

const nums = 'type="number" step="0.01" min="0.01" required';
const today = () =>
  new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const sum = (list, fn) => list.reduce((a, v) => a + fn(v), 0);
const balance = (p) => p.open + sum(state.entries.filter((e) => e.party === p.id), (e) => e.due);
const total = (t) => sum(state.entries.filter((e) => e.type === t), (e) => e.amount);

function homeTab(s) {
  return ['Parties', 'Transactions'].includes(s);
}

function page(s) {
  query = '';
  filter = '';
  if (s === 'Items') {
    backTarget = homeTab(screen) ? screen : 'Parties';
    go('items');
    return;
  }
  if (s === 'All Parties') {
    backTarget = homeTab(screen) ? screen : 'Parties';
    go('All Parties');
    return;
  }
  if (!homeTab(s)) {
    backTarget = homeTab(screen) ? screen : 'Parties';
  }
  go(s);
}

function lastPartyDate(p) {
  const list = state.entries.filter((e) => e.party === p.id);
  if (list.length) {
    const latest = list.reduce((best, cur) => (cur.date > best ? cur.date : best), list[0].date);
    return latest;
  }
  return p.date;
}

function entries(list, emptyText = 'No transactions yet.', addAction = '', addLabel = '') {
  return (
    list
      .slice()
      .reverse()
      .map(
        (e) =>
          '<div class="list-row"><div class="line"><strong>' +
          esc(e.type) +
          '</strong><b>' +
          money(e.amount) +
          '</b></div><div class="party-date">' +
          esc(
            [
              shortDate(e.date),
              state.parties.find((p) => p.id === e.party)?.name,
              e.note,
              e.channel,
            ]
              .filter(Boolean)
              .join(' · ')
          ) +
          '</div></div>'
      )
      .join('') ||
    '<div class="empty">' +
      esc(emptyText) +
      (addAction
        ? '<div style="margin-top:12px">' + btn(addLabel || 'Add', addAction, 'primary') + '</div>'
        : '') +
      '</div>'
  );
}

function title(t, action, label) {
  return '<div class="line pad"><h2>' + esc(t) + '</h2>' + (action ? btn(label, action, 'primary') : '') + '</div>';
}

function summary(label, v) {
  return '<div class="list-row line"><span>' + esc(label) + '</span><b>' + money(v) + '</b></div>';
}

function balanceText(n) {
  return n > 0 ? 'You’ll Get' : n < 0 ? 'You’ll Give' : 'Settled';
}

function getFilteredParties() {
  let list = state.parties.filter((p) => matchesPartyQuery(p, filter));
  if (partyFilter === 'get') list = list.filter((p) => balance(p) > 0);
  else if (partyFilter === 'give') list = list.filter((p) => balance(p) < 0);
  else if (partyFilter === 'settled') list = list.filter((p) => balance(p) === 0);

  if (partySort === 'name') {
    list = list.slice().sort((a, b) => a.name.localeCompare(b.name));
  } else if (partySort === 'balance') {
    list = list.slice().sort((a, b) => Math.abs(balance(b)) - Math.abs(balance(a)));
  } else {
    list = list.slice().sort((a, b) => String(lastPartyDate(b)).localeCompare(String(lastPartyDate(a))));
  }
  return list;
}

function allPartiesRowsHtml() {
  const list = getFilteredParties();
  if (!list.length) {
    if (!state.parties.length) {
      return (
        '<div class="empty">No parties yet.<div style="margin-top:12px">' +
        btn('Add party', 'New Party', 'primary') +
        '</div></div>'
      );
    }
    return '<div class="empty">No matching parties.</div>';
  }
  return list
    .map((p) => {
      const bal = balance(p);
      const cls = bal > 0 ? 'green' : bal < 0 ? 'pink' : '';
      const sub = bal > 0 ? 'You’ll Get' : bal < 0 ? 'You’ll Give' : '';
      return (
        '<button type="button" class="list-row" data-party="' +
        esc(p.id) +
        '"><div class="party-row">' +
        '<div><div class="party-name">' +
        esc(p.name) +
        '</div><div class="party-date">' +
        esc(shortDate(lastPartyDate(p))) +
        '</div></div>' +
        '<div class="party-amt"><b class="' +
        cls +
        '">' +
        money(Math.abs(bal)) +
        '</b>' +
        (sub ? '<small class="' + cls + '">' + sub + '</small>' : '') +
        '</div></div></button>'
      );
    })
    .join('');
}

function partyList() {
  return allPartiesRowsHtml();
}

function getLocalBrowserBackup() {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || (!parsed.products?.length && !parsed.parties?.length && !parsed.entries?.length)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function renderDrawerContent() {
  const chev = (k) => (drawerExpanded[k] ? ICONS.chevUp : ICONS.chevDown);
  const localAvail = Boolean(getLocalBrowserBackup());
  const dRow = (icon, label, actName, opts = {}) =>
    '<button type="button" class="drawer-item" data-act="' +
    esc(actName) +
    '">' +
    '<span class="d-ico">' +
    icon +
    '</span>' +
    '<span class="d-main">' +
    esc(label) +
    (opts.sub ? '<span class="d-sub">' + esc(opts.sub) + '</span>' : '') +
    '</span>' +
    (opts.ext ? '<span class="ext-pill">External</span>' : '') +
    (opts.dot ? '<span class="sync-dot" title="Synced with PostgreSQL"></span>' : '') +
    (opts.plus
      ? '<span class="drawer-plus" data-act="' + esc(opts.plus) + '" role="button" tabindex="0" aria-label="Add ' + esc(label) + '">＋</span>'
      : '') +
    (opts.chev ? '<span class="d-chev">' + opts.chev + '</span>' : '') +
    '</button>';

  drawer.innerHTML =
    '<div class="drawer-head">' +
    '<div class="shop-circle">' +
    ICONS.shop +
    '<span class="shop-dot">!</span></div>' +
    '<div class="drawer-co">' +
    '<b>' +
    esc(state.shop.toUpperCase()) +
    '</b>' +
    (state.email ? '<small>' + esc(state.email) + '</small>' : '') +
    '<button type="button" data-act="company">Change Company ›</button>' +
    '</div></div>' +
    '<div class="drawer-list">' +
    dRow(ICONS.parties, 'Parties', 'toggleDrawer:Parties', { chev: chev('Parties') }) +
    (drawerExpanded.Parties
      ? '<div class="drawer-sub">' +
        dRow(ICONS.userPlus, 'Party Details', 'All Parties') +
        dRow(ICONS.rupeeCircle, 'Loyalty Points', 'ext:Loyalty Points', { ext: true }) +
        dRow(ICONS.network, 'Vyapar Network', 'ext:Vyapar Network', { ext: true }) +
        '</div>'
      : '') +
    dRow(ICONS.items, 'Items', 'Items') +
    dRow(ICONS.dashboard, 'Business Dashboard', 'Business Dashboard') +
    dRow(ICONS.reports, 'Reports', 'Reports') +
    dRow(ICONS.sale, 'Sale', 'toggleDrawer:Sale', { chev: chev('Sale') }) +
    (drawerExpanded.Sale
      ? '<div class="drawer-sub">' +
        dRow(ICONS.sale, 'Sale Invoices', 'Sale') +
        dRow(ICONS.plusCircle, 'Add Sale', 'Add Sale') +
        dRow(ICONS.rupeeCircle, 'Take Payment', 'Take Payment') +
        '</div>'
      : '') +
    dRow(ICONS.purchase, 'Purchase', 'toggleDrawer:Purchase', { chev: chev('Purchase') }) +
    (drawerExpanded.Purchase
      ? '<div class="drawer-sub">' +
        dRow(ICONS.purchase, 'Purchase Bills', 'Purchase') +
        dRow(ICONS.plusCircle, 'Add Purchase', 'Add Purchase') +
        dRow(ICONS.rupeeCircle, 'Pay Party', 'Pay Party') +
        '</div>'
      : '') +
    '<div style="display:flex;align-items:center;background:#fff;padding-right:16px">' +
    '<button type="button" class="drawer-item" data-act="Expense" style="flex:1">' +
    '<span class="d-ico">' +
    ICONS.expense +
    '</span><span class="d-main">Expense</span></button>' +
    '<button type="button" class="drawer-plus" data-act="Add Expense" aria-label="Add Expense">＋</button>' +
    '</div>' +
    dRow(ICONS.bank, 'Cash & Bank', 'toggleDrawer:Cash & Bank', { chev: chev('Cash & Bank') }) +
    (drawerExpanded['Cash & Bank']
      ? '<div class="drawer-sub">' +
        dRow(ICONS.bank, 'Cash & Bank Accounts', 'Cash & Bank') +
        dRow(ICONS.rupeeCircle, 'Take Payment', 'Take Payment') +
        dRow(ICONS.rupeeCircle, 'Pay Party', 'Pay Party') +
        '</div>'
      : '') +
    dRow(ICONS.shop, 'My Online Store', 'My Online Store', { ext: true }) +
    '<hr class="drawer-sep">' +
    dRow(ICONS.sync, 'Sync & Share', 'Sync & Share', {
      sub: state.phone || 'PostgreSQL sync',
      dot: true,
    }) +
    dRow(ICONS.settings, 'Settings', 'Settings') +
    dRow(ICONS.backup, 'Backup/Restore', 'toggleDrawer:Backup/Restore', {
      sub: 'PostgreSQL active · Manual JSON backup',
      chev: chev('Backup/Restore'),
    }) +
    (drawerExpanded['Backup/Restore']
      ? '<div class="drawer-sub">' +
        dRow(ICONS.backup, 'Open Backup / Restore', 'Backup/Restore') +
        dRow(ICONS.backup, 'Download Backup (.json)', 'backup') +
        dRow(ICONS.backup, 'Restore Backup (.json)', 'restore') +
        (localAvail ? dRow(ICONS.sync, 'Import Browser Records', 'importLocal') : '') +
        '</div>'
      : '') +
    dRow(ICONS.plans, 'Plans & Pricing', 'Plans & Pricing') +
    '<hr class="drawer-sep">' +
    dRow(ICONS.logout, 'Sign out (' + authState.username + ')', 'logout') +
    '</div>';
}

function menu() {
  renderDrawerContent();
  if (!drawer.open) drawer.showModal();
}

drawer.onclick = (e) => {
  if (e.target === drawer && e.clientX > drawer.getBoundingClientRect().right) drawer.close();
};

function renderLogin() {
  document.body.classList.add('pale');
  topbarInner.innerHTML =
    '<span class="logo-pill">BM</span><span class="topbar-title upper">Bismillah Mobiles</span>';
  dock.style.display = 'none';
  fabHost.innerHTML = '';
  footerNote.textContent = 'Sign in to access Bismillah Mobiles';

  panel.innerHTML =
    '<div class="login-card">' +
    '<h2>Owner Sign In</h2>' +
    '<p class="muted">Sign in with your owner account to access Bismillah Mobiles.</p>' +
    (loginError ? '<div class="err">' + esc(loginError) + '</div>' : '') +
    '<form id="loginForm">' +
    input('Username', 'username', '', 'autocomplete="username" required') +
    input('Password', 'password', '', 'type="password" autocomplete="current-password" required') +
    '<div class="actions"><button class="primary" id="loginSubmit" style="width:100%">Sign In</button></div>' +
    '</form></div>';

  const loginForm = document.getElementById('loginForm');
  const loginSubmit = document.getElementById('loginSubmit');
  loginForm.onsubmit = async (e) => {
    e.preventDefault();
    loginError = '';
    loginSubmit.disabled = true;
    try {
      const fd = Object.fromEntries(new FormData(loginForm));
      const res = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: fd.username, password: fd.password }),
      });
      authState = { checked: true, authenticated: true, username: res.username };
      await refreshState();
      page('Parties');
    } catch (err) {
      loginError = err.message || 'Sign in failed.';
      render();
    } finally {
      if (loginSubmit) loginSubmit.disabled = false;
    }
  };
}

function setHeader(leftType, titleText, rightHtml = '', upper = false) {
  const leftBtn =
    leftType === 'menu'
      ? '<button type="button" class="icon-btn" data-act="menu" aria-label="Open menu">' + ICONS.menu + '</button>'
      : '<button type="button" class="icon-btn" data-act="goBack" aria-label="Go back">' + ICONS.back + '</button>';
  topbarInner.innerHTML =
    leftBtn +
    '<span class="topbar-title' +
    (upper ? ' upper' : '') +
    '">' +
    esc(titleText) +
    '</span>' +
    rightHtml;
}

function renderCategoriesTab() {
  const map = new Map();
  for (const p of state.products) {
    const cat = String(p.category || '').trim() || 'Uncategorized';
    const cur = map.get(cat) || { name: cat, count: 0, value: 0 };
    cur.count += 1;
    cur.value += Number(p.qty || 0) * Number(p.cost || 0);
    map.set(cat, cur);
  }
  const cats = [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  if (!cats.length) return '<div class="empty">No categories yet. Add a category to any item.</div>';
  return (
    '<div class="surface">' +
    cats
      .map(
        (c) =>
          '<button type="button" class="list-row" data-item-cat="' +
          esc(c.name === 'Uncategorized' ? '' : c.name) +
          '"><div class="line"><div><strong>' +
          esc(c.name) +
          '</strong><div class="party-date">' +
          c.count +
          ' item(s)</div></div><b>' +
          money(c.value) +
          '</b></div></button>'
      )
      .join('') +
    '</div>'
  );
}

function renderUnitsTab() {
  const map = new Map();
  for (const p of state.products) {
    const unit = String(p.unit || 'Piece').trim() || 'Piece';
    map.set(unit, (map.get(unit) || 0) + 1);
  }
  const units = [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  if (!units.length) return '<div class="empty">No units yet. Add an item to see its unit.</div>';
  return (
    '<div class="surface">' +
    units
      .map(
        ([u, cnt]) =>
          '<div class="list-row line"><strong>' +
          esc(u) +
          '</strong><span class="muted">' +
          cnt +
          ' item(s)</span></div>'
      )
      .join('') +
    '</div>'
  );
}

function render() {
  if (!authState.checked) {
    document.body.classList.remove('pale');
    topbarInner.innerHTML =
      '<span class="logo-pill">BM</span><span class="topbar-title upper">Bismillah Mobiles</span>';
    dock.style.display = 'none';
    fabHost.innerHTML = '';
    panel.innerHTML = '<div class="empty">Checking session…</div>';
    return;
  }

  if (!authState.authenticated) {
    renderLogin();
    return;
  }

  if (dataState.status === 'loading' || dataState.status === 'idle') {
    document.body.classList.add('pale');
    setHeader('menu', state.shop, '', true);
    dock.style.display = 'none';
    fabHost.innerHTML = '';
    footerNote.textContent = 'Loading database records…';
    panel.innerHTML = '<div class="empty">Loading store records…</div>';
    return;
  }

  if (dataState.status === 'error') {
    document.body.classList.add('pale');
    setHeader('menu', state.shop, '', true);
    dock.style.display = 'none';
    fabHost.innerHTML = '';
    footerNote.textContent = 'Connection error';
    panel.innerHTML =
      '<div class="card" style="margin:12px">' +
      '<h2>Could not load store data</h2>' +
      '<p class="err">' +
      esc(dataState.error || 'Failed to reach the server.') +
      '</p>' +
      '<div class="btn-row">' +
      btn('Retry', 'sync', 'primary') +
      '</div></div>';
    return;
  }

  normalize();
  const isHome = homeTab(screen);
  const paleScreens = [
    'Parties',
    'Transactions',
    'All Parties',
    'Business Dashboard',
    'Reports',
    'reportDetail',
    'Cash & Bank',
    'Sale',
    'Purchase',
    'Expense',
    'party',
  ];
  document.body.classList.toggle('pale', paleScreens.includes(screen));
  fabHost.innerHTML = '';
  dock.style.display = isHome ? 'flex' : 'none';
  if (isHome) {
    dock.innerHTML =
      btn('Take Payment', 'Take Payment', 'primary') +
      '<button type="button" class="dock-plus" data-act="quick" aria-label="Quick add">＋</button>' +
      btn('Add Sale', 'Add Sale', 'red');
  }
  footerNote.textContent = 'Synced with Bismillah Mobiles server · Owner: ' + authState.username;

  const localBackup = getLocalBrowserBackup();
  const emptyStore =
    !state.products.length && !state.parties.length && !state.entries.length;

  if (isHome) {
    setHeader(
      'menu',
      state.shop,
      '<button type="button" class="icon-btn" data-act="Sync & Share" aria-label="Sync and Share">' +
        ICONS.sync +
        '</button>',
      true
    );
    const homeTabsHtml =
      '<div class="home-tabs">' +
      btn('Parties', 'All Parties', '') +
      btn('Transactions', 'Transactions', screen === 'Transactions' ? 'active' : '') +
      btn('Items', 'Items', '') +
      '</div>';

    const homeOverview =
      '<div class="home-wrap">' +
      '<div class="banner">Store overview</div>' +
      (emptyStore && localBackup
        ? '<div class="notice"><div class="line"><span>Found existing records saved in this browser.</span>' +
          btn('Import now', 'importLocal', 'primary') +
          '</div></div>'
        : '') +
      '<div class="cards-2">' +
      '<div class="card" data-act="PartiesGet" role="button" tabindex="0"><small class="muted">↓ You’ll Get</small><strong class="green">' +
      money(sum(state.parties, (p) => Math.max(0, balance(p)))) +
      '</strong></div>' +
      '<div class="card" data-act="PartiesGive" role="button" tabindex="0"><small class="muted">↑ You’ll Give</small><strong class="pink">' +
      money(sum(state.parties, (p) => Math.max(0, -balance(p)))) +
      '</strong></div></div>' +
      homeTabsHtml +
      '</div>';

    if (screen === 'Parties') {
      panel.innerHTML =
        homeOverview +
        '<div class="search-wrap" style="padding-top:0">' +
        '<label class="search-field-label" for="homePartySearch">Search parties by name or phone</label>' +
        '<div class="search-row"><div class="search-box">' +
        ICONS.search +
        '<input id="homePartySearch" type="search" value="' +
        esc(filter) +
        '"></div>' +
        btn('+ New Party', 'New Party', 'primary') +
        '</div></div>' +
        '<div class="surface" id="partyRows">' +
        allPartiesRowsHtml() +
        '</div>';
      const inp = document.getElementById('homePartySearch');
      inp.oninput = (e) => {
        filter = e.target.value;
        document.getElementById('partyRows').innerHTML = allPartiesRowsHtml();
      };
      inp.onsearch = inp.oninput;
      return;
    }

    panel.innerHTML =
      homeOverview +
      '<div class="surface">' +
      entries(state.entries, 'No transactions yet.', 'quick', 'Add transaction') +
      (state.log.some((t) => !t.entry)
        ? '<div class="pad" style="font-weight:700">Stock adjustments</div>' + ledgerLegacy()
        : '') +
      '</div>';
    return;
  }

  if (screen === 'All Parties') {
    setHeader(
      'back',
      'All Parties',
      '<button type="button" class="icon-btn" data-act="partyOverflow" aria-label="Party options">' +
        ICONS.dots +
        '</button>'
    );
    const filterLabelMap = {
      all: 'All',
      get: "You'll Get",
      give: "You'll Give",
      settled: 'Settled (₹ 0.00)',
    };
    panel.innerHTML =
      '<div class="search-wrap">' +
      '<label class="search-field-label" for="partySearchInput">Search parties by name or phone</label>' +
      '<div class="search-box">' +
      ICONS.search +
      '<input id="partySearchInput" type="search" aria-label="Search Parties" value="' +
      esc(filter) +
      '">' +
      '<span class="search-divider"></span>' +
      '<button type="button" class="filter-btn" data-act="togglePartyFilter" aria-label="Filter parties">' +
      ICONS.filter +
      '</button></div></div>' +
      (partyFilterOpen || partyFilter !== 'all'
        ? '<div class="chips">' +
          ['all', 'get', 'give', 'settled']
            .map(
              (f) =>
                '<button type="button" class="chip' +
                (partyFilter === f ? ' active' : '') +
                '" data-party-filter="' +
                f +
                '">' +
                esc(filterLabelMap[f]) +
                '</button>'
            )
            .join('') +
          '</div>'
        : '') +
      '<div class="surface" id="partyRows">' +
      allPartiesRowsHtml() +
      '</div>';

    fabHost.innerHTML =
      '<button type="button" class="fab-center" data-act="New Party">' +
      ICONS.userPlus +
      '<span>Add new party</span></button>';

    const inp = document.getElementById('partySearchInput');
    inp.oninput = (e) => {
      filter = e.target.value;
      document.getElementById('partyRows').innerHTML = allPartiesRowsHtml();
    };
    inp.onsearch = inp.oninput;
    return;
  }

  if (screen === 'items') {
    setHeader(
      'back',
      'Items',
      '<button type="button" class="icon-btn" data-act="Settings" aria-label="Item settings">' +
        ICONS.settings +
        '</button>' +
        '<button type="button" class="icon-btn" data-act="itemFilterModal" aria-label="Filter items">' +
        ICONS.filter +
        '</button>' +
        '<button type="button" class="icon-btn" data-act="itemOverflow" aria-label="More options">' +
        ICONS.dots +
        '</button>'
    );

    const tabsHtml =
      '<div class="subtabs">' +
      ['PRODUCT', 'SERVICE', 'CATEGORIES', 'UNIT']
        .map(
          (t) =>
            '<button type="button" class="' +
            (itemTab === t ? 'active' : '') +
            '" data-item-tab="' +
            t +
            '">' +
            t +
            '</button>'
        )
        .join('') +
      '</div>';

    const imStrip =
      '<button type="button" class="indiamart-strip" data-act="ext:IndiaMART">' +
      '<span>Search Products &amp; Sellers Online on <span class="im-brand"><span class="im-badge">M</span>indiamart</span></span>' +
      ICONS.chevRight +
      '</button>';

    if (itemTab === 'CATEGORIES') {
      panel.innerHTML = tabsHtml + imStrip + renderCategoriesTab();
      fabHost.innerHTML =
        '<button type="button" class="fab-center" data-act="New Item">' +
        ICONS.plusCircle +
        '<span>Add Product</span></button>';
      return;
    }

    if (itemTab === 'UNIT') {
      panel.innerHTML = tabsHtml + imStrip + renderUnitsTab();
      fabHost.innerHTML =
        '<button type="button" class="fab-center" data-act="New Item">' +
        ICONS.plusCircle +
        '<span>Add Product</span></button>';
      return;
    }

    const activeFilterChips =
      itemStockFilter !== 'all' || itemCategoryFilter
        ? '<div class="chips" style="padding-top:8px">' +
          (itemStockFilter !== 'all'
            ? '<button type="button" class="chip active" data-clear-item-filter="stock">Stock: ' +
              (itemStockFilter === 'in' ? 'In Stock' : 'Out of Stock') +
              ' ×</button>'
            : '') +
          (itemCategoryFilter
            ? '<button type="button" class="chip active" data-clear-item-filter="cat">Category: ' +
              esc(itemCategoryFilter) +
              ' ×</button>'
            : '') +
          '</div>'
        : '';

    panel.innerHTML =
      tabsHtml +
      imStrip +
      '<div class="search-wrap">' +
      '<label class="search-field-label" for="searchBox">Search items by name, description, category, or code</label>' +
      '<div class="search-row">' +
      '<div class="search-box">' +
      ICONS.search +
      '<input id="searchBox" type="search" aria-label="Search Items by Name, Description, Category, or Code" value="' +
      esc(query) +
      '"></div>' +
      '<button type="button" class="square-btn" data-act="barcodeScan" aria-label="Scan or enter barcode">' +
      ICONS.barcode +
      '</button>' +
      '</div></div>' +
      activeFilterChips +
      '<div class="surface" id="list">' +
      rows() +
      '</div>';

    fabHost.innerHTML =
      '<button type="button" class="fab-center" data-act="' +
      (itemTab === 'SERVICE' ? 'New Service' : 'New Item') +
      '">' +
      ICONS.plusCircle +
      '<span>' +
      (itemTab === 'SERVICE' ? 'Add Service' : 'Add Product') +
      '</span></button>';

    const sb = document.getElementById('searchBox');
    sb.oninput = (e) => {
      query = e.target.value;
      document.getElementById('list').innerHTML = rows();
    };
    sb.onsearch = sb.oninput;
    return;
  }

  if (screen === 'Business Dashboard') {
    setHeader('back', 'Business Dashboard');
    panel.innerHTML = renderDashboardView();
    return;
  }

  if (screen === 'Reports') {
    setHeader(
      'back',
      'Reports',
      '<button type="button" class="icon-btn" data-act="toggleReportSearch" aria-label="Search reports">' +
        ICONS.search +
        '</button>'
    );
    panel.innerHTML = renderReportsView();
    const rs = document.getElementById('repSearchInput');
    if (rs) {
      rs.focus();
      rs.oninput = (e) => {
        reportSearch = e.target.value;
        render();
      };
    }
    return;
  }

  if (screen === 'reportDetail') {
    const label =
      REPORT_GROUPS.flatMap((g) => g.items).find((x) => x.key === reportKey)?.label || 'Report';
    setHeader('back', label);
    panel.innerHTML = renderReportDetailView();
    const rps = document.getElementById('repPartySelect');
    if (rps) {
      rps.onchange = (e) => {
        selectedReportParty = e.target.value;
        render();
      };
    }
    return;
  }

  if (screen === 'detail') {
    const p = product();
    if (!p) {
      page('Items');
      return;
    }
    setHeader('back', p.name, btn('Edit', 'Edit item', 'plain'));
    const photoHtml =
      typeof p.photo === 'string' && /^data:image\/(jpeg|png|webp|gif);base64,/.test(p.photo)
        ? '<p><img class="photo" src="' + esc(p.photo) + '" alt="' + esc(p.name) + '"></p>'
        : '';
    const metaText = [
      p.kind,
      p.unit,
      p.hsn && 'HSN/SAC ' + p.hsn,
      p.batch && 'Batch ' + p.batch,
      p.serial && 'Serial ' + p.serial,
      p.basis,
    ]
      .filter(Boolean)
      .join(' · ');

    panel.innerHTML =
      '<div class="pad card" style="margin:12px">' +
      '<h2 style="margin-bottom:4px">' +
      esc(p.name) +
      '</h2>' +
      (p.desc ? '<p class="muted" style="margin:4px 0 12px">' + esc(p.desc) + '</p>' : '') +
      '<div class="item-stats">' +
      stat('Sale Price', money(p.sale)) +
      stat('Purchase Price', money(p.cost)) +
      stat('In Stock', '<span class="' + (p.qty > 0 ? 'green' : 'pink') + '">' + qtyFmt(p.qty) + '</span>') +
      stat('Stock Value', money(p.cost * p.qty)) +
      stat('Item Code', esc(p.code || '—')) +
      stat('Category', esc(p.category || '—')) +
      '</div>' +
      photoHtml +
      (metaText ? '<p class="muted" style="margin-top:10px">' + esc(metaText) + '</p>' : '') +
      '<div class="btn-row">' +
      btn('Export item', 'exportItem') +
      btn('Adjust Stock', 'stock', 'primary') +
      '</div></div>' +
      '<div class="pad" style="padding-bottom:6px;font-weight:700">Stock transactions</div>' +
      '<div class="surface">' +
      ledger(p.id) +
      '</div>';
    return;
  }

  if (screen === 'party') {
    const p = state.parties.find((x) => x.id === partyId);
    if (!p) {
      page('All Parties');
      return;
    }
    setHeader('back', p.name, btn('Edit', 'editParty', 'plain'));
    const bal = balance(p);
    const cls = bal > 0 ? 'green' : bal < 0 ? 'pink' : '';
    panel.innerHTML =
      '<div class="card" style="margin:12px">' +
      (p.phone ? '<div class="muted" style="margin-bottom:6px">Phone · ' + esc(p.phone) + '</div>' : '') +
      '<div class="line"><span>' +
      balanceText(bal) +
      '</span><b class="' +
      cls +
      '" style="font-size:18px">' +
      money(Math.abs(bal)) +
      '</b></div>' +
      '<div class="btn-row" style="margin-bottom:0">' +
      btn('Take Payment', 'Take Payment', 'primary') +
      btn('Pay Party', 'Pay Party') +
      '</div></div>' +
      '<div class="surface">' +
      entries(state.entries.filter((e) => e.party === p.id)) +
      '</div>';
    return;
  }

  if (['Sale', 'Purchase', 'Expense'].includes(screen)) {
    setHeader('back', screen, btn('＋ Add', 'Add ' + screen, 'plain'));
    panel.innerHTML =
      '<div class="surface" style="margin-top:10px">' +
      entries(
        state.entries.filter((e) => e.type === screen),
        'No ' + screen.toLowerCase() + ' records yet.',
        'Add ' + screen,
        'Add ' + screen
      ) +
      '</div>';
    return;
  }

  if (screen === 'Cash & Bank') {
    setHeader('back', 'Cash & Bank');
    panel.innerHTML =
      '<div class="card" style="margin:12px">' +
      '<div class="cb-grid" style="margin-top:0">' +
      '<div class="cb-box"><small>Bank Balance</small><b class="' +
      ((state.accounts?.Bank ?? 0) >= 0 ? 'green' : 'pink') +
      '">' +
      money(state.accounts?.Bank ?? 0) +
      '</b></div>' +
      '<div class="cb-box"><small>Cash In-Hand</small><b class="' +
      ((state.accounts?.Cash ?? 0) >= 0 ? 'green' : 'pink') +
      '">' +
      money(state.accounts?.Cash ?? 0) +
      '</b></div></div>' +
      '<div class="btn-row" style="margin-bottom:0">' +
      btn('Take Payment', 'Take Payment', 'primary') +
      btn('Pay Party', 'Pay Party') +
      '</div></div>' +
      '<div class="surface">' +
      entries(state.entries.filter((e) => e.cash)) +
      '</div>';
    return;
  }

  if (screen === 'My Online Store') {
    setHeader('back', 'My Online Store');
    panel.innerHTML =
      '<div class="pad"><div class="notice"><b>External Integration Notice</b><br>Publishing a live online storefront requires connecting an external e-commerce integration. Below is your local store catalogue ready for CSV export.</div>' +
      '<div class="btn-row">' +
      btn('Share catalogue CSV', 'catalog', 'primary') +
      (!state.products.length ? btn('Add first item', 'New Item') : '') +
      '</div></div>' +
      '<div class="surface">' +
      (state.products
        .map(
          (p) =>
            '<div class="list-row line"><span>' +
            esc(p.name) +
            '</span><b>' +
            money(p.sale) +
            '</b></div>'
        )
        .join('') || '<div class="empty">No items in catalogue yet.</div>') +
      '</div>';
    return;
  }

  if (screen === 'Settings') {
    setHeader('back', 'Settings');
    panel.innerHTML =
      '<div class="card" style="margin:12px">' +
      '<div class="line"><span>Company Name</span><b>' +
      esc(state.shop) +
      '</b></div>' +
      '<div class="line" style="margin-top:8px"><span>Company Email</span><b>' +
      esc(state.email || 'Not set') +
      '</b></div>' +
      '<div class="line" style="margin-top:8px"><span>Phone</span><b>' +
      esc(state.phone || 'Not set') +
      '</b></div>' +
      '<div class="line" style="margin-top:8px"><span>Currency</span><b>Indian rupee (₹)</b></div>' +
      '<div class="line" style="margin-top:8px"><span>Owner Account</span><b>' +
      esc(authState.username) +
      '</b></div>' +
      '<div class="btn-row">' +
      btn('Company settings', 'company', 'primary') +
      btn('Backup / Restore', 'Backup/Restore') +
      btn('Sign out', 'logout') +
      '</div></div>';
    return;
  }

  if (screen === 'Backup/Restore' || screen === 'Sync & Share') {
    setHeader('back', screen, btn('Sync now', 'sync', 'plain'));
    panel.innerHTML =
      '<div class="card" style="margin:12px">' +
      '<p class="muted" style="margin-top:0">Your inventory, parties, and accounts sync automatically through PostgreSQL across phone and laptop. Download a JSON backup or restore/import records anytime.</p>' +
      '<div class="btn-row">' +
      btn('Download backup', 'backup', 'primary') +
      btn('Restore backup', 'restore') +
      (localBackup ? btn('Import from this browser', 'importLocal') : '') +
      btn('Share catalogue', 'catalog') +
      '</div></div>';
    return;
  }

  if (screen === 'Plans & Pricing') {
    setHeader('back', 'Plans & Pricing');
    panel.innerHTML =
      '<div class="card" style="margin:12px"><p style="margin:0">Your Bismillah Mobiles Store app runs on your own Node.js + PostgreSQL instance with no subscription fees.</p></div>';
    return;
  }

  setHeader('back', screen);
  panel.innerHTML =
    '<div class="card" style="margin:12px"><p style="margin-top:0">Use Backup/Restore to export or import store records.</p>' +
    btn('Download backup', 'backup', 'primary') +
    '</div>';
}

function ledgerLegacy() {
  return state.log
    .filter((t) => !t.entry)
    .slice()
    .reverse()
    .map(
      (t) =>
        '<div class="list-row">' +
        esc(t.type) +
        ' · ' +
        esc(t.name) +
        ' · ' +
        esc(t.change) +
        '</div>'
    )
    .join('');
}

function partyForm(p) {
  openForm(
    p ? 'Edit party' : 'New party',
    input('Party name', 'name', p?.name, 'required') +
      input('Phone number', 'phone', p?.phone, 'type="tel"') +
      input(
        'Opening balance (₹)',
        'amount',
        Math.abs(p?.open || 0),
        'type="number" min="0" step="0.01" required'
      ) +
      opt(
        'Balance type',
        'sign',
        p?.open < 0
          ? [
              [-1, 'You’ll Give'],
              [1, 'You’ll Get'],
            ]
          : [
              [1, 'You’ll Get'],
              [-1, 'You’ll Give'],
            ]
      ),
    async (d) => {
      if (!d.name.trim()) throw Error('Enter a party name.');
      const open = Number(d.amount) * Number(d.sign);
      const url = p ? '/api/parties/' + encodeURIComponent(p.id) : '/api/parties';
      const method = p ? 'PUT' : 'POST';
      const res = await api(url, {
        method,
        body: JSON.stringify({
          name: d.name.trim(),
          phone: d.phone.trim(),
          open,
          date: p?.date || today(),
        }),
      });
      if (res && res.state) state = res.state;
    }
  );
}

function transaction(type) {
  const trade = ['Sale', 'Purchase'].includes(type);
  const expense = type === 'Expense';
  const payment = !expense && !trade;

  if (trade && !state.products.length) {
    alert('Add an item before recording a ' + type.toLowerCase() + '.');
    edit();
    return;
  }
  if (payment && !state.parties.length) {
    alert('Add the customer or supplier first.');
    partyForm();
    return;
  }

  const partyOptions = state.parties.map((p) => [p.id, p.name]);
  openForm(
    type,
    (expense ? '' : opt('Party', 'party', payment ? partyOptions : [['', 'Walk-in / cash'], ...partyOptions])) +
      (trade
        ? opt(
            'Item',
            'item',
            state.products.map((p) => [p.id, p.name])
          ) +
          input('Quantity', 'qty', 1, 'type="number" step="1" min="1" required') +
          input(
            'Unit price (₹)',
            'rate',
            type === 'Sale' ? state.products[0].sale : state.products[0].cost,
            'type="number" step="0.01" min="0" required'
          )
        : input('Amount (₹)', 'amount', '', nums)) +
      opt('Account', 'channel', [
        ['Cash', 'Cash'],
        ['Bank', 'Bank'],
        ...(trade ? [['Credit', 'On credit']] : []),
      ]) +
      input(expense ? 'Expense category or description' : 'Note', 'note', '', expense ? 'required' : '') +
      input('Date', 'date', today(), 'type="date" required'),
    async (d) => {
      if (d.channel === 'Credit' && !d.party) {
        throw Error('Select a party for a credit transaction.');
      }
      const payload = {
        type,
        party: d.party || '',
        channel: d.channel,
        note: d.note || '',
        date: d.date,
      };
      if (trade) {
        payload.item = d.item;
        payload.qty = Number(d.qty);
        payload.rate = Number(d.rate);
      } else {
        payload.amount = Number(d.amount);
      }
      const res = await api('/api/transactions', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (res && res.state) state = res.state;
    }
  );

  if (trade && form.elements.item) {
    form.elements.item.onchange = (e) => {
      const p = state.products.find((x) => x.id === e.target.value);
      if (p) form.elements.rate.value = type === 'Sale' ? p.sale : p.cost;
    };
  }
  if (screen === 'party' && form.elements.party) {
    form.elements.party.value = partyId;
  }
}

function openBarcodeModal() {
  const canScan = typeof window !== 'undefined' && 'BarcodeDetector' in window && navigator.mediaDevices?.getUserMedia;
  openForm(
    'Barcode Lookup',
    '<p class="muted" style="margin-top:0">Enter a barcode / item code below' +
      (canScan ? ' or scan with your device camera.' : ' (camera scanning is unavailable in this browser).') +
      '</p>' +
      (canScan
        ? '<div class="btn-row"><button type="button" class="primary" id="startCamScan">Scan with Camera</button></div><video id="camPreview" class="cam-preview" hidden playsinline></video>'
        : '') +
      input('Barcode / Item code', 'barcode', query, 'id="manualBarcodeInput" autofocus') +
      '<div id="barcodeMatches" class="surface" style="margin-top:8px"></div>',
    async (d) => {
      query = String(d.barcode || '').trim();
      itemTab = 'PRODUCT';
    },
    { saveLabel: 'Apply Search' }
  );

  const manualInput = document.getElementById('manualBarcodeInput');
  const matchBox = document.getElementById('barcodeMatches');
  const renderMatches = () => {
    const q = manualInput.value.trim().toLowerCase();
    if (!q) {
      matchBox.innerHTML = '<div class="muted" style="padding:10px">Type a code to preview matching items.</div>';
      return;
    }
    const hits = state.products.filter((p) => matchesItemQuery(p, q)).slice(0, 5);
    matchBox.innerHTML =
      hits
        .map(
          (p) =>
            '<div class="list-row line"><span><b>' +
            esc(p.name) +
            '</b><br><small class="muted">' +
            esc(p.code || 'No code') +
            '</small></span><span>' +
            money(p.sale) +
            '</span></div>'
        )
        .join('') || '<div class="muted" style="padding:10px">No matching items found.</div>';
  };
  manualInput.oninput = renderMatches;
  renderMatches();

  const scanBtn = document.getElementById('startCamScan');
  if (scanBtn) {
    let stream = null;
    const stopCam = () => {
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
        stream = null;
      }
    };
    modal.addEventListener('close', stopCam, { once: true });
    scanBtn.onclick = async () => {
      try {
        const video = document.getElementById('camPreview');
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        video.srcObject = stream;
        video.hidden = false;
        await video.play();
        const detector = new window.BarcodeDetector();
        const tick = async () => {
          if (!modal.open || !stream) return;
          try {
            const codes = await detector.detect(video);
            if (codes.length && codes[0].rawValue) {
              manualInput.value = codes[0].rawValue;
              renderMatches();
              stopCam();
              video.hidden = true;
              return;
            }
          } catch {}
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      } catch {
        alert('Camera scanning could not start. Please enter the barcode manually above.');
      }
    };
  }
}

function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function csv(rowsList) {
  return rowsList
    .map((row) => row.map((v) => '"' + String(v ?? '').replace(/"/g, '""') + '"').join(','))
    .join('\r\n');
}

function validateBackup(d) {
  const valid = (v, fields) => v && fields.every((k) => typeof v[k] === 'string');
  const num = (v, fields) => fields.every((k) => Number.isFinite(v[k]));
  if (
    !Array.isArray(d.products) ||
    !d.products.every(
      (p) =>
        valid(p, ['id', 'name', 'category', 'code', 'desc']) &&
        /^[\w-]+$/.test(p.id) &&
        num(p, ['cost', 'qty', 'sale'])
    ) ||
    !Array.isArray(d.log) ||
    !d.log.every((t) => valid(t, ['id', 'name', 'type']) && num(t, ['change', 'date'])) ||
    !(d.parties ?? []).every(
      (p) => valid(p, ['id', 'name', 'phone']) && /^[\w-]+$/.test(p.id) && num(p, ['open'])
    ) ||
    !(d.entries ?? []).every(
      (e) => valid(e, ['type', 'note', 'date', 'channel']) && num(e, ['amount', 'due', 'cash'])
    ) ||
    typeof (d.shop ?? '') !== 'string'
  ) {
    throw Error('Invalid backup');
  }
}

async function importBackupObject(d, confirmMessage) {
  validateBackup(d);
  if (!confirm(confirmMessage)) return;
  const res = await api('/api/restore', {
    method: 'POST',
    body: JSON.stringify(d),
  });
  if (res && res.state) state = res.state;
  page('Parties');
}

async function act(a) {
  if (a.startsWith('toggleDrawer:')) {
    const keyName = a.slice('toggleDrawer:'.length);
    drawerExpanded[keyName] = !drawerExpanded[keyName];
    renderDrawerContent();
    return;
  }

  if (drawer.open) drawer.close();

  if (a.startsWith('ext:')) {
    const serviceName = a.slice(4);
    const isIm = serviceName === 'IndiaMART';
    openForm(
      serviceName + ' · External Integration',
      '<div class="notice"><b>External Integration Required</b><br>' +
        esc(serviceName) +
        ' is a third-party external service and is not included inside this local store database.</div>' +
        (isIm
          ? '<p><a href="https://www.indiamart.com/" target="_blank" rel="noopener noreferrer">Open IndiaMART in a new tab ↗</a></p>'
          : ''),
      null,
      { infoOnly: true }
    );
    return;
  }

  if (a === 'menu') return menu();
  if (a === 'goBack') {
    if (screen === 'reportDetail') {
      go('Reports');
      return;
    }
    if (screen === 'detail') {
      go('items');
      return;
    }
    if (screen === 'party') {
      go('All Parties');
      return;
    }
    go(backTarget && homeTab(backTarget) ? backTarget : 'Parties');
    return;
  }
  if (a === 'PartiesGet') {
    partyFilter = 'get';
    partyFilterOpen = true;
    page('All Parties');
    return;
  }
  if (a === 'PartiesGive') {
    partyFilter = 'give';
    partyFilterOpen = true;
    page('All Parties');
    return;
  }
  if (a === 'togglePartyFilter') {
    partyFilterOpen = !partyFilterOpen;
    render();
    return;
  }
  if (a === 'partyOverflow') {
    openForm(
      'Party List Options',
      opt('Sort parties by', 'sort', [
        ['recent', 'Last transaction date'],
        ['name', 'Party name (A–Z)'],
        ['balance', 'Highest balance'],
      ].map(([v, l]) => [v, l])),
      async (d) => {
        partySort = d.sort;
      },
      { saveLabel: 'Apply' }
    );
    if (form.elements.sort) form.elements.sort.value = partySort;
    return;
  }
  if (a === 'itemFilterModal') {
    openForm(
      'Filter Items',
      opt('Stock availability', 'stock', [
        ['all', 'All items'],
        ['in', 'In stock (> 0)'],
        ['out', 'Out of stock (0)'],
      ]),
      async (d) => {
        itemStockFilter = d.stock;
      },
      { saveLabel: 'Apply' }
    );
    if (form.elements.stock) form.elements.stock.value = itemStockFilter;
    return;
  }
  if (a === 'itemOverflow') {
    openForm(
      'Items Options',
      '<div class="btn-row">' +
        btn('Export Catalogue CSV', 'catalog', 'primary') +
        btn('Add Product', 'New Item') +
        btn('Add Service', 'New Service') +
        '</div>',
      null,
      { infoOnly: true }
    );
    return;
  }
  if (a === 'barcodeScan') return openBarcodeModal();
  if (a === 'toggleReportSearch') {
    reportSearchOpen = !reportSearchOpen;
    if (!reportSearchOpen) reportSearch = '';
    render();
    return;
  }
  if (a === 'dismissTutorial') {
    const res = await api('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ reportsTutorialDismissed: true }),
    });
    if (res) state = res;
    render();
    return;
  }
  if (a === 'watchTutorial') {
    openReportsTutorialModal();
    return;
  }
  if (a === 'logout') {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    authState = { checked: true, authenticated: false, username: '' };
    state = emptyStoreState();
    dataState = { status: 'idle', error: '' };
    loginError = '';
    render();
    return;
  }
  if (a === 'sync') {
    dataState = { status: 'loading', error: '' };
    render();
    try {
      await refreshState();
    } catch {}
    render();
    return;
  }
  if (a === 'quick') {
    drawer.innerHTML =
      '<div class="drawer-head"><div class="drawer-co"><b>Add transaction</b><small>Choose an action</small></div></div>' +
      '<div class="drawer-list">' +
      ['New Item', 'New Party', 'Add Sale', 'Add Purchase', 'Add Expense', 'Take Payment', 'Pay Party']
        .map((s) => '<button type="button" class="drawer-item" data-act="' + esc(s) + '">' + esc(s) + '</button>')
        .join('') +
      '</div>';
    drawer.showModal();
    return;
  }
  if (a === 'New Item') return edit(null, 'Product');
  if (a === 'New Service') return edit(null, 'Service');
  if (a === 'Edit item') return edit(product());
  if (a === 'stock') return adjustStock();
  if (a === 'exportItem') {
    const p = product();
    if (!p) return;
    return download(
      'item.csv',
      csv([
        ['Item', 'Barcode', 'Sale price', 'Purchase price', 'Stock'],
        [p.name, p.code, p.sale, p.cost, p.qty],
        [],
        ['Transaction', 'Date', 'Quantity'],
        ...state.log
          .filter((t) => t.id === p.id)
          .map((t) => [t.type, new Date(t.date).toLocaleDateString(), t.change]),
      ]),
      'text/csv'
    );
  }
  if (a === 'New Party' || a === 'editParty') {
    return partyForm(a === 'editParty' ? state.parties.find((p) => p.id === partyId) : null);
  }
  if (a.startsWith('Add ') || ['Take Payment', 'Pay Party'].includes(a)) {
    return transaction(a.replace(/^Add /, ''));
  }
  if (a === 'company') {
    return openForm(
      'Company settings',
      input('Company name', 'shop', state.shop, 'required') +
        input('Company email (optional)', 'email', state.email, 'type="email"') +
        input('Company phone (optional)', 'phone', state.phone, 'type="tel"'),
      async (d) => {
        if (!d.shop.trim()) throw Error('Enter the company name.');
        const res = await api('/api/settings', {
          method: 'PUT',
          body: JSON.stringify({
            shop: d.shop.trim(),
            email: d.email.trim(),
            phone: d.phone.trim(),
          }),
        });
        if (res) state = res;
      }
    );
  }
  if (a === 'backup') {
    try {
      const backup = await api('/api/backup');
      download('store-backup.json', JSON.stringify(backup, null, 2), 'application/json');
    } catch (err) {
      alert(err.message || 'Could not download backup.');
    }
    return;
  }
  if (a === 'restore') {
    const f = document.createElement('input');
    f.type = 'file';
    f.accept = '.json,application/json';
    f.onchange = async () => {
      try {
        const d = JSON.parse(await f.files[0].text());
        await importBackupObject(d, 'Replace the server store records with this backup?');
      } catch (e) {
        alert(e.message || 'Could not restore this backup. Check the JSON file.');
      }
    };
    f.click();
    return;
  }
  if (a === 'importLocal') {
    const d = getLocalBrowserBackup();
    if (!d) {
      alert('No local browser records were found.');
      return;
    }
    try {
      await importBackupObject(
        d,
        'Import your existing browser records into the synced PostgreSQL database? This replaces current server records.'
      );
    } catch (e) {
      alert(e.message || 'Could not import browser records.');
    }
    return;
  }
  if (a === 'export') {
    return download(
      'transactions.csv',
      csv([
        ['Date', 'Type', 'Party', 'Description', 'Amount', 'Account'],
        ...state.entries.map((e) => [
          e.date,
          e.type,
          state.parties.find((p) => p.id === e.party)?.name,
          e.note,
          e.amount,
          e.channel,
        ]),
      ]),
      'text/csv'
    );
  }
  if (a === 'catalog') {
    return download(
      'store-catalogue.csv',
      csv([
        ['Item', 'Category', 'Sale price (INR)', 'In stock'],
        ...state.products.map((p) => [p.name, p.category, p.sale, p.qty]),
      ]),
      'text/csv'
    );
  }
  page(a);
}

function edit(old, defaultKind = 'Product') {
  const p = old || {};
  const kindVal = p.kind || defaultKind;
  const number = 'type="number" min="0" step="0.01" required';
  let photo = p.photo || '';

  openForm(
    old ? 'Edit Item' : kindVal === 'Service' ? 'New Service' : 'New Item',
    opt(
      'Item type',
      'kind',
      (kindVal === 'Service' ? ['Service', 'Product'] : ['Product', 'Service']).map((v) => [v, v])
    ) +
      input('Item name', 'name', p.name, 'required maxlength="150"') +
      input('Unit', 'unit', p.unit || 'Piece') +
      input('Item code / Barcode', 'code', p.code) +
      input('Item category', 'category', p.category) +
      input('Description', 'desc', p.desc) +
      input('HSN/SAC code', 'hsn', p.hsn) +
      input('Batch number', 'batch', p.batch) +
      input('Serial number', 'serial', p.serial) +
      '<label>Item photo<input type="file" name="picture" accept="image/*"></label>' +
      '<div class="line"><button type="button" id="priceTab">Pricing</button><button type="button" id="stockTab">Stock</button></div>' +
      '<section id="priceFields">' +
      input('Sale price (₹)', 'sale', p.sale ?? 0, number) +
      input('Purchase price (₹)', 'cost', p.cost ?? 0, number) +
      opt(
        'Price basis',
        'basis',
        (p.basis === 'With tax' ? ['With tax', 'Without tax'] : ['Without tax', 'With tax']).map(
          (v) => [v, v]
        )
      ) +
      '</section>' +
      '<section hidden id="stockFields">' +
      (old
        ? '<p>In stock · ' + p.qty + '</p>'
        : input('Opening stock', 'qty', 0, 'type="number" step="1" min="0" required')) +
      '</section>',
    async (d) => {
      const name = d.name.trim();
      const code = d.code.trim();
      if (!name) throw Error('Enter the item name.');
      const payload = {
        name,
        code,
        category: d.category.trim(),
        desc: d.desc.trim(),
        kind: d.kind,
        unit: d.unit,
        hsn: d.hsn,
        batch: d.batch,
        serial: d.serial,
        basis: d.basis,
        photo,
        sale: Number(d.sale),
        cost: Number(d.cost),
        qty: old ? p.qty : Number(d.qty),
      };
      const url = old ? '/api/products/' + encodeURIComponent(p.id) : '/api/products';
      const method = old ? 'PUT' : 'POST';
      const res = await api(url, { method, body: JSON.stringify(payload) });
      if (res && res.state) state = res.state;
      if (!old) {
        query = '';
        itemTab = d.kind === 'Service' ? 'SERVICE' : 'PRODUCT';
        screen = 'items';
      }
    }
  );

  const pick = form.elements.picture;
  const saveBtn = document.getElementById('modalSave');
  pick.onchange = () => {
    const file = pick.files[0];
    if (!file) return;
    if (file.size > 700000) {
      alert('Choose a photo under 700 KB.');
      pick.value = '';
      return;
    }
    saveBtn.disabled = true;
    const r = new FileReader();
    r.onload = () => {
      photo = r.result;
      saveBtn.disabled = false;
    };
    r.onerror = () => {
      saveBtn.disabled = false;
      alert('Could not read photo.');
    };
    r.readAsDataURL(file);
  };

  function showStock(on) {
    priceFields.hidden = on;
    stockFields.hidden = !on;
    priceTab.className = on ? '' : 'active';
    stockTab.className = on ? 'active' : '';
  }
  priceTab.onclick = () => showStock(false);
  stockTab.onclick = () => showStock(true);
  showStock(false);
}

document.addEventListener('click', (e) => {
  const shareBtn = e.target.closest('[data-share-item]');
  if (shareBtn) {
    e.stopPropagation();
    const item = state.products.find((x) => x.id === shareBtn.dataset.shareItem);
    if (item) {
      download(
        'item.csv',
        csv([
          ['Item', 'Barcode', 'Category', 'Sale price', 'Purchase price', 'In stock'],
          [item.name, item.code, item.category, item.sale, item.cost, item.qty],
        ]),
        'text/csv'
      );
    }
    return;
  }

  const pfBtn = e.target.closest('[data-party-filter]');
  if (pfBtn) {
    partyFilter = pfBtn.dataset.partyFilter;
    render();
    return;
  }

  const itTabBtn = e.target.closest('[data-item-tab]');
  if (itTabBtn) {
    itemTab = itTabBtn.dataset.itemTab;
    render();
    return;
  }

  const itCatBtn = e.target.closest('[data-item-cat]');
  if (itCatBtn) {
    itemCategoryFilter = itCatBtn.dataset.itemCat;
    itemTab = 'PRODUCT';
    render();
    return;
  }

  const clrBtn = e.target.closest('[data-clear-item-filter]');
  if (clrBtn) {
    if (clrBtn.dataset.clearItemFilter === 'stock') itemStockFilter = 'all';
    if (clrBtn.dataset.clearItemFilter === 'cat') itemCategoryFilter = '';
    render();
    return;
  }

  const repBtn = e.target.closest('[data-report]');
  if (repBtn) {
    reportKey = repBtn.dataset.report;
    go('reportDetail');
    return;
  }

  const actEl = e.target.closest('[data-act]');
  if (actEl) {
    e.stopPropagation();
    act(actEl.dataset.act);
    return;
  }

  const partyEl = e.target.closest('[data-party]');
  if (partyEl) {
    partyId = partyEl.dataset.party;
    go('party');
    return;
  }

  const prodEl = e.target.closest('[data-id]');
  if (prodEl) {
    selected = prodEl.dataset.id;
    go('detail');
  }
});

window.onAuthExpired = () => {
  authState = { checked: true, authenticated: false, username: '' };
  state = emptyStoreState();
  dataState = { status: 'idle', error: '' };
  render();
};

async function refreshState() {
  if (!authState.authenticated) return;
  try {
    const next = await api('/api/state');
    if (next) state = next;
    dataState = { status: 'ready', error: '' };
  } catch (err) {
    dataState = { status: 'error', error: err.message || 'Could not load store data.' };
    throw err;
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && authState.authenticated && !modal.open) {
    refreshState()
      .then(render)
      .catch(() => render());
  }
});

async function boot() {
  render();
  try {
    const me = await api('/api/auth/me');
    if (me && me.authenticated) {
      authState = { checked: true, authenticated: true, username: me.username };
      dataState = { status: 'loading', error: '' };
      render();
      await refreshState().catch(() => {});
    } else {
      authState = { checked: true, authenticated: false, username: '' };
      state = emptyStoreState();
      dataState = { status: 'idle', error: '' };
    }
  } catch (err) {
    authState = { checked: true, authenticated: false, username: '' };
    state = emptyStoreState();
    dataState = { status: 'idle', error: '' };
    loginError = err.message || 'Could not connect to server.';
  }
  render();
}

if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window.addEventListener === 'function') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

boot();
