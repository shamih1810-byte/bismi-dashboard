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
  return ['Parties', 'Transactions', 'homeItems'].includes(s);
}

function page(s) {
  if (s === 'Items') {
    backTarget = homeTab(screen) ? screen : 'Parties';
    go('items', { resetSearch: true });
    return;
  }
  if (s === 'All Parties') {
    backTarget = homeTab(screen) ? screen : 'Parties';
    go('All Parties', { resetSearch: true });
    return;
  }
  if (!homeTab(s)) {
    backTarget = homeTab(screen) ? screen : 'Parties';
  }
  go(s, { resetSearch: true });
}

function lastPartyDate(p) {
  const list = state.entries.filter((e) => e.party === p.id);
  if (list.length) {
    return list.reduce((best, cur) => (cur.date > best ? cur.date : best), list[0].date);
  }
  return p.date;
}

function txBadgeClass(type) {
  const map = {
    Sale: 'tx-sale',
    'Sale Order': 'tx-sale-order',
    'Credit Note': 'tx-credit-note',
    Purchase: 'tx-purchase',
    'Purchase Order': 'tx-purchase-order',
    'Debit Note': 'tx-debit-note',
    Expense: 'tx-expense',
    'Take Payment': 'tx-take-payment',
    'Pay Party': 'tx-pay-party',
  };
  return map[type] || 'tx-pay-party';
}

function entries(list, emptyText = 'No transactions yet.', addAction = '', addLabel = '') {
  const filtered = list
    .filter((e) => !txFilterTypes.length || txFilterTypes.includes(e.type))
    .filter((e) => matchesTxQuery(e, txQuery));

  if (!filtered.length) {
    const msg = list.length ? 'No matching transactions.' : emptyText;
    return (
      '<div class="empty">' +
      esc(msg) +
      (!list.length && addAction
        ? '<div style="margin-top:12px">' + btn(addLabel || 'Add', addAction, 'primary') + '</div>'
        : '') +
      '</div>'
    );
  }

  return filtered
    .slice()
    .reverse()
    .map((e) => {
      const partyName = state.parties.find((p) => p.id === e.party)?.name || 'Walk-in / Cash';
      const inv = e.invoiceNo || e.id.slice(0, 8).toUpperCase();
      const balDue = Number(e.balanceDue ?? (e.channel === 'Credit' ? e.amount : 0));
      return (
        '<div class="tx-row">' +
        '<div class="tx-top">' +
        '<div style="min-width:0">' +
        '<div class="party-name">' +
        esc(partyName) +
        '</div>' +
        '<div class="tx-meta">' +
        '<span class="tx-badge ' +
        txBadgeClass(e.type) +
        '">' +
        esc(e.type) +
        '</span>' +
        '<span>#' +
        esc(inv) +
        '</span>' +
        '<span>' +
        esc(shortDate(e.date)) +
        '</span>' +
        '</div>' +
        (e.note ? '<div class="party-sub">' + esc(e.note) + '</div>' : '') +
        '</div>' +
        '<div class="party-amt">' +
        '<b>' +
        money(e.amount) +
        '</b>' +
        '<small class="' +
        (balDue > 0 ? 'danger' : 'muted') +
        '">' +
        (balDue > 0 ? 'Bal: ' + money(balDue) : esc(e.paymentType || e.channel || 'Paid')) +
        '</small>' +
        '</div></div>' +
        '<div class="tx-bottom">' +
        '<small class="muted">' +
        esc(e.paymentType || e.channel || '') +
        '</small>' +
        '<div class="tx-actions">' +
        '<button type="button" class="mini-ico" data-print-tx="' +
        esc(e.id) +
        '" aria-label="Print">' +
        ICONS.print +
        '</button>' +
        '<button type="button" class="mini-ico" data-share-tx="' +
        esc(e.id) +
        '" aria-label="Share">' +
        ICONS.share +
        '</button>' +
        '<button type="button" class="mini-ico" data-menu-tx="' +
        esc(e.id) +
        '" aria-label="Transaction menu">' +
        ICONS.dots +
        '</button>' +
        '</div></div></div>'
      );
    })
    .join('');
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

function getAvailablePartyGroups() {
  const set = new Set(['General']);
  for (const p of state.parties) {
    if (p.group && p.group.trim()) set.add(p.group.trim());
  }
  return [...set];
}

function getFilteredParties() {
  let list = state.parties.filter((p) => matchesPartyQuery(p, filter));
  if (partyFilter.receivable && !partyFilter.payable) {
    list = list.filter((p) => balance(p) > 0);
  } else if (partyFilter.payable && !partyFilter.receivable) {
    list = list.filter((p) => balance(p) < 0);
  } else if (partyFilter.receivable && partyFilter.payable) {
    list = list.filter((p) => balance(p) !== 0);
  }
  if (partyFilter.groups && partyFilter.groups.length) {
    list = list.filter((p) => partyFilter.groups.includes(p.group || 'General'));
  }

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
      const cls = bal > 0 ? 'green' : bal < 0 ? 'danger' : '';
      const sub = bal > 0 ? 'You’ll Get' : bal < 0 ? 'You’ll Give' : '';
      return (
        '<button type="button" class="list-row" data-party="' +
        esc(p.id) +
        '"><div class="party-row">' +
        '<div style="min-width:0">' +
        '<div class="party-name">' +
        esc(p.name) +
        '</div>' +
        '<div class="party-sub">' +
        (p.phone ? '<span>' + esc(p.phone) + '</span>' : '') +
        '<span>' +
        esc(shortDate(lastPartyDate(p))) +
        '</span>' +
        '<span class="group-pill">' +
        esc(p.group || 'General') +
        '</span>' +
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

function openPartyFilterSheet() {
  const groups = getAvailablePartyGroups();
  openSheet(
    'Filter Parties',
    '<label class="sheet-opt"><span>Receivable (You’ll Get)</span><input type="checkbox" id="pfRecv"' +
      (partyFilter.receivable ? ' checked' : '') +
      '></label>' +
      '<label class="sheet-opt"><span>Payable (You’ll Give)</span><input type="checkbox" id="pfPay"' +
      (partyFilter.payable ? ' checked' : '') +
      '></label>' +
      '<div style="margin:12px 0 6px;font-size:13px;font-weight:700;color:var(--muted)">Party Groups</div>' +
      groups
        .map(
          (g) =>
            '<label class="sheet-opt"><span>' +
            esc(g) +
            '</span><input type="checkbox" class="pf-group" value="' +
            esc(g) +
            '"' +
            (partyFilter.groups.includes(g) ? ' checked' : '') +
            '></label>'
        )
        .join('') +
      '<div class="sheet-actions">' +
      '<button type="button" id="pfClearBtn">Clear</button>' +
      '<button type="button" class="primary" id="pfApplyBtn">Apply</button>' +
      '</div>',
    () => {
      document.getElementById('pfClearBtn').onclick = () => {
        partyFilter = { receivable: false, payable: false, groups: [] };
        closeSheet();
        render();
      };
      document.getElementById('pfApplyBtn').onclick = () => {
        const selectedGroups = [...document.querySelectorAll('.pf-group:checked')].map((el) => el.value);
        partyFilter = {
          receivable: document.getElementById('pfRecv').checked,
          payable: document.getElementById('pfPay').checked,
          groups: selectedGroups,
        };
        closeSheet();
        render();
      };
    }
  );
}

function openTxFilterSheet() {
  const types = [
    'Sale',
    'Sale Order',
    'Credit Note',
    'Purchase',
    'Purchase Order',
    'Debit Note',
    'Expense',
    'Take Payment',
    'Pay Party',
  ];
  openSheet(
    'Filter Transactions',
    types
      .map(
        (t) =>
          '<label class="sheet-opt"><span>' +
          esc(t) +
          '</span><input type="checkbox" class="tf-type" value="' +
          esc(t) +
          '"' +
          (txFilterTypes.includes(t) ? ' checked' : '') +
          '></label>'
      )
      .join('') +
      '<div class="sheet-actions">' +
      '<button type="button" id="tfClearBtn">Clear</button>' +
      '<button type="button" class="primary" id="tfApplyBtn">Apply</button>' +
      '</div>',
    () => {
      document.getElementById('tfClearBtn').onclick = () => {
        txFilterTypes = [];
        closeSheet();
        render();
      };
      document.getElementById('tfApplyBtn').onclick = () => {
        txFilterTypes = [...document.querySelectorAll('.tf-type:checked')].map((el) => el.value);
        closeSheet();
        render();
      };
    }
  );
}

function openItemFilterSheet() {
  openSheet(
    'Filter Items',
    '<div style="margin-bottom:6px;font-size:13px;font-weight:700;color:var(--muted)">Stock Status</div>' +
      [
        ['all', 'All items'],
        ['pos', 'Positive stock (> 0)'],
        ['zero', 'Zero stock (0)'],
        ['neg', 'Negative stock (< 0)'],
        ['archived', 'Archived Items'],
      ]
        .map(
          ([v, lbl]) =>
            '<label class="sheet-opt"><span>' +
            esc(lbl) +
            '</span><input type="radio" name="ifStock" value="' +
            v +
            '"' +
            (itemStockFilter === v ? ' checked' : '') +
            '></label>'
        )
        .join('') +
      '<div class="sheet-actions">' +
      '<button type="button" id="ifClearBtn">Clear</button>' +
      '<button type="button" class="primary" id="ifApplyBtn">Apply</button>' +
      '</div>',
    () => {
      document.getElementById('ifClearBtn').onclick = () => {
        itemStockFilter = 'all';
        itemCategoryFilter = '';
        closeSheet();
        render();
      };
      document.getElementById('ifApplyBtn').onclick = () => {
        const picked = document.querySelector('input[name="ifStock"]:checked');
        itemStockFilter = picked ? picked.value : 'all';
        closeSheet();
        render();
      };
    }
  );
}

function getClientProductDependencySummary(p) {
  const stockQty = Number(p.qty || 0);
  const entryCount = (state.entries || []).filter(
    (e) =>
      e.productId === p.id ||
      (Array.isArray(e.items) && e.items.some((it) => it.productId === p.id))
  ).length;
  const logCount = (state.log || []).filter((l) => l.productId === p.id).length;
  const serialCount = (state.serializedUnits || []).filter((u) => u.productId === p.id).length;
  const warrantyCount = (state.warranties || []).filter((w) => w.productId === p.id).length;
  const hasDeps = stockQty !== 0 || entryCount > 0 || logCount > 0 || serialCount > 0 || warrantyCount > 0;
  return { stockQty, entryCount, logCount, serialCount, warrantyCount, hasDeps };
}

function confirmDeleteProduct(p) {
  if (!p) return;
  const deps = getClientProductDependencySummary(p);
  const stockBadge =
    '<div style="background:#f5f8fc;border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin:10px 0">' +
    '<div style="font-weight:700;font-size:15px">' +
    esc(p.name) +
    '</div>' +
    '<div class="muted" style="font-size:13px;margin-top:4px">Current Stock: <b>' +
    esc(qtyFmt(p.qty)) +
    ' ' +
    esc(p.unit || 'Piece') +
    '</b></div></div>';

  const stockWarning =
    deps.stockQty !== 0
      ? '<div style="background:#fff1f3;border:1px solid #fecdd3;color:#be123c;border-radius:10px;padding:9px 11px;font-size:13px;margin-bottom:10px">' +
        '<b>Stock Warning:</b> This item still has ' +
        esc(qtyFmt(p.qty)) +
        ' unit(s) in stock. Deleting will NOT erase remaining stock or history.' +
        '</div>'
      : '';

  const consequenceText = deps.hasDeps
    ? '<p class="muted" style="margin:6px 0;font-size:13px;line-height:1.45">' +
      'Because this item has remaining stock, transactions, stock logs, IMEI/serial records, or warranties, it will be <b>safely archived</b> instead of permanently erased. Historical invoices, GST reports, profits, and warranties remain intact, and you can restore it anytime from <b>Items → Filter → Archived Items</b>.' +
      '</p>'
    : '<p class="muted" style="margin:6px 0;font-size:13px;line-height:1.45">' +
      'This item has zero stock and no recorded transactions or warranties. Deleting it will <b>permanently remove</b> this product from the database. This action cannot be undone.' +
      '</p>';

  openForm(
    'Delete Item?',
    stockBadge + stockWarning + consequenceText,
    async () => {
      const result = await api('/api/products/' + encodeURIComponent(p.id), {
        method: 'DELETE',
      });
      await refreshState();
      if (result?.action === 'deleted' && screen === 'detail' && selected === p.id) {
        selected = null;
        page('Items');
      }
    },
    { btnClass: 'red', saveLabel: 'Delete', trackUnsaved: false }
  );
}

async function restoreProductAction(p) {
  if (!p) return;
  const res = await api('/api/products/' + encodeURIComponent(p.id) + '/restore', {
    method: 'POST',
  });
  await refreshState();
  if ((screen === 'items' || screen === 'homeItems') && itemStockFilter === 'archived') {
    const remainingArchived = state.products.some((x) => x.archived);
    if (!remainingArchived) itemStockFilter = 'all';
  }
  render();
  return res;
}

function openItemMenuSheet(p) {
  if (!p) return;
  const archived = Boolean(p.archived);
  openSheet(
    p.name,
    '<button type="button" class="list-row" id="itemMenuView">View Details</button>' +
      '<button type="button" class="list-row" id="itemMenuEdit">Edit Item</button>' +
      (!archived
        ? '<button type="button" class="list-row" id="itemMenuAdjust">Adjust Stock</button>'
        : '<button type="button" class="list-row" id="itemMenuRestore" style="color:var(--green);font-weight:700">Restore Item</button>') +
      '<button type="button" class="list-row danger" id="itemMenuDelete" style="display:flex;align-items:center;gap:8px">' +
      '<span style="display:inline-flex;width:16px;height:16px">' +
      ICONS.trash +
      '</span><span>Delete Item</span></button>',
    () => {
      document.getElementById('itemMenuView').onclick = () => {
        closeSheet();
        selected = p.id;
        go('detail');
      };
      document.getElementById('itemMenuEdit').onclick = () => {
        closeSheet();
        edit(p);
      };
      const adjBtn = document.getElementById('itemMenuAdjust');
      if (adjBtn) {
        adjBtn.onclick = () => {
          closeSheet();
          selected = p.id;
          adjustStock();
        };
      }
      const restBtn = document.getElementById('itemMenuRestore');
      if (restBtn) {
        restBtn.onclick = async () => {
          closeSheet();
          try {
            await restoreProductAction(p);
          } catch (err) {
            alert(err.message || 'Could not restore item.');
          }
        };
      }
      document.getElementById('itemMenuDelete').onclick = () => {
        closeSheet();
        confirmDeleteProduct(p);
      };
    }
  );
}

function openTxMenuSheet(entry) {
  prepareInvoicePdfFile(entry).catch(() => {});
  const isOrder = entry.type === 'Sale Order' || entry.type === 'Purchase Order';
  const isBill = ['Sale', 'Sale Order', 'Credit Note', 'Purchase', 'Purchase Order', 'Debit Note'].includes(
    entry.type
  );
  openSheet(
    entry.type + ' #' + (entry.invoiceNo || entry.id.slice(0, 8).toUpperCase()),
    '<button type="button" class="list-row" id="txMenuPreview">Preview Invoice</button>' +
      '<button type="button" class="list-row" id="txMenuPdf">Download PDF</button>' +
      '<button type="button" class="list-row" id="txMenuWa">Share PDF via WhatsApp</button>' +
      '<button type="button" class="list-row" id="txMenuWaChat">Open Customer Chat</button>' +
      '<button type="button" class="list-row" id="txMenuPrint">Print Invoice</button>' +
      '<button type="button" class="list-row" id="txMenuEdit">Edit transaction</button>' +
      (isOrder
        ? '<button type="button" class="list-row" id="txMenuConvert">' +
          (entry.type === 'Sale Order' ? 'Convert to Sale' : 'Convert to Purchase') +
          '</button>'
        : '') +
      '<button type="button" class="list-row danger" id="txMenuDelete">Delete transaction</button>',
    () => {
      document.getElementById('txMenuPreview').onclick = () => {
        closeSheet();
        previewInvoiceModal(entry);
      };
      document.getElementById('txMenuPdf').onclick = () => {
        closeSheet();
        downloadInvoicePdf(entry).catch((err) => alert(err.message));
      };
      document.getElementById('txMenuWa').onclick = () => {
        closeSheet();
        shareInvoiceViaWhatsApp(entry).catch((err) => alert(err.message));
      };
      document.getElementById('txMenuWaChat').onclick = () => {
        closeSheet();
        openCustomerWhatsAppChat(entry);
      };
      document.getElementById('txMenuEdit').onclick = () => {
        closeSheet();
        if (isBill) {
          startSaleOrPurchasePage(entry.type, entry);
        } else {
          editSimpleTransaction(entry);
        }
      };
      const conv = document.getElementById('txMenuConvert');
      if (conv) {
        conv.onclick = () => {
          closeSheet();
          const targetType = entry.type === 'Sale Order' ? 'Sale' : 'Purchase';
          const converted = {
            ...entry,
            id: null,
            type: targetType,
            invoiceNo: '',
            date: today(),
          };
          draftBill = newBillDraft(targetType, converted);
          draftBill.editId = null;
          draftBill.invoiceNo = nextBillNumber(targetType);
          go(targetType === 'Purchase' ? 'purchaseForm' : 'saleForm');
        };
      }
      document.getElementById('txMenuPrint').onclick = () => {
        closeSheet();
        printTransaction(entry);
      };
      document.getElementById('txMenuDelete').onclick = async () => {
        closeSheet();
        if (!confirm('Delete this ' + entry.type + ' and reverse its stock and balance changes?')) {
          return;
        }
        try {
          const res = await api('/api/transactions/' + encodeURIComponent(entry.id), {
            method: 'DELETE',
          });
          if (res && res.state) state = res.state;
          render();
        } catch (err) {
          alert(err.message || 'Could not delete transaction.');
        }
      };
    }
  );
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
    (opts.chev ? '<span class="d-chev">' + opts.chev + '</span>' : '') +
    '</button>';

  drawer.innerHTML =
    '<div class="drawer-head">' +
    '<div class="shop-circle">' +
    ICONS.shop +
    '</div>' +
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
    dRow(ICONS.barcode, 'Barcode Scanner', 'barcodeScan') +
    dRow(ICONS.shield, 'Warranty Management', 'Warranties', {
      sub: state.openClaimsCount ? state.openClaimsCount + ' open claim(s)' : 'IMEI & Claims',
    }) +
    dRow(ICONS.dashboard, 'Business Dashboard', 'Business Dashboard') +
    dRow(ICONS.reports, 'Reports', 'Reports') +
    dRow(ICONS.sale, 'Sale', 'toggleDrawer:Sale', { chev: chev('Sale') }) +
    (drawerExpanded.Sale
      ? '<div class="drawer-sub">' +
        dRow(ICONS.sale, 'Sale Invoices', 'Sale') +
        dRow(ICONS.plusCircle, 'Add Sale', 'Add Sale') +
        dRow(ICONS.plusCircle, 'Sale Order', 'Add Sale Order') +
        dRow(ICONS.plusCircle, 'Credit Note', 'Add Credit Note') +
        dRow(ICONS.rupeeCircle, 'Take Payment', 'Take Payment') +
        '</div>'
      : '') +
    dRow(ICONS.purchase, 'Purchase', 'toggleDrawer:Purchase', { chev: chev('Purchase') }) +
    (drawerExpanded.Purchase
      ? '<div class="drawer-sub">' +
        dRow(ICONS.purchase, 'Purchase Bills', 'Purchase') +
        dRow(ICONS.plusCircle, 'Add Purchase', 'Add Purchase') +
        dRow(ICONS.plusCircle, 'Purchase Order', 'Add Purchase Order') +
        dRow(ICONS.plusCircle, 'Debit Note', 'Add Debit Note') +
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
      sub: 'PostgreSQL active · JSON backup',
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
  if (typeof openDrawerNav === 'function') {
    openDrawerNav();
    return;
  }
  renderDrawerContent();
  if (!drawer.open) drawer.showModal();
}

drawer.onclick = (e) => {
  if (e.target === drawer && e.clientX > drawer.getBoundingClientRect().right) {
    if (typeof closeDrawerNav === 'function') closeDrawerNav();
    else drawer.close();
  }
};
if (typeof drawer !== 'undefined' && drawer && typeof drawer.addEventListener === 'function') {
  drawer.addEventListener('cancel', (e) => {
    e.preventDefault();
    if (typeof closeDrawerNav === 'function') closeDrawerNav();
    else drawer.close();
  });
  drawer.addEventListener('close', () => {
    if (typeof drawerProgrammaticClose !== 'undefined' && drawerProgrammaticClose) return;
    if (typeof removeOverlayToken === 'function') removeOverlayToken('drawer');
  });
}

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
      dataState = { status: 'loading', error: '' };
      render();
      await refreshState().catch(() => {});
      screen = 'Parties';
      render();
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
  for (const p of state.products.filter((x) => !x.archived)) {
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
          '</strong><div class="party-sub">' +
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
  for (const p of state.products.filter((x) => !x.archived)) {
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
    'All Parties',
    'Business Dashboard',
    'Reports',
    'reportDetail',
    'Warranties',
    'Cash & Bank',
    'Sale',
    'Purchase',
    'Expense',
    'party',
    'saleForm',
    'purchaseForm',
    'addLineItem',
    'importItems',
  ];
  document.body.classList.toggle('pale', paleScreens.includes(screen));
  fabHost.innerHTML = '';
  dock.style.display = isHome ? 'flex' : 'none';
  if (isHome) {
    dock.innerHTML =
      btn('Add Purchase', 'Add Purchase', 'primary') +
      '<button type="button" class="dock-plus" data-act="quick" aria-label="Quick add">＋</button>' +
      btn('Add Sale', 'Add Sale', 'red');
  }
  footerNote.textContent = 'Synced with Bismillah Mobiles server · Owner: ' + authState.username;

  const localBackup = getLocalBrowserBackup();
  const emptyStore =
    !state.products.length && !state.parties.length && !state.entries.length;

  if (screen === 'saleForm') {
    renderSalePurchasePage(false);
    return;
  }
  if (screen === 'purchaseForm') {
    renderSalePurchasePage(true);
    return;
  }
  if (screen === 'addLineItem') {
    renderAddLineItemPage();
    return;
  }

  if (isHome) {
    setHeader(
      'menu',
      state.shop,
      '<button type="button" class="icon-btn" data-act="Sync & Share" aria-label="Sync and Share">' +
        ICONS.sync +
        '</button>',
      true
    );

    const youGet = sum(state.parties, (p) => Math.max(0, balance(p)));
    const youGive = sum(state.parties, (p) => Math.max(0, -balance(p)));
    const totalSales = total('Sale');
    const totalPurchases = total('Purchase');

    const homeTabsHtml =
      '<div class="home-tabs">' +
      btn('Parties', 'Parties', screen === 'Parties' ? 'active' : '') +
      btn('Transactions', 'Transactions', screen === 'Transactions' ? 'active' : '') +
      btn('Items', 'homeItems', screen === 'homeItems' ? 'active' : '') +
      '</div>';

    const homeOverview =
      '<div class="home-wrap">' +
      (emptyStore && localBackup
        ? '<div class="notice"><div class="line"><span>Found existing records saved in this browser.</span>' +
          btn('Import now', 'importLocal', 'primary') +
          '</div></div>'
        : '') +
      '<div class="h-cards">' +
      '<div class="h-card" data-act="PartiesGet" role="button" tabindex="0"><small>You’ll Get</small><strong class="green">' +
      money(youGet) +
      '</strong></div>' +
      '<div class="h-card" data-act="PartiesGive" role="button" tabindex="0"><small>You’ll Give</small><strong class="danger">' +
      money(youGive) +
      '</strong></div>' +
      '<div class="h-card" data-act="Sale" role="button" tabindex="0"><small>Total Sales</small><strong>' +
      money(totalSales) +
      '</strong></div>' +
      '<div class="h-card" data-act="Purchase" role="button" tabindex="0"><small>Total Purchases</small><strong>' +
      money(totalPurchases) +
      '</strong></div>' +
      '</div>' +
      homeTabsHtml +
      '</div>';

    if (screen === 'Parties') {
      panel.innerHTML =
        homeOverview +
        '<div class="search-wrap">' +
        '<label class="search-field-label" for="homePartySearch">Search parties by name or phone</label>' +
        '<div class="search-row"><div class="search-box">' +
        ICONS.search +
        '<input id="homePartySearch" type="search" value="' +
        esc(filter) +
        '">' +
        '<span class="search-divider"></span>' +
        '<button type="button" class="filter-btn" data-act="openPartyFilter" aria-label="Filter parties">' +
        ICONS.filter +
        '</button></div>' +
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

    if (screen === 'Transactions') {
      panel.innerHTML =
        homeOverview +
        '<div class="search-wrap">' +
        '<label class="search-field-label" for="txSearchInput">Search transactions by party, invoice #, or type</label>' +
        '<div class="search-row"><div class="search-box">' +
        ICONS.search +
        '<input id="txSearchInput" type="search" value="' +
        esc(txQuery) +
        '">' +
        '<span class="search-divider"></span>' +
        '<button type="button" class="filter-btn" data-act="openTxFilter" aria-label="Filter transactions">' +
        ICONS.filter +
        '</button></div></div></div>' +
        (txFilterTypes.length
          ? '<div class="chips">' +
            txFilterTypes
              .map(
                (t) =>
                  '<button type="button" class="chip active" data-remove-tx-filter="' +
                  esc(t) +
                  '">' +
                  esc(t) +
                  ' ×</button>'
              )
              .join('') +
            '</div>'
          : '') +
        '<div class="surface" id="txRows">' +
        entries(state.entries, 'No transactions yet.', 'quick', 'Add transaction') +
        '</div>';
      const inp = document.getElementById('txSearchInput');
      inp.oninput = (e) => {
        txQuery = e.target.value;
        document.getElementById('txRows').innerHTML = entries(
          state.entries,
          'No transactions yet.',
          'quick',
          'Add transaction'
        );
      };
      inp.onsearch = inp.oninput;
      return;
    }

    // homeItems tab
    panel.innerHTML =
      homeOverview +
      '<div class="search-wrap">' +
      '<label class="search-field-label" for="homeItemSearch">Search items by name, code, barcode, or category</label>' +
      '<div class="search-row">' +
      '<div class="search-box">' +
      ICONS.search +
      '<input id="homeItemSearch" type="search" value="' +
      esc(query) +
      '"></div>' +
      '<button type="button" class="square-btn" data-act="barcodeScan" aria-label="Barcode scanner">' +
      ICONS.barcode +
      '</button>' +
      '<button type="button" class="square-btn" data-act="itemFilterModal" aria-label="Filter items">' +
      ICONS.filter +
      '</button>' +
      btn('+ New Item', 'New Item', 'primary') +
      '<button type="button" class="icon-btn" data-act="itemOverflow" aria-label="More options">' +
      ICONS.dots +
      '</button>' +
      '</div>' +
      '<div class="btn-row" style="margin:8px 0 0">' +
      btn('Import Items (.xlsx / .csv)', 'importItems') +
      '</div></div>' +
      '<div class="surface" id="list">' +
      rows() +
      '</div>';
    const inp = document.getElementById('homeItemSearch');
    inp.oninput = (e) => {
      query = e.target.value;
      document.getElementById('list').innerHTML = rows();
    };
    inp.onsearch = inp.oninput;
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
    const activeFilterChips =
      partyFilter.receivable || partyFilter.payable || partyFilter.groups.length
        ? '<div class="chips">' +
          (partyFilter.receivable ? '<span class="chip active">Receivable</span>' : '') +
          (partyFilter.payable ? '<span class="chip active">Payable</span>' : '') +
          partyFilter.groups.map((g) => '<span class="chip active">' + esc(g) + '</span>').join('') +
          '<button type="button" class="chip" data-act="clearPartyFilters">Clear ×</button>' +
          '</div>'
        : '';

    panel.innerHTML =
      '<div class="search-wrap">' +
      '<label class="search-field-label" for="partySearchInput">Search parties by name or phone</label>' +
      '<div class="search-box">' +
      ICONS.search +
      '<input id="partySearchInput" type="search" aria-label="Search Parties" value="' +
      esc(filter) +
      '">' +
      '<span class="search-divider"></span>' +
      '<button type="button" class="filter-btn" data-act="openPartyFilter" aria-label="Filter parties">' +
      ICONS.filter +
      '</button></div></div>' +
      activeFilterChips +
      '<div class="surface" id="partyRows">' +
      allPartiesRowsHtml() +
      '</div>';

    fabHost.innerHTML =
      '<button type="button" class="fab-center" data-act="New Party">' +
      ICONS.userPlus +
      '<span>New Party</span></button>';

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
      '<button type="button" class="icon-btn" data-act="billingSettings" aria-label="Item settings">' +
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

    if (itemTab === 'CATEGORIES') {
      panel.innerHTML = tabsHtml + renderCategoriesTab();
      fabHost.innerHTML =
        '<button type="button" class="fab-center" data-act="New Item">' +
        ICONS.plusCircle +
        '<span>New Item</span></button>';
      return;
    }

    if (itemTab === 'UNIT') {
      panel.innerHTML = tabsHtml + renderUnitsTab();
      fabHost.innerHTML =
        '<button type="button" class="fab-center" data-act="New Item">' +
        ICONS.plusCircle +
        '<span>New Item</span></button>';
      return;
    }

    const activeFilterChips =
      itemStockFilter !== 'all' || itemCategoryFilter
        ? '<div class="chips">' +
          (itemStockFilter !== 'all'
            ? '<button type="button" class="chip active" data-clear-item-filter="stock">' +
              (itemStockFilter === 'archived'
                ? 'Archived Items'
                : 'Stock: ' + esc(itemStockFilter)) +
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
      '<div class="search-wrap">' +
      '<label class="search-field-label" for="searchBox">Search items by name, code, barcode, or category</label>' +
      '<div class="search-row">' +
      '<div class="search-box">' +
      ICONS.search +
      '<input id="searchBox" type="search" value="' +
      esc(query) +
      '"></div>' +
      '<button type="button" class="square-btn" data-act="barcodeScan" aria-label="Barcode scanner">' +
      ICONS.barcode +
      '</button>' +
      '</div>' +
      '<div class="btn-row" style="margin:8px 0 0">' +
      btn('Import Items (.xlsx / .csv)', 'importItems') +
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
      (itemTab === 'SERVICE' ? 'Add Service' : 'New Item') +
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
    if (typeof bindReportsViewEvents === 'function') bindReportsViewEvents();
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

  if (screen === 'Warranties') {
    setHeader(
      'back',
      'Warranty Management',
      '<button type="button" class="icon-btn" id="refreshWarrantyHdrBtn" aria-label="Refresh">' +
        ICONS.sync +
        '</button>'
    );
    panel.innerHTML =
      typeof renderWarrantyManagementView === 'function'
        ? renderWarrantyManagementView()
        : '<div class="empty">Loading warranty module…</div>';
    if (typeof bindWarrantyDashboardEvents === 'function') bindWarrantyDashboardEvents();
    const rf = document.getElementById('refreshWarrantyHdrBtn');
    if (rf && typeof fetchWarrantyDashboard === 'function') rf.onclick = () => fetchWarrantyDashboard(true);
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

  if (screen === 'importItems') {
    setHeader('back', 'Import Items');
    panel.innerHTML =
      typeof renderImportItemsView === 'function'
        ? renderImportItemsView()
        : '<div class="empty">Import module unavailable.</div>';
    if (typeof bindImportItemsEvents === 'function') bindImportItemsEvents();
    return;
  }

  if (screen === 'detail') {
    const p = product();
    if (!p) {
      page('Items');
      return;
    }
    setHeader(
      'back',
      p.name,
      '<button type="button" class="icon-btn" data-act="exportItem" aria-label="Export to Excel">' +
        ICONS.excel +
        '</button>' +
        '<button type="button" class="icon-btn" data-act="Edit item" aria-label="Edit item">' +
        ICONS.edit +
        '</button>' +
        '<button type="button" class="icon-btn" data-act="itemDetailMenu" aria-label="Item menu">' +
        ICONS.dots +
        '</button>'
    );
    const photoHtml =
      typeof p.photo === 'string' && /^data:image\/(jpeg|png|webp|gif);base64,/.test(p.photo)
        ? '<p><img class="photo" src="' + esc(p.photo) + '" alt="' + esc(p.name) + '"></p>'
        : '';
    const metaText = [
      p.kind,
      p.unit,
      p.brand && 'Brand ' + p.brand,
      p.model && 'Model ' + p.model,
      p.variant && p.variant,
      p.hsn && 'HSN/SAC ' + p.hsn,
      p.batch && 'Batch ' + p.batch,
      p.serial && 'Serial ' + p.serial,
      p.mrp && 'MRP ' + money(p.mrp),
      p.quality && 'Quality ' + p.quality,
      p.basis,
      p.taxRate ? 'GST ' + p.taxRate + '%' : '',
      p.warrantyApplicable && p.warrantyDuration
        ? 'Warranty: ' + p.warrantyDuration + ' ' + (p.warrantyUnit || 'Months') + ' (' + (p.warrantyType || 'Manufacturer') + ')'
        : '',
    ]
      .filter(Boolean)
      .join(' · ');

    const prodUnits = (state.serializedUnits || []).filter((u) => u.productId === p.id);

    panel.innerHTML =
      '<div class="card" style="margin:12px">' +
      '<h2 style="margin-bottom:4px">' +
      esc(p.name) +
      (p.archived
        ? ' <span class="status-pill st-expired" style="vertical-align:middle">Archived</span>'
        : '') +
      '</h2>' +
      (p.desc ? '<p class="muted" style="margin:4px 0 12px">' + esc(p.desc) + '</p>' : '') +
      '<div class="item-stats-compact">' +
      stat('Sale Price', money(p.sale)) +
      stat('Purchase Price', money(p.cost)) +
      stat('Available Stock', '<span class="' + stockColorClass(p.qty) + '">' + qtyFmt(p.qty) + '</span>') +
      stat('Stock Value', money(p.cost * p.qty)) +
      stat('Item Code', esc(p.code || '—')) +
      stat('Category', esc(p.category || '—')) +
      '</div>' +
      photoHtml +
      (Array.isArray(p.extraBarcodes) && p.extraBarcodes.length
        ? '<p class="muted" style="font-size:12px;margin-top:8px">Additional Barcodes: ' +
          esc(p.extraBarcodes.join(', ')) +
          '</p>'
        : '') +
      (metaText ? '<p class="muted" style="margin-top:10px">' + esc(metaText) + '</p>' : '') +
      '<div class="btn-row" style="margin-bottom:0">' +
      (p.code ? btn('Print Barcode Label', 'printBarcodeLabel', 'primary') : '') +
      btn('Edit / Warranty / Barcode', 'Edit item') +
      '</div>' +
      '</div>' +
      (prodUnits.length
        ? '<div class="pad" style="padding-bottom:6px;font-weight:700">Tracked IMEI / Serial Units (' +
          prodUnits.length +
          ')</div><div class="surface">' +
          prodUnits
            .map(
              (u) =>
                '<div class="list-row line"><span><b>' +
                esc(u.imei1 || u.serialNumber) +
                '</b>' +
                (u.customerName ? '<br><small class="muted">Sold to ' + esc(u.customerName) + '</small>' : '') +
                '</span><span class="status-pill ' +
                (u.status === 'Available' ? 'st-available' : 'st-expired') +
                '">' +
                esc(u.status) +
                '</span></div>'
            )
            .join('') +
          '</div>'
        : '') +
      '<div class="pad" style="padding-bottom:6px;font-weight:700">Stock Transactions</div>' +
      '<div class="surface">' +
      ledger(p.id) +
      '</div>';

    fabHost.innerHTML = p.archived
      ? '<button type="button" class="fab-center primary" data-act="restoreDetailItem">' +
        '<span>Restore Item</span></button>'
      : '<button type="button" class="fab-center blue-fab" data-act="stock">' +
        ICONS.plusCircle +
        '<span>Adjust Stock</span></button>';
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
    const cls = bal > 0 ? 'green' : bal < 0 ? 'danger' : '';
    panel.innerHTML =
      '<div class="card" style="margin:12px">' +
      '<div class="party-sub" style="margin-bottom:8px">' +
      (p.phone ? '<span>Phone · ' + esc(p.phone) + '</span>' : '') +
      '<span class="group-pill">' +
      esc(p.group || 'General') +
      '</span>' +
      '</div>' +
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
      btn('Add Sale', 'Add Sale', 'red') +
      btn('Add Purchase', 'Add Purchase', 'primary') +
      '</div></div>' +
      '<div class="surface">' +
      entries(state.entries.filter((e) => e.party === p.id), 'No transactions for this party yet.') +
      '</div>';
    return;
  }

  if (screen === 'Expense') {
    setHeader('back', 'Expenses', btn('＋ Add', 'Add Expense', 'plain'));
    const expList = state.entries.filter((e) => e.type === 'Expense');
    const totalExp = sum(expList, (e) => e.amount);
    const catTotals = new Map();
    for (const ex of expList) {
      const cat = ex.expenseCategory || ex.note || 'Miscellaneous';
      catTotals.set(cat, (catTotals.get(cat) || 0) + Number(ex.amount || 0));
    }
    panel.innerHTML =
      '<div class="card" style="margin:12px">' +
      '<div class="line"><span>Total Expenses (' +
      expList.length +
      ')</span><b class="danger">' +
      money(totalExp) +
      '</b></div>' +
      (catTotals.size
        ? '<div class="party-sub" style="margin-top:8px">' +
          [...catTotals.entries()]
            .map(([c, amt]) => '<span class="group-pill">' + esc(c) + ': ' + money(amt) + '</span>')
            .join('') +
          '</div>'
        : '') +
      '<div class="btn-row" style="margin-bottom:0">' +
      btn('＋ Add Expense', 'Add Expense', 'primary') +
      btn('Manage Categories', 'manageExpenseCats') +
      '</div></div>' +
      '<div class="surface">' +
      entries(expList, 'No expense records yet.', 'Add Expense', 'Add Expense') +
      '</div>';
    return;
  }

  if (['Sale', 'Purchase'].includes(screen)) {
    setHeader('back', screen, btn('＋ Add', 'Add ' + screen, 'plain'));
    panel.innerHTML =
      '<div class="surface">' +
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
      ((state.accounts?.Bank ?? 0) >= 0 ? 'green' : 'danger') +
      '">' +
      money(state.accounts?.Bank ?? 0) +
      '</b></div>' +
      '<div class="cb-box"><small>Cash In-Hand</small><b class="' +
      ((state.accounts?.Cash ?? 0) >= 0 ? 'green' : 'danger') +
      '">' +
      money(state.accounts?.Cash ?? 0) +
      '</b></div></div>' +
      '<div class="btn-row" style="margin-bottom:0">' +
      btn('Take Payment', 'Take Payment', 'primary') +
      btn('Pay Party', 'Pay Party') +
      '</div></div>' +
      '<div class="surface">' +
      entries(state.entries.filter((e) => e.cash), 'No cash or bank entries yet.') +
      '</div>';
    return;
  }

  if (screen === 'My Online Store') {
    setHeader('back', 'My Online Store');
    panel.innerHTML =
      '<div class="pad"><div class="notice"><b>External Integration Notice</b><br>Publishing a live online storefront requires connecting an external e-commerce integration. Below is your local store catalogue ready for CSV export.</div>' +
      '<div class="btn-row">' +
      btn('Share catalogue CSV', 'catalog', 'primary') +
      (!state.products.length ? btn('Add item', 'New Item') : '') +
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
        .join('') || '<div class="empty">No items yet.</div>') +
      '</div>';
    return;
  }

  if (screen === 'Settings') {
    setHeader('back', 'Settings');
    panel.innerHTML =
      '<div class="card" style="margin:12px">' +
      '<div class="line"><span>Shop Name</span><b>' +
      esc(state.shop) +
      '</b></div>' +
      '<div class="line" style="margin-top:8px"><span>Shop Address</span><b>' +
      esc(state.shopAddress || 'Not set') +
      '</b></div>' +
      '<div class="line" style="margin-top:8px"><span>Contact Number</span><b>' +
      esc(state.phone || 'Not set') +
      '</b></div>' +
      '<div class="line" style="margin-top:8px"><span>Company Email</span><b>' +
      esc(state.email || 'Not set') +
      '</b></div>' +
      '<div class="line" style="margin-top:8px"><span>Website URL</span><b>' +
      esc(state.websiteUrl || 'Not set') +
      '</b></div>' +
      '<div class="line" style="margin-top:8px"><span>GSTIN</span><b>' +
      esc(state.gstin || 'Not set') +
      '</b></div>' +
      '<div class="line" style="margin-top:8px"><span>Currency</span><b>Indian rupee (₹)</b></div>' +
      '<div class="line" style="margin-top:8px"><span>Owner Account</span><b>' +
      esc(authState.username) +
      '</b></div>' +
      '<div class="btn-row">' +
      btn('Invoice & Shop Settings', 'company', 'primary') +
      btn('Item & Billing fields', 'billingSettings') +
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
      '<div class="card" style="margin:12px"><p style="margin:0">Your Bismillah Mobiles Store app runs on your own Node.js + PostgreSQL instance.</p></div>';
    return;
  }

  setHeader('back', screen);
  panel.innerHTML =
    '<div class="card" style="margin:12px"><p style="margin-top:0">Use Backup/Restore to export or import store records.</p>' +
    btn('Download backup', 'backup', 'primary') +
    '</div>';
}

function partyForm(p, onCreated = null) {
  const existingGroups = getAvailablePartyGroups();
  openForm(
    p ? 'Edit party' : 'New party',
    input('Party name', 'name', p?.name, 'required') +
      input('Phone number', 'phone', p?.phone, 'type="tel"') +
      input('Address (optional)', 'address', p?.address || '') +
      '<div class="grid-2">' +
      input('State (optional)', 'state', p?.state || '') +
      input('GSTIN (optional)', 'gstin', p?.gstin || '', 'maxlength="20"') +
      '</div>' +
      input('Party group', 'group', p?.group || 'General', 'list="partyGroupDatalist"') +
      '<datalist id="partyGroupDatalist">' +
      existingGroups.map((g) => '<option value="' + esc(g) + '">').join('') +
      '</datalist>' +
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
          address: (d.address || '').trim(),
          state: (d.state || '').trim(),
          gstin: (d.gstin || '').trim().toUpperCase(),
          group: (d.group || 'General').trim() || 'General',
          open,
          date: p?.date || today(),
        }),
      });
      if (res && res.state) state = res.state;
      if (onCreated && res?.party) onCreated(res.party);
    }
  );
}

function editSimpleTransaction(existing) {
  const type = existing.type;
  const expense = type === 'Expense';
  const partyOptions = state.parties.map((p) => [p.id, p.name]);
  const expCats = (state.expenseCategories || [
    'Rent',
    'Electricity',
    'Salary',
    'Transport',
    'Internet',
    'Maintenance',
    'Miscellaneous',
  ]).map((c) => [c, c]);
  let attachments = Array.isArray(existing.attachments) ? [...existing.attachments] : [];

  openForm(
    'Edit ' + type,
    (expense
      ? opt('Expense category', 'expenseCategory', expCats)
      : opt('Party', 'party', partyOptions)) +
      input('Amount (₹)', 'amount', existing.amount, nums) +
      opt(
        'Payment method',
        'paymentMethod',
        ['Cash', 'Bank', 'UPI', 'Card', 'Cheque'].map((m) => [m, m])
      ) +
      input(expense ? 'Expense category or description' : 'Note', 'note', existing.note, expense ? 'required' : '') +
      input('Date', 'date', existing.date, 'type="date" required') +
      (expense
        ? '<label>Receipt attachment (optional)<input type="file" name="expReceipt" accept="image/*,.pdf"></label>' +
          (attachments.length
            ? '<div class="muted" style="font-size:12px">Attached: ' +
              esc(attachments.map((a) => a.name).join(', ')) +
              '</div>'
            : '')
        : ''),
    async (d) => {
      const pm = d.paymentMethod || 'Cash';
      const channel = pm === 'Cash' ? 'Cash' : 'Bank';
      const res = await api('/api/transactions/' + encodeURIComponent(existing.id), {
        method: 'PUT',
        body: JSON.stringify({
          type,
          party: d.party || '',
          amount: Number(d.amount),
          channel,
          paymentMethod: pm,
          payments: [{ method: pm, account: channel, amount: Number(d.amount), reference: '' }],
          expenseCategory: expense ? d.expenseCategory || '' : undefined,
          note: d.note || '',
          date: d.date,
          attachments,
        }),
      });
      if (res && res.state) state = res.state;
    }
  );
  if (!expense && form.elements.party) form.elements.party.value = existing.party;
  if (expense && form.elements.expenseCategory) {
    form.elements.expenseCategory.value = existing.expenseCategory || expCats[0][0];
  }
  if (form.elements.paymentMethod) {
    form.elements.paymentMethod.value =
      existing.paymentType && ['Cash', 'Bank', 'UPI', 'Card', 'Cheque'].includes(existing.paymentType)
        ? existing.paymentType
        : existing.channel === 'Bank'
        ? 'Bank'
        : 'Cash';
  }
  const recEl = form.elements?.expReceipt;
  if (recEl) {
    recEl.onchange = () => {
      const f = recEl.files[0];
      if (!f) return;
      if (f.size > 900000) {
        alert('Choose a receipt under 900 KB.');
        recEl.value = '';
        return;
      }
      const r = new FileReader();
      r.onload = () => {
        attachments = [{ name: f.name, type: f.type, size: f.size, data: r.result }];
      };
      r.readAsDataURL(f);
    };
  }
}

function transaction(type) {
  if (['Sale', 'Sale Order', 'Credit Note', 'Purchase', 'Purchase Order', 'Debit Note'].includes(type)) {
    startSaleOrPurchasePage(type);
    return;
  }

  const expense = type === 'Expense';
  const payment = !expense;
  if (payment && !state.parties.length) {
    alert('Add the customer or supplier first.');
    partyForm();
    return;
  }

  const partyOptions = state.parties.map((p) => [p.id, p.name]);
  const expCats = (state.expenseCategories || [
    'Rent',
    'Electricity',
    'Salary',
    'Transport',
    'Internet',
    'Maintenance',
    'Miscellaneous',
  ]).map((c) => [c, c]);
  const idemKey = crypto.randomUUID();
  let attachments = [];

  openForm(
    type,
    (expense
      ? opt('Expense category', 'expenseCategory', expCats)
      : opt('Party', 'party', partyOptions)) +
      input('Amount (₹)', 'amount', '', nums) +
      opt(
        'Payment method',
        'paymentMethod',
        ['Cash', 'Bank', 'UPI', 'Card', 'Cheque'].map((m) => [m, m])
      ) +
      input(expense ? 'Expense category or description' : 'Note', 'note', '', expense ? 'required' : '') +
      input('Date', 'date', today(), 'type="date" required') +
      (expense
        ? '<label>Receipt attachment (optional)<input type="file" name="expReceipt" accept="image/*,.pdf"></label>'
        : ''),
    async (d) => {
      const pm = d.paymentMethod || 'Cash';
      const channel = pm === 'Cash' ? 'Cash' : 'Bank';
      const res = await api('/api/transactions', {
        method: 'POST',
        body: JSON.stringify({
          type,
          party: d.party || '',
          amount: Number(d.amount),
          channel,
          paymentMethod: pm,
          payments: [{ method: pm, account: channel, amount: Number(d.amount), reference: '' }],
          expenseCategory: expense ? d.expenseCategory || '' : undefined,
          note: d.note || '',
          date: d.date,
          attachments,
          idempotencyKey: idemKey,
        }),
      });
      if (res && res.state) state = res.state;
    }
  );
  if (screen === 'party' && form.elements.party) {
    form.elements.party.value = partyId;
  }
  const recEl = form.elements?.expReceipt;
  if (recEl) {
    recEl.onchange = () => {
      const f = recEl.files[0];
      if (!f) return;
      if (f.size > 900000) {
        alert('Choose a receipt under 900 KB.');
        recEl.value = '';
        return;
      }
      const r = new FileReader();
      r.onload = () => {
        attachments = [{ name: f.name, type: f.type, size: f.size, data: r.result }];
      };
      r.readAsDataURL(f);
    };
  }
}

function openBarcodeModal(onPickProduct = null) {
  if (typeof openScannerModal === 'function') {
    return openScannerModal({
      mode: onPickProduct ? 'sale' : 'lookup',
      onResult: (_code, lookup) => {
        if (onPickProduct && lookup?.product) {
          onPickProduct(lookup.product);
        } else if (lookup?.product) {
          selected = lookup.product.id;
          go('detail');
        }
      },
      onCreateProduct: (code) => edit({ code }),
    });
  }
  const canScan =
    typeof window !== 'undefined' &&
    'BarcodeDetector' in window &&
    navigator.mediaDevices?.getUserMedia;

  openForm(
    'Barcode Scanner & Lookup',
    '<p class="muted" style="margin-top:0">Enter a barcode or item code below' +
      (canScan ? ' or scan with your camera.' : ' (camera scanning is unavailable in this browser).') +
      '</p>' +
      (canScan
        ? '<div class="btn-row"><button type="button" class="primary" id="startCamScan">Scan with Camera</button></div><video id="camPreview" class="cam-preview" hidden playsinline></video>'
        : '') +
      input('Barcode / Item code', 'barcode', onPickProduct ? '' : query, 'id="manualBarcodeInput" autofocus') +
      '<div id="barcodeMatches" class="surface" style="margin-top:8px"></div>',
    async (d) => {
      const codeVal = String(d.barcode || '').trim();
      if (onPickProduct) {
        const hit =
          state.products.find((p) => String(p.code || '').toLowerCase() === codeVal.toLowerCase()) ||
          state.products.find((p) => matchesItemQuery(p, codeVal));
        if (!hit) throw Error('No matching item found for that barcode.');
        onPickProduct(hit);
        return;
      }
      query = codeVal;
      itemTab = 'PRODUCT';
    },
    { saveLabel: onPickProduct ? 'Select Item' : 'Apply Search', btnClass: 'primary' }
  );

  const manualInput = document.getElementById('manualBarcodeInput');
  const matchBox = document.getElementById('barcodeMatches');
  const renderMatches = () => {
    const q = manualInput.value.trim().toLowerCase();
    if (!q) {
      matchBox.innerHTML =
        '<div class="muted" style="padding:10px">Type a barcode or code to see matching items.</div>';
      return;
    }
    const hits = state.products.filter((p) => matchesItemQuery(p, q)).slice(0, 5);
    matchBox.innerHTML =
      hits
        .map(
          (p) =>
            '<button type="button" class="list-row line" data-bar-pick="' +
            esc(p.id) +
            '"><span><b>' +
            esc(p.name) +
            '</b><br><small class="muted">' +
            esc(p.code || 'No code') +
            '</small></span><span>' +
            money(p.sale) +
            '</span></button>'
        )
        .join('') || '<div class="muted" style="padding:10px">No matching items found.</div>';

    document.querySelectorAll('[data-bar-pick]').forEach((b) => {
      b.onclick = () => {
        const hit = state.products.find((x) => x.id === b.dataset.barPick);
        modal.close();
        if (onPickProduct && hit) {
          onPickProduct(hit);
        } else if (hit) {
          selected = hit.id;
          go('detail');
        }
      };
    });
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
        alert('Camera scanning could not start. Enter the barcode manually above.');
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

  if (drawer.open) {
    if (typeof closeDrawerNav === 'function') closeDrawerNav({ silentHistory: true });
    else drawer.close();
  }

  if (a.startsWith('ext:')) {
    const serviceName = a.slice(4);
    openForm(
      serviceName + ' · External Integration',
      '<div class="notice"><b>External Integration Required</b><br>' +
        esc(serviceName) +
        ' is a third-party external service and is not included inside this local store database.</div>',
      null,
      { infoOnly: true }
    );
    return;
  }

  if (a === 'menu') return menu();
  if (a === 'goBack') {
    if (typeof handleBackAction === 'function') {
      handleBackAction();
      return;
    }
    go(backTarget && homeTab(backTarget) ? backTarget : 'Parties', { fromBack: true });
    return;
  }
  if (a === 'Parties' || a === 'Transactions' || a === 'homeItems') {
    backTarget = a;
    go(a, a === 'Parties' ? { clearStack: true } : {});
    return;
  }
  if (a === 'PartiesGet') {
    partyFilter = { receivable: true, payable: false, groups: [] };
    page('All Parties');
    return;
  }
  if (a === 'PartiesGive') {
    partyFilter = { receivable: false, payable: true, groups: [] };
    page('All Parties');
    return;
  }
  if (a === 'openPartyFilter') return openPartyFilterSheet();
  if (a === 'clearPartyFilters') {
    partyFilter = { receivable: false, payable: false, groups: [] };
    render();
    return;
  }
  if (a === 'openTxFilter') return openTxFilterSheet();
  if (a === 'partyOverflow') {
    openForm(
      'Party List Options',
      opt('Sort parties by', 'sort', [
        ['recent', 'Last transaction date'],
        ['name', 'Party name (A–Z)'],
        ['balance', 'Highest balance'],
      ]),
      async (d) => {
        partySort = d.sort;
      },
      { saveLabel: 'Apply', btnClass: 'primary' }
    );
    if (form.elements.sort) form.elements.sort.value = partySort;
    return;
  }
  if (a === 'itemFilterModal') return openItemFilterSheet();
  if (a === 'itemOverflow') {
    openSheet(
      'Items Options',
      '<button type="button" class="list-row" id="ioExcel">Export Items to Excel (.csv)</button>' +
        '<button type="button" class="list-row" id="ioImport">Import Items (.xlsx / .xls / .csv)</button>' +
        '<button type="button" class="list-row" id="ioAddProd">Add Product</button>' +
        '<button type="button" class="list-row" id="ioAddServ">Add Service</button>' +
        '<button type="button" class="list-row" id="ioFields">Custom &amp; Optional Field Settings</button>',
      () => {
        document.getElementById('ioExcel').onclick = () => {
          closeSheet();
          exportExcelCsv('store-items.csv', [
            ['Item', 'Code', 'Category', 'Sale Price', 'Purchase Price', 'Stock', 'Unit'],
            ...state.products.map((p) => [p.name, p.code, p.category, p.sale, p.cost, p.qty, p.unit]),
          ]);
        };
        document.getElementById('ioImport').onclick = () => {
          closeSheet();
          if (typeof resetImportState === 'function') resetImportState();
          go('importItems');
        };
        document.getElementById('ioAddProd').onclick = () => {
          closeSheet();
          edit(null, 'Product');
        };
        document.getElementById('ioAddServ').onclick = () => {
          closeSheet();
          edit(null, 'Service');
        };
        document.getElementById('ioFields').onclick = () => {
          closeSheet();
          openFieldConfigModal();
        };
      }
    );
    return;
  }
  if (a === 'importItems') {
    if (typeof resetImportState === 'function') resetImportState();
    return go('importItems');
  }
  if (a === 'billingSettings') return openFieldConfigModal();
  if (a === 'barcodeScan') return openBarcodeModal();
  if (a === 'printBarcodeLabel') {
    const p = product();
    if (p && typeof openPrintBarcodeLabelModal === 'function') return openPrintBarcodeLabelModal(p);
    return;
  }
  if (a === 'manageExpenseCats') {
    const curCats = (state.expenseCategories || []).join('\n');
    return openForm(
      'Expense Categories',
      '<label>One category per line<textarea name="cats" rows="7">' + esc(curCats) + '</textarea></label>',
      async (d) => {
        const list = String(d.cats || '')
          .split(/[\n,]+/)
          .map((x) => x.trim())
          .filter(Boolean);
        const res = await api('/api/settings', {
          method: 'PUT',
          body: JSON.stringify({ expenseCategories: list }),
        });
        if (res) state = res;
      },
      { btnClass: 'primary', saveLabel: 'Save Categories' }
    );
  }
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
    if (typeof resetImportState === 'function') resetImportState();
    if (typeof resetNavigationHistory === 'function') resetNavigationHistory();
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
    openSheet(
      'Quick Add',
      [
        ['Add Sale', 'Sale (Invoice)'],
        ['Add Purchase', 'Purchase (Bill)'],
        ['Add Sale Order', 'Sale Order'],
        ['Add Purchase Order', 'Purchase Order'],
        ['Add Credit Note', 'Credit Note'],
        ['Add Debit Note', 'Debit Note'],
        ['Add Expense', 'Expense'],
        ['Take Payment', 'Take Payment'],
        ['Pay Party', 'Pay Party'],
        ['New Party', 'New Party'],
        ['New Item', 'New Item'],
      ]
        .map(
          ([action, label]) =>
            '<button type="button" class="list-row" data-q-act="' + esc(action) + '">' + esc(label) + '</button>'
        )
        .join(''),
      () => {
        document.querySelectorAll('[data-q-act]').forEach((b) => {
          b.onclick = () => {
            const target = b.dataset.qAct;
            closeSheet();
            act(target);
          };
        });
      }
    );
    return;
  }
  if (a === 'New Item') return edit(null, 'Product');
  if (a === 'New Service') return edit(null, 'Service');
  if (a === 'Edit item') return edit(product());
  if (a === 'itemDetailMenu') return openItemMenuSheet(product());
  if (a === 'restoreDetailItem') {
    return restoreProductAction(product()).catch((err) => alert(err.message || 'Could not restore item.'));
  }
  if (a === 'stock') return adjustStock();
  if (a === 'exportItem') {
    const p = product();
    if (!p) return;
    return exportExcelCsv(`item-${p.name.replace(/[^a-z0-9]+/gi, '-')}.csv`, [
      ['Item', 'Code', 'Category', 'Sale Price', 'Purchase Price', 'Available Stock', 'Stock Value'],
      [p.name, p.code, p.category, p.sale, p.cost, p.qty, p.qty * p.cost],
      [],
      ['Transaction Type', 'Date', 'Quantity', 'Total Amount', 'Reason'],
      ...state.log
        .filter((t) => t.id === p.id)
        .map((t) => [
          t.type,
          shortDate(t.date),
          t.change,
          t.totalAmount ?? Math.abs(t.change) * p.cost,
          t.reason || '',
        ]),
    ]);
  }
  if (a === 'New Party' || a === 'editParty') {
    return partyForm(a === 'editParty' ? state.parties.find((p) => p.id === partyId) : null);
  }
  if (a.startsWith('Add ') || ['Take Payment', 'Pay Party'].includes(a)) {
    return transaction(a.replace(/^Add /, ''));
  }
  if (a === 'company' || a === 'invoiceSettings') {
    let customLogo = state.shopLogo || '';
    const previewSrc = customLogo || '/assets/bismillah-logo.jpg';
    openForm(
      'Invoice & Shop Settings',
      input('Shop name', 'shop', state.shop, 'required') +
        '<div style="display:flex;align-items:center;gap:10px;margin:8px 0 12px">' +
        '<img id="invLogoPreview" src="' +
        esc(previewSrc) +
        '" alt="Shop logo preview" style="width:52px;height:52px;object-fit:contain;border:1px solid var(--line);border-radius:8px;background:#fff">' +
        '<div style="flex:1"><label style="margin:0">Shop Logo (optional override)<input type="file" name="shopLogoFile" accept="image/*"></label>' +
        '<button type="button" id="resetShopLogoBtn" class="plain" style="padding:2px 0;font-size:12px">Use Default Bismillah Logo</button></div>' +
        '</div>' +
        input('Shop contact number', 'phone', state.phone || '', 'type="tel"') +
        input('Website URL', 'websiteUrl', state.websiteUrl || '', 'type="url"') +
        '<label>Shop address<textarea name="shopAddress" rows="2">' +
        esc(state.shopAddress || '') +
        '</textarea></label>' +
        '<label class="sheet-opt" style="padding:6px 0"><span>GST Registered (issue TAX INVOICE &amp; charge GST)</span><input type="checkbox" name="gstRegistered"' +
        (state.gstRegistered ? ' checked' : '') +
        '></label>' +
        '<div class="grid-2">' +
        input('GSTIN', 'gstin', state.gstin || '', 'maxlength="20"') +
        input('Business State', 'defaultState', state.defaultState || '') +
        '</div>' +
        '<div class="grid-2">' +
        input('Invoice prefix', 'invoicePrefix', state.invoicePrefix || 'INV', 'maxlength="12"') +
        input('Authorised signatory', 'signatureText', state.signatureText || 'Authorised Signatory', 'maxlength="120"') +
        '</div>' +
        '<label>Warranty information<textarea name="warrantyInfo" rows="2">' +
        esc(state.warrantyInfo || '') +
        '</textarea></label>' +
        '<label>Default Terms &amp; Conditions<textarea name="invoiceTerms" rows="2">' +
        esc(state.invoiceTerms || '') +
        '</textarea></label>' +
        input(
          'Thank-you message',
          'invoiceThankYou',
          state.invoiceThankYou || 'Thank you for shopping with Bismillah Mobiles!'
        ) +
        input('Company email (optional)', 'email', state.email || '', 'type="email"'),
      async (d) => {
        if (!d.shop.trim()) throw Error('Enter the shop name.');
        const gstReg = Boolean(d.gstRegistered);
        const gstVal = (d.gstin || '').trim().toUpperCase();
        if (gstReg && !gstVal) {
          throw Error('Enter a valid GSTIN before enabling GST Registered status.');
        }
        const res = await api('/api/settings', {
          method: 'PUT',
          body: JSON.stringify({
            shop: d.shop.trim(),
            shopLogo: customLogo,
            shopAddress: (d.shopAddress || '').trim(),
            phone: (d.phone || '').trim(),
            email: (d.email || '').trim(),
            websiteUrl: (d.websiteUrl || '').trim(),
            gstRegistered: gstReg,
            gstin: gstVal,
            defaultState: (d.defaultState || '').trim(),
            invoicePrefix: (d.invoicePrefix || 'INV').trim(),
            warrantyInfo: (d.warrantyInfo || '').trim(),
            signatureText: (d.signatureText || 'Authorised Signatory').trim(),
            invoiceTerms: (d.invoiceTerms || '').trim(),
            invoiceThankYou: (d.invoiceThankYou || '').trim(),
          }),
        });
        if (res) state = res;
      },
      { btnClass: 'primary', saveLabel: 'Save Settings' }
    );

    const logoInput = form.elements.shopLogoFile;
    const prevImg = document.getElementById('invLogoPreview');
    const resetLogoBtn = document.getElementById('resetShopLogoBtn');
    const saveSettingsBtn = document.getElementById('modalSave');
    if (logoInput) {
      logoInput.onchange = () => {
        const f = logoInput.files[0];
        if (!f) return;
        if (f.size > 700000) {
          alert('Choose a logo image under 700 KB.');
          logoInput.value = '';
          return;
        }
        if (saveSettingsBtn) saveSettingsBtn.disabled = true;
        const r = new FileReader();
        r.onload = () => {
          customLogo = r.result;
          if (prevImg) prevImg.src = customLogo;
          if (saveSettingsBtn) saveSettingsBtn.disabled = false;
        };
        r.onerror = () => {
          if (saveSettingsBtn) saveSettingsBtn.disabled = false;
          alert('Could not read logo image.');
        };
        r.readAsDataURL(f);
      };
    }
    if (resetLogoBtn) {
      resetLogoBtn.onclick = () => {
        customLogo = '';
        if (logoInput) logoInput.value = '';
        if (prevImg) prevImg.src = '/assets/bismillah-logo.jpg';
      };
    }
    return;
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
    return exportExcelCsv('transactions.csv', [
      ['Date', 'Invoice #', 'Type', 'Party', 'Description', 'Amount', 'Balance Due', 'Account'],
      ...state.entries.map((e) => [
        e.date,
        e.invoiceNo || '',
        e.type,
        state.parties.find((p) => p.id === e.party)?.name || 'Walk-in / Cash',
        e.note,
        e.amount,
        e.balanceDue ?? 0,
        e.paymentType || e.channel,
      ]),
    ]);
  }
  if (a === 'catalog') {
    return exportExcelCsv('store-catalogue.csv', [
      ['Item', 'Category', 'Sale price (INR)', 'In stock'],
      ...state.products.map((p) => [p.name, p.category, p.sale, p.qty]),
    ]);
  }
  page(a);
}

function edit(old, defaultKind = 'Product') {
  const isExisting = Boolean(old && old.id);
  const p = old || {};
  const kindVal = p.kind || defaultKind;
  const number = 'type="number" min="0" step="0.01" required';
  let photo = p.photo || '';

  openForm(
    isExisting ? 'Edit Item' : kindVal === 'Service' ? 'New Service' : 'New Item',
    opt(
      'Item type',
      'kind',
      (kindVal === 'Service' ? ['Service', 'Product'] : ['Product', 'Service']).map((v) => [v, v])
    ) +
      input('Item name', 'name', p.name, 'required maxlength="150"') +
      input('Unit', 'unit', p.unit || 'Piece') +
      '<div style="display:flex;gap:6px;align-items:end">' +
      '<div style="flex:1">' +
      input('Item code / Barcode', 'code', p.code || '', 'id="editProdCodeInp"') +
      '</div>' +
      '<button type="button" class="square-btn" id="editScanCodeBtn" aria-label="Scan barcode">' +
      ICONS.barcode +
      '</button>' +
      '<button type="button" id="editGenCodeBtn" style="padding:10px 12px;font-size:12px">Generate</button>' +
      '</div>' +
      input(
        'Additional barcodes (comma-separated, optional)',
        'extraBarcodes',
        Array.isArray(p.extraBarcodes) ? p.extraBarcodes.join(', ') : ''
      ) +
      '<div class="grid-2">' +
      input('Item category', 'category', p.category || '') +
      input('Brand', 'brand', p.brand || '') +
      '</div>' +
      '<div class="grid-2">' +
      input('Model', 'model', p.model || '') +
      input('Variant / Specs', 'variant', p.variant || '') +
      '</div>' +
      input('Description', 'desc', p.desc || '') +
      '<div class="grid-2">' +
      input('HSN/SAC code', 'hsn', p.hsn || '') +
      input('Low stock alert qty', 'lowStockThreshold', p.lowStockThreshold ?? 3, 'type="number" min="0" step="1"') +
      '</div>' +
      input('Batch number', 'batch', p.batch || '') +
      input('Serial / IMEI number', 'serial', p.serial || '') +
      '<div class="grid-2">' +
      input('MRP (₹)', 'mrp', p.mrp ?? 0, 'type="number" min="0" step="0.01"') +
      input('Quality type', 'quality', p.quality || '') +
      '</div>' +
      '<label class="sheet-opt" style="padding:6px 0"><span>Warranty Applicable</span><input type="checkbox" name="warrantyApplicable" id="prodWarChk"' +
      (p.warrantyApplicable ? ' checked' : '') +
      '></label>' +
      '<div id="prodWarBox"' +
      (p.warrantyApplicable ? '' : ' hidden') +
      ' style="border:1px solid var(--line);border-radius:10px;padding:10px;margin-bottom:8px;background:#fafcff">' +
      opt(
        'Warranty Type',
        'warrantyType',
        ['Manufacturer', 'Shop', 'Extended Warranty'].map((t) => [t, t])
      ) +
      '<div class="grid-2">' +
      input('Duration', 'warrantyDuration', p.warrantyDuration ?? 12, 'type="number" min="0" step="1"') +
      opt('Duration Unit', 'warrantyUnit', ['Months', 'Days', 'Years'].map((u) => [u, u])) +
      '</div>' +
      input('Warranty Provider', 'warrantyProvider', p.warrantyProvider || '') +
      input('Warranty Terms', 'warrantyTerms', p.warrantyTerms || '') +
      input('Warranty Exclusions', 'warrantyExclusions', p.warrantyExclusions || '') +
      '</div>' +
      '<label>Item photo<input type="file" name="picture" accept="image/*"></label>' +
      '<div class="line"><button type="button" id="priceTab">Pricing</button><button type="button" id="stockTab">Stock</button></div>' +
      '<section id="priceFields">' +
      input('Sale price (₹)', 'sale', p.sale ?? 0, number) +
      input('Purchase price (₹)', 'cost', p.cost ?? 0, number) +
      '<div class="grid-2">' +
      opt(
        'Price basis',
        'basis',
        (p.basis === 'With tax' ? ['With tax', 'Without tax'] : ['Without tax', 'With tax']).map(
          (v) => [v, v]
        )
      ) +
      input('GST Rate (%)', 'taxRate', p.taxRate ?? 0, 'type="number" min="0" max="100" step="0.01"') +
      '</div>' +
      '</section>' +
      '<section hidden id="stockFields">' +
      (old
        ? '<p>In stock · ' + qtyFmt(p.qty) + '</p>'
        : input('Opening stock', 'qty', 0, 'type="number" step="1" required')) +
      '</section>',
    async (d) => {
      const name = d.name.trim();
      const code = d.code.trim();
      if (!name) throw Error('Enter the item name.');
      const payload = {
        name,
        code,
        extraBarcodes: String(d.extraBarcodes || '')
          .split(/[\n,]+/)
          .map((x) => x.trim())
          .filter(Boolean),
        category: d.category.trim(),
        brand: (d.brand || '').trim(),
        model: (d.model || '').trim(),
        variant: (d.variant || '').trim(),
        desc: d.desc.trim(),
        kind: d.kind,
        unit: d.unit,
        hsn: d.hsn,
        batch: d.batch,
        serial: d.serial,
        mrp: Number(d.mrp || 0),
        quality: d.quality || '',
        lowStockThreshold: Number(d.lowStockThreshold || 3),
        warrantyApplicable: Boolean(d.warrantyApplicable),
        warrantyType: d.warrantyType || 'Manufacturer',
        warrantyDuration: Number(d.warrantyDuration || 0),
        warrantyUnit: d.warrantyUnit || 'Months',
        warrantyProvider: (d.warrantyProvider || '').trim(),
        warrantyTerms: (d.warrantyTerms || '').trim(),
        warrantyExclusions: (d.warrantyExclusions || '').trim(),
        basis: d.basis,
        taxRate: Number(d.taxRate || 0),
        photo,
        sale: Number(d.sale),
        cost: Number(d.cost),
        qty: isExisting ? p.qty : Number(d.qty),
      };
      const url = isExisting ? '/api/products/' + encodeURIComponent(p.id) : '/api/products';
      const method = isExisting ? 'PUT' : 'POST';
      const res = await api(url, { method, body: JSON.stringify(payload) });
      if (res && res.state) state = res.state;
      if (!isExisting) {
        query = '';
        itemTab = d.kind === 'Service' ? 'SERVICE' : 'PRODUCT';
        if (screen !== 'homeItems') screen = 'items';
      }
    },
    { trackUnsaved: true }
  );

  if (form.elements.warrantyType) form.elements.warrantyType.value = p.warrantyType || 'Manufacturer';
  if (form.elements.warrantyUnit) form.elements.warrantyUnit.value = p.warrantyUnit || 'Months';
  const warChk = document.getElementById('prodWarChk');
  const warBox = document.getElementById('prodWarBox');
  if (warChk && warBox) {
    warChk.onchange = () => {
      warBox.hidden = !warChk.checked;
    };
  }
  const genBtn = document.getElementById('editGenCodeBtn');
  if (genBtn) {
    genBtn.onclick = async () => {
      genBtn.disabled = true;
      try {
        const res = await api('/api/barcode/generate', { method: 'POST' });
        const inp = document.getElementById('editProdCodeInp');
        if (inp && res?.barcode) inp.value = res.barcode;
      } catch (err) {
        alert(err.message);
      } finally {
        genBtn.disabled = false;
      }
    };
  }
  const scBtn = document.getElementById('editScanCodeBtn');
  if (scBtn && typeof openScannerModal === 'function') {
    scBtn.onclick = () => {
      const inp = document.getElementById('editProdCodeInp');
      const captured = {
        ...p,
        ...(typeof form !== 'undefined' && form ? Object.fromEntries(new FormData(form)) : {}),
        extraBarcodes: form?.elements?.extraBarcodes
          ? form.elements.extraBarcodes.value
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : p.extraBarcodes || [],
        warrantyApplicable: Boolean(document.getElementById('prodWarChk')?.checked),
        photo,
      };
      openScannerModal({
        mode: 'fill',
        initialValue: inp?.value || '',
        onCode: (codeStr) => {
          edit({ ...captured, code: codeStr }, captured.kind || kindVal);
        },
        onCancel: () => {
          edit(captured, captured.kind || kindVal);
        },
      });
    };
  }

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
  const printBtn = e.target.closest('[data-print-tx]');
  if (printBtn) {
    e.stopPropagation();
    const entry = state.entries.find((x) => x.id === printBtn.dataset.printTx);
    if (entry) printTransaction(entry);
    return;
  }

  const shareTxBtn = e.target.closest('[data-share-tx]');
  if (shareTxBtn) {
    e.stopPropagation();
    const entry = state.entries.find((x) => x.id === shareTxBtn.dataset.shareTx);
    if (entry) shareTransaction(entry);
    return;
  }

  const menuTxBtn = e.target.closest('[data-menu-tx]');
  if (menuTxBtn) {
    e.stopPropagation();
    const entry = state.entries.find((x) => x.id === menuTxBtn.dataset.menuTx);
    if (entry) openTxMenuSheet(entry);
    return;
  }

  const shareBtn = e.target.closest('[data-share-item]');
  if (shareBtn) {
    e.stopPropagation();
    const item = state.products.find((x) => x.id === shareBtn.dataset.shareItem);
    if (item) {
      exportExcelCsv('item.csv', [
        ['Item', 'Barcode', 'Category', 'Sale price', 'Purchase price', 'In stock'],
        [item.name, item.code, item.category, item.sale, item.cost, item.qty],
      ]);
    }
    return;
  }

  const menuItemBtn = e.target.closest('[data-menu-item]');
  if (menuItemBtn) {
    e.stopPropagation();
    const item = state.products.find((x) => x.id === menuItemBtn.dataset.menuItem);
    if (item) openItemMenuSheet(item);
    return;
  }

  const rmTxChip = e.target.closest('[data-remove-tx-filter]');
  if (rmTxChip) {
    txFilterTypes = txFilterTypes.filter((t) => t !== rmTxChip.dataset.removeTxFilter);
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
    backTarget = screen === 'All Parties' ? 'All Parties' : 'Parties';
    partyId = partyEl.dataset.party;
    go('party');
    return;
  }

  const prodEl = e.target.closest('[data-id]');
  if (prodEl) {
    backTarget = screen === 'homeItems' ? 'homeItems' : 'items';
    selected = prodEl.dataset.id;
    go('detail');
  }
});

// Mobile keyboard handling: unfix bottom bars and scroll focused input into view
if (typeof window !== 'undefined' && window.visualViewport) {
  const baseH = window.innerHeight;
  window.visualViewport.addEventListener('resize', () => {
    const kbdOpen = baseH - window.visualViewport.height > 140;
    document.body.classList.toggle('kbd-open', kbdOpen);
  });
}

document.addEventListener('focusin', (e) => {
  const t = e.target;
  if (t && ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) && typeof t.scrollIntoView === 'function') {
    setTimeout(() => t.scrollIntoView({ block: 'center', behavior: 'smooth' }), 180);
  }
});

window.onAuthExpired = () => {
  authState = { checked: true, authenticated: false, username: '' };
  state = emptyStoreState();
  if (typeof resetNavigationHistory === 'function') resetNavigationHistory();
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
  if (
    document.visibilityState === 'visible' &&
    authState.authenticated &&
    !modal.open &&
    !['saleForm', 'purchaseForm', 'addLineItem'].includes(screen)
  ) {
    refreshState()
      .then(render)
      .catch(() => render());
  }
});

async function boot() {
  if (typeof initBrowserHistory === 'function') initBrowserHistory();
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
    if (typeof resetImportState === 'function') resetImportState();
    if (typeof resetNavigationHistory === 'function') resetNavigationHistory();
    dataState = { status: 'idle', error: '' };
    loginError = err.message || 'Could not connect to server.';
  }
  render();
}

if (
  typeof navigator !== 'undefined' &&
  'serviceWorker' in navigator &&
  typeof window.addEventListener === 'function'
) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        if (reg && typeof reg.update === 'function') reg.update().catch(() => {});
      })
      .catch(() => {});
  });
}

boot();
