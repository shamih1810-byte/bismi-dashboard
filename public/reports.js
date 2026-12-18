const REPORT_GROUPS = [
  {
    title: 'Transaction',
    items: [
      { key: 'sale-report', label: 'Sale Report', crown: false },
      { key: 'purchase-report', label: 'Purchase Report', crown: false },
      { key: 'day-book', label: 'Day Book', crown: false },
      { key: 'all-transactions', label: 'All Transactions', crown: false },
      { key: 'bill-wise-profit', label: 'Bill Wise Profit', crown: true },
      { key: 'profit-loss', label: 'Profit & Loss', crown: false },
      { key: 'cashflow', label: 'Cashflow', crown: false },
      { key: 'balance-sheet', label: 'Balance Sheet', crown: true },
    ],
  },
  {
    title: 'Party reports',
    items: [
      { key: 'party-statement', label: 'Party Statement', crown: false },
      { key: 'party-wise-profit', label: 'Party Wise Profit & Loss', crown: true },
      { key: 'all-parties-report', label: 'All Parties Report', crown: false },
      { key: 'party-by-items', label: 'Party Report by Items', crown: false },
      { key: 'sale-purchase-by-party', label: 'Sale/Purchase by Party', crown: false },
    ],
  },
];

function monthSalesSum(year, monthIndex) {
  const prefix = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
  return state.entries
    .filter((e) => e.type === 'Sale' && String(e.date || '').startsWith(prefix))
    .reduce((s, e) => s + Number(e.amount || 0), 0);
}

function monthTypeSum(type, year, monthIndex) {
  const prefix = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
  return state.entries
    .filter((e) => e.type === type && String(e.date || '').startsWith(prefix))
    .reduce((s, e) => s + Number(e.amount || 0), 0);
}

function getSaleTrendMeta(curTotal, prevTotal) {
  if (curTotal === 0 && prevTotal === 0) {
    return { cls: '', arrow: '', text: 'No sales recorded this month' };
  }
  if (prevTotal === 0 && curTotal > 0) {
    return { cls: 'up', arrow: '↑', text: 'Sales active this month (no prior month sales)' };
  }
  if (curTotal === 0 && prevTotal > 0) {
    return { cls: '', arrow: '', text: 'No sales yet this month' };
  }
  const diffPct = Math.round(((curTotal - prevTotal) / prevTotal) * 100);
  if (diffPct > 0) {
    return { cls: 'up', arrow: '↑', text: `${diffPct}% Growth This Month` };
  }
  if (diffPct < 0) {
    return { cls: 'down', arrow: '↓', text: `${Math.abs(diffPct)}% Decline This Month` };
  }
  return { cls: 'up', arrow: '→', text: 'Same as last month' };
}

function buildSalesChartSvg(slots) {
  const width = 320;
  const height = 148;
  const padX = 24;
  const padTop = 16;
  const padBot = 28;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBot;

  const allVals = slots.flatMap((s) => [s.current, s.previous]);
  const maxVal = Math.max(...allVals, 1);

  const pts = (keyName) =>
    slots.map((s, idx) => {
      const x = slots.length === 1 ? width / 2 : padX + (idx * plotW) / (slots.length - 1);
      const val = s[keyName];
      const y = maxVal === 0 ? padTop + plotH : padTop + plotH - (val / maxVal) * plotH;
      return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), val, label: s.label };
    });

  const curPts = pts('current');
  const prevPts = pts('previous');
  const toPath = (arr) => arr.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join(' ');

  return (
    '<svg class="chart-svg" viewBox="0 0 ' +
    width +
    ' ' +
    height +
    '" aria-label="Monthly sale comparison chart">' +
    '<line x1="' +
    padX +
    '" y1="' +
    (padTop + plotH) +
    '" x2="' +
    (width - padX) +
    '" y2="' +
    (padTop + plotH) +
    '" stroke="#eef3f8" stroke-width="1"/>' +
    '<path d="' +
    toPath(prevPts) +
    '" fill="none" stroke="#9bc5f2" stroke-width="2.2" stroke-dasharray="5,4"/>' +
    prevPts
      .map((p) => `<circle cx="${p.x}" cy="${p.y}" r="3.2" fill="#7ab2ed"/>`)
      .join('') +
    '<path d="' +
    toPath(curPts) +
    '" fill="none" stroke="#2185e5" stroke-width="2.4"/>' +
    curPts
      .map((p) => `<circle cx="${p.x}" cy="${p.y}" r="3.5" fill="#2185e5"/>`)
      .join('') +
    curPts
      .map(
        (p) =>
          `<text x="${p.x}" y="${height - 6}" text-anchor="middle" font-size="11.5" fill="#7c8896">${esc(
            p.label
          )}</text>`
      )
      .join('') +
    '</svg>'
  );
}

function renderDashboardView() {
  const now = new Date();
  const curYear = now.getFullYear();
  const curMonth = now.getMonth();
  const curMonthName = MONTHS[curMonth];

  const prevDate = new Date(curYear, curMonth - 1, 1);
  const prevMonthSales = monthSalesSum(prevDate.getFullYear(), prevDate.getMonth());
  const curMonthSales = monthSalesSum(curYear, curMonth);
  const curMonthPurchases = monthTypeSum('Purchase', curYear, curMonth);
  const curMonthExpenses = monthTypeSum('Expense', curYear, curMonth);

  const slots = [-2, -1, 0].map((offset) => {
    const d = new Date(curYear, curMonth + offset, 1);
    const m = d.getMonth();
    const y = d.getFullYear();
    return {
      label: MONTHS[m],
      current: monthSalesSum(y, m),
      previous: monthSalesSum(y - 1, m),
    };
  });

  const trend = getSaleTrendMeta(curMonthSales, prevMonthSales);
  const youGet = sum(state.parties, (p) => Math.max(0, balance(p)));
  const youGive = sum(state.parties, (p) => Math.max(0, -balance(p)));
  const bankBal = Number(state.accounts?.Bank ?? 0);
  const cashBal = Number(state.accounts?.Cash ?? 0);

  return (
    '<div class="dash-wrap">' +
    '<section class="dash-banner">' +
    '<div class="dash-banner-text">' +
    '<h3>Store Reports</h3>' +
    '<p>View sales, profit, cashflow, and party reports from your database records.</p>' +
    '<button type="button" class="see-reports-btn" data-act="Reports">See Reports</button>' +
    '</div>' +
    '<div class="dash-banner-art" aria-hidden="true">' +
    '<svg width="78" height="78" viewBox="0 0 80 80" fill="none">' +
    '<rect x="16" y="14" width="46" height="54" rx="5" fill="#fff"/>' +
    '<rect x="24" y="24" width="24" height="4" rx="2" fill="#d5e5f7"/>' +
    '<rect x="24" y="34" width="30" height="4" rx="2" fill="#d5e5f7"/>' +
    '<rect x="24" y="44" width="18" height="4" rx="2" fill="#d5e5f7"/>' +
    '<circle cx="48" cy="54" r="9" fill="#f7c844"/>' +
    '<text x="48" y="58" text-anchor="middle" font-size="11" font-weight="700" fill="#8b5a00">₹</text>' +
    '<circle cx="24" cy="10" r="8" fill="#fff"/>' +
    '<text x="24" y="14" text-anchor="middle" font-size="12" font-weight="700" fill="#0c9b6e">+</text>' +
    '<circle cx="64" cy="20" r="8" fill="#fff"/>' +
    '<text x="64" y="24" text-anchor="middle" font-size="13" font-weight="700" fill="#18263b">−</text>' +
    '</svg></div></section>' +
    '<section class="cards-2">' +
    '<div class="card" data-act="PartiesGet" role="button" tabindex="0">' +
    '<div class="dash-card-head"><span class="circle-badge get">↙</span><span>You’ll Get</span></div>' +
    '<strong>' +
    money(youGet) +
    '</strong></div>' +
    '<div class="card" data-act="PartiesGive" role="button" tabindex="0">' +
    '<div class="dash-card-head"><span class="circle-badge give">↗</span><span>You’ll Give</span></div>' +
    '<strong>' +
    money(youGive) +
    '</strong></div></section>' +
    '<section class="chart-card">' +
    '<h3>Your Sale Overview (' +
    esc(curMonthName) +
    ')</h3>' +
    '<div class="chart-center">' +
    '<small>Total Sale</small>' +
    '<div class="sale-total ' +
    (curMonthSales > 0 ? 'green' : 'pink') +
    '">' +
    money(curMonthSales) +
    '</div>' +
    '<div class="trend-line">' +
    (trend.arrow ? '<span class="trend-ico ' + trend.cls + '">' + trend.arrow + '</span>' : '') +
    '<span>' +
    esc(trend.text) +
    '</span></div></div>' +
    buildSalesChartSvg(slots) +
    '<div class="chart-legend">' +
    '<span class="leg-item"><span class="leg-solid"></span>' +
    curYear +
    ' (Current)</span>' +
    '<span class="leg-item"><span class="leg-dash"></span>' +
    (curYear - 1) +
    ' (Last)</span></div></section>' +
    '<section class="cards-2">' +
    '<div class="card" data-act="Purchase" role="button" tabindex="0">' +
    '<div class="dash-card-head"><span>Purchases (' +
    esc(curMonthName) +
    ')</span></div>' +
    '<strong>' +
    money(curMonthPurchases) +
    '</strong></div>' +
    '<div class="card" data-act="Expense" role="button" tabindex="0">' +
    '<div class="dash-card-head"><span>Expenses (' +
    esc(curMonthName) +
    ')</span></div>' +
    '<strong>' +
    money(curMonthExpenses) +
    '</strong></div></section>' +
    '<section class="chart-card">' +
    '<h3>Cash &amp; Bank</h3>' +
    '<div class="cb-grid">' +
    '<div class="cb-box" data-act="Cash & Bank" role="button" tabindex="0"><small>Bank Balance</small><b class="' +
    (bankBal >= 0 ? 'green' : 'pink') +
    '">' +
    money(bankBal) +
    '</b></div>' +
    '<div class="cb-box" data-act="Cash & Bank" role="button" tabindex="0"><small>Cash In-Hand</small><b class="' +
    (cashBal >= 0 ? 'green' : 'pink') +
    '">' +
    money(cashBal) +
    '</b></div></div>' +
    '<div class="line" style="padding-top:4px;font-size:14px;font-weight:600"><span>List of Banks</span>' +
    btn('Open', 'Cash & Bank', 'plain') +
    '</div>' +
    '<div class="list-row" style="padding:10px 0 2px" data-act="Cash & Bank" role="button" tabindex="0">' +
    '<div class="line"><span>Primary Bank Account</span><b class="' +
    (bankBal >= 0 ? 'green' : 'pink') +
    '">' +
    money(bankBal) +
    '</b></div></div>' +
    '</section></div>'
  );
}

function renderReportsView() {
  const q = String(reportSearch || '').trim().toLowerCase();
  const groupsHtml = REPORT_GROUPS.map((g) => {
    const filtered = g.items.filter((it) => !q || it.label.toLowerCase().includes(q));
    if (!filtered.length) return '';
    return (
      '<section class="rep-group"><h3>' +
      esc(g.title) +
      '</h3>' +
      filtered
        .map(
          (it) =>
            '<button type="button" class="rep-row" data-report="' +
            esc(it.key) +
            '"><span>' +
            esc(it.label) +
            '</span>' +
            (it.crown ? '<span class="crown" title="Advanced report">' + ICONS.crown + '</span>' : '') +
            '</button>'
        )
        .join('') +
      '</section>'
    );
  })
    .filter(Boolean)
    .join('');

  return (
    (reportSearchOpen
      ? '<div class="search-wrap">' +
        '<label class="search-field-label" for="repSearchInput">Search reports</label>' +
        '<div class="search-box">' +
        ICONS.search +
        '<input id="repSearchInput" type="search" value="' +
        esc(reportSearch) +
        '"></div></div>'
      : '') +
    '<div class="reports-wrap">' +
    (!state.reportsTutorialDismissed
      ? '<section class="tut-card">' +
        '<div class="tut-top">' +
        '<div class="tut-play">' +
        ICONS.play +
        '</div>' +
        '<div class="tut-text"><b>Boost Business Growth with Reports</b>, Learn How in Tutorials!</div>' +
        '</div>' +
        '<div class="tut-actions">' +
        '<button type="button" class="tut-dismiss" data-act="dismissTutorial">DISMISS</button>' +
        '<button type="button" class="tut-watch" data-act="watchTutorial">WATCH NOW</button>' +
        '</div></section>'
      : '') +
    (groupsHtml || '<div class="empty card">No matching reports.</div>') +
    '</div>'
  );
}

function openReportsTutorialModal() {
  openForm(
    'Reports Walkthrough',
    '<div class="notice"><b>1. Transaction Reports</b><br>Sale Report, Purchase Report, Day Book, All Transactions, and Cashflow track every bill, payment, and shop expense directly from your PostgreSQL ledger.</div>' +
      '<div class="notice"><b>2. Profit &amp; Balance Sheet</b><br>Bill Wise Profit, Profit &amp; Loss, and Party Wise Profit &amp; Loss calculate profit using the item purchase cost captured when the sale is recorded. Older sales without a recorded purchase cost are clearly marked <b>Cost unavailable</b>.</div>' +
      '<div class="notice"><b>3. Party Reports</b><br>Use Party Statement, All Parties Report, Party Report by Items, and Sale/Purchase by Party to inspect balances, item volumes, and export CSV statements.</div>',
    null,
    { infoOnly: true }
  );
}

function saleEntryCostInfo(e) {
  if (Array.isArray(e.items) && e.items.length > 0) {
    let totalCost = 0;
    for (const it of e.items) {
      if (it.unitCost === null || it.unitCost === undefined || !Number.isFinite(Number(it.unitCost))) {
        return { known: false, cost: null, profit: null };
      }
      totalCost += Number(it.unitCost) * Number(it.qty || 1);
    }
    totalCost = Math.round(totalCost * 100) / 100;
    return { known: true, cost: totalCost, profit: Math.round((e.amount - totalCost) * 100) / 100 };
  }
  if (e.unitCost !== null && e.unitCost !== undefined && Number.isFinite(Number(e.unitCost))) {
    const qty = Number(e.qty || 1);
    const totalCost = Math.round(Number(e.unitCost) * qty * 100) / 100;
    return { known: true, cost: totalCost, profit: Math.round((e.amount - totalCost) * 100) / 100 };
  }
  return { known: false, cost: null, profit: null };
}

function partyNameById(id) {
  return state.parties.find((p) => p.id === id)?.name || 'Walk-in / Cash';
}

function renderReportDetailView() {
  const allLabels = REPORT_GROUPS.flatMap((g) => g.items);
  const meta = allLabels.find((x) => x.key === reportKey) || { label: 'Report' };
  const sales = state.entries.filter((e) => e.type === 'Sale');
  const purchases = state.entries.filter((e) => e.type === 'Purchase');
  const expenses = state.entries.filter((e) => e.type === 'Expense');

  let bodyHtml = '';

  if (reportKey === 'sale-report' || reportKey === 'purchase-report') {
    const target = reportKey === 'sale-report' ? 'Sale' : 'Purchase';
    const list = state.entries.filter((e) => e.type === target);
    bodyHtml =
      '<div class="card" style="margin:12px"><div class="line"><span>Total ' +
      target +
      ' (' +
      list.length +
      ' entries)</span><b>' +
      money(sum(list, (e) => e.amount)) +
      '</b></div></div>' +
      '<div class="surface">' +
      entries(list) +
      '</div>';
  } else if (reportKey === 'day-book' || reportKey === 'all-transactions') {
    const list = state.entries.slice().reverse();
    bodyHtml =
      '<div class="card" style="margin:12px">' +
      '<div class="line"><span>Total Entries</span><b>' +
      list.length +
      '</b></div>' +
      '<div class="line" style="margin-top:6px"><span>Sales</span><b class="green">' +
      money(total('Sale')) +
      '</b></div>' +
      '<div class="line" style="margin-top:6px"><span>Purchases</span><b>' +
      money(total('Purchase')) +
      '</b></div>' +
      '<div class="line" style="margin-top:6px"><span>Expenses</span><b class="pink">' +
      money(total('Expense')) +
      '</b></div></div>' +
      '<div class="surface">' +
      entries(state.entries) +
      '</div>';
  } else if (reportKey === 'bill-wise-profit') {
    let knownSales = 0;
    let knownCost = 0;
    let missingCount = 0;
    const rowsHtml = sales
      .slice()
      .reverse()
      .map((e) => {
        const info = saleEntryCostInfo(e);
        if (info.known) {
          knownSales += e.amount;
          knownCost += info.cost;
        } else {
          missingCount += 1;
        }
        return (
          '<tr><td>' +
          esc(shortDate(e.date)) +
          '<br><small class="muted">' +
          esc(partyNameById(e.party)) +
          '</small><br><small class="muted">' +
          esc(e.note) +
          '</small></td>' +
          '<td class="num">' +
          money(e.amount) +
          '</td>' +
          '<td class="num">' +
          (info.known
            ? money(info.cost) +
              '<br><b class="' +
              (info.profit >= 0 ? 'green' : 'pink') +
              '">' +
              money(info.profit) +
              '</b>'
            : '<span class="tag-warn">Cost unavailable</span>') +
          '</td></tr>'
        );
      })
      .join('');

    bodyHtml =
      '<div class="card" style="margin:12px">' +
      '<div class="line"><span>Total Sales</span><b>' +
      money(sum(sales, (e) => e.amount)) +
      '</b></div>' +
      '<div class="line" style="margin-top:6px"><span>Profit (bills with known cost)</span><b class="' +
      (knownSales - knownCost >= 0 ? 'green' : 'pink') +
      '">' +
      money(knownSales - knownCost) +
      '</b></div>' +
      (missingCount
        ? '<p class="muted" style="margin:8px 0 0;font-size:12.5px">' +
          missingCount +
          ' sale bill(s) marked <b>Cost unavailable</b> because historical purchase cost was not recorded.</p>'
        : '') +
      '</div>' +
      '<div class="surface">' +
      (rowsHtml
        ? '<table class="report-table"><thead><tr><th>Bill</th><th class="num">Sale</th><th class="num">Cost / Profit</th></tr></thead><tbody>' +
          rowsHtml +
          '</tbody></table>'
        : '<div class="empty">No sales recorded yet.</div>') +
      '</div>';
  } else if (reportKey === 'profit-loss') {
    let knownSales = 0;
    let knownCost = 0;
    let missingCount = 0;
    for (const e of sales) {
      const info = saleEntryCostInfo(e);
      if (info.known) {
        knownSales += e.amount;
        knownCost += info.cost;
      } else {
        missingCount += 1;
      }
    }
    const expTotal = sum(expenses, (e) => e.amount);
    const grossProfit = knownSales - knownCost;
    const netProfit = grossProfit - expTotal;
    bodyHtml =
      '<div class="card" style="margin:12px">' +
      '<div class="line"><span>Total Sales (' +
      sales.length +
      ')</span><b>' +
      money(sum(sales, (e) => e.amount)) +
      '</b></div>' +
      '<div class="line" style="margin-top:8px"><span>Cost of Goods Sold (known cost)</span><b>' +
      money(knownCost) +
      '</b></div>' +
      '<div class="line" style="margin-top:8px"><span>Gross Profit</span><b class="' +
      (grossProfit >= 0 ? 'green' : 'pink') +
      '">' +
      money(grossProfit) +
      '</b></div>' +
      '<div class="line" style="margin-top:8px"><span>Total Expenses (' +
      expenses.length +
      ')</span><b class="pink">' +
      money(expTotal) +
      '</b></div>' +
      '<hr style="border:0;border-top:1px solid #e7edf4;margin:10px 0">' +
      '<div class="line"><b>Net Profit / Loss</b><b class="' +
      (netProfit >= 0 ? 'green' : 'pink') +
      '">' +
      money(netProfit) +
      '</b></div>' +
      (missingCount
        ? '<p style="margin:10px 0 0"><span class="tag-warn">Cost unavailable for ' +
          missingCount +
          ' older sale record(s)</span></p>'
        : '') +
      '</div>' +
      '<div class="surface"><div class="pad" style="font-weight:700;border-bottom:1px solid #eef2f6">Expenses Included</div>' +
      entries(expenses) +
      '</div>';
  } else if (reportKey === 'cashflow') {
    const cashEntries = state.entries.filter((e) => e.cash !== 0);
    const inflow = sum(cashEntries.filter((e) => e.cash > 0), (e) => e.cash);
    const outflow = sum(cashEntries.filter((e) => e.cash < 0), (e) => -e.cash);
    bodyHtml =
      '<div class="card" style="margin:12px">' +
      '<div class="line"><span>Cash &amp; Bank Inflow</span><b class="green">' +
      money(inflow) +
      '</b></div>' +
      '<div class="line" style="margin-top:8px"><span>Cash &amp; Bank Outflow</span><b class="pink">' +
      money(outflow) +
      '</b></div>' +
      '<div class="line" style="margin-top:8px"><span>Net Cashflow</span><b>' +
      money(inflow - outflow) +
      '</b></div>' +
      '<div class="line" style="margin-top:8px"><span>Cash In-Hand / Bank</span><b>' +
      money(state.accounts?.Cash ?? 0) +
      ' / ' +
      money(state.accounts?.Bank ?? 0) +
      '</b></div></div>' +
      '<div class="surface">' +
      entries(cashEntries) +
      '</div>';
  } else if (reportKey === 'balance-sheet') {
    const cashBal = Number(state.accounts?.Cash ?? 0);
    const bankBal = Number(state.accounts?.Bank ?? 0);
    const stockVal = sum(state.products, (p) => p.qty * p.cost);
    const receivable = sum(state.parties, (p) => Math.max(0, balance(p)));
    const payable = sum(state.parties, (p) => Math.max(0, -balance(p)));
    const assets = cashBal + bankBal + stockVal + receivable;
    bodyHtml =
      '<div class="card" style="margin:12px">' +
      '<h3 style="margin:0 0 10px">Assets</h3>' +
      '<div class="line"><span>Cash In-Hand</span><b>' +
      money(cashBal) +
      '</b></div>' +
      '<div class="line" style="margin-top:6px"><span>Bank Balance</span><b>' +
      money(bankBal) +
      '</b></div>' +
      '<div class="line" style="margin-top:6px"><span>Receivable (You’ll Get)</span><b>' +
      money(receivable) +
      '</b></div>' +
      '<div class="line" style="margin-top:6px"><span>Closing Stock Value</span><b>' +
      money(stockVal) +
      '</b></div>' +
      '<div class="line" style="margin-top:10px;padding-top:8px;border-top:1px solid #eef2f6"><b>Total Assets</b><b>' +
      money(assets) +
      '</b></div></div>' +
      '<div class="card" style="margin:12px">' +
      '<h3 style="margin:0 0 10px">Liabilities &amp; Capital</h3>' +
      '<div class="line"><span>Payable (You’ll Give)</span><b class="pink">' +
      money(payable) +
      '</b></div>' +
      '<div class="line" style="margin-top:8px"><b>Net Owner Equity</b><b class="green">' +
      money(assets - payable) +
      '</b></div></div>';
  } else if (reportKey === 'party-statement') {
    const partyOptions = state.parties.map((p) => [p.id, p.name]);
    const activePartyId =
      selectedReportParty && state.parties.some((p) => p.id === selectedReportParty)
        ? selectedReportParty
        : state.parties[0]?.id || '';
    const p = state.parties.find((x) => x.id === activePartyId);
    const pEntries = p ? state.entries.filter((e) => e.party === p.id) : [];
    bodyHtml =
      '<div class="card" style="margin:12px">' +
      (partyOptions.length
        ? '<label>Select Party<select id="repPartySelect">' +
          partyOptions
            .map(
              ([id, nm]) =>
                '<option value="' +
                esc(id) +
                '"' +
                (id === activePartyId ? ' selected' : '') +
                '>' +
                esc(nm) +
                '</option>'
            )
            .join('') +
          '</select></label>' +
          '<div class="line"><span>Opening Balance</span><b>' +
          money(p.open) +
          '</b></div>' +
          '<div class="line" style="margin-top:6px"><span>Current Balance (' +
          balanceText(balance(p)) +
          ')</span><b class="' +
          (balance(p) > 0 ? 'green' : balance(p) < 0 ? 'pink' : '') +
          '">' +
          money(Math.abs(balance(p))) +
          '</b></div>'
        : '<div class="empty">No parties yet.<div style="margin-top:12px">' + btn('Add party', 'New Party', 'primary') + '</div></div>') +
      '</div><div class="surface">' +
      entries(pEntries) +
      '</div>';
  } else if (reportKey === 'party-wise-profit') {
    const rowsHtml = state.parties
      .map((p) => {
        const pSales = sales.filter((e) => e.party === p.id);
        const totalSaleAmt = sum(pSales, (e) => e.amount);
        let knownCost = 0;
        let knownSale = 0;
        let missing = 0;
        for (const s of pSales) {
          const info = saleEntryCostInfo(s);
          if (info.known) {
            knownSale += s.amount;
            knownCost += info.cost;
          } else {
            missing += 1;
          }
        }
        return (
          '<tr><td>' +
          esc(p.name) +
          '<br><small class="muted">' +
          pSales.length +
          ' sale(s)</small></td>' +
          '<td class="num">' +
          money(totalSaleAmt) +
          '</td>' +
          '<td class="num">' +
          (pSales.length === 0
            ? '₹ 0.00'
            : missing === pSales.length
            ? '<span class="tag-warn">Cost unavailable</span>'
            : '<b class="' +
              (knownSale - knownCost >= 0 ? 'green' : 'pink') +
              '">' +
              money(knownSale - knownCost) +
              '</b>' +
              (missing ? '<br><span class="tag-warn">' + missing + ' Cost unavailable</span>' : '')) +
          '</td></tr>'
        );
      })
      .join('');
    bodyHtml =
      '<div class="surface" style="margin-top:12px">' +
      (rowsHtml
        ? '<table class="report-table"><thead><tr><th>Party</th><th class="num">Sales</th><th class="num">Profit</th></tr></thead><tbody>' +
          rowsHtml +
          '</tbody></table>'
        : '<div class="empty">No parties yet.<div style="margin-top:12px">' + btn('Add party', 'New Party', 'primary') + '</div></div>') +
      '</div>';
  } else if (reportKey === 'all-parties-report') {
    const rowsHtml = state.parties
      .map((p) => {
        const bal = balance(p);
        return (
          '<tr><td>' +
          esc(p.name) +
          '<br><small class="muted">' +
          esc(p.phone || shortDate(p.date)) +
          '</small></td>' +
          '<td class="num">' +
          money(p.open) +
          '</td>' +
          '<td class="num"><b class="' +
          (bal > 0 ? 'green' : bal < 0 ? 'pink' : '') +
          '">' +
          money(Math.abs(bal)) +
          '</b><br><small class="muted">' +
          balanceText(bal) +
          '</small></td></tr>'
        );
      })
      .join('');
    bodyHtml =
      '<div class="surface" style="margin-top:12px">' +
      (rowsHtml
        ? '<table class="report-table"><thead><tr><th>Party</th><th class="num">Opening</th><th class="num">Balance</th></tr></thead><tbody>' +
          rowsHtml +
          '</tbody></table>'
        : '<div class="empty">No parties yet.<div style="margin-top:12px">' + btn('Add party', 'New Party', 'primary') + '</div></div>') +
      '</div>';
  } else if (reportKey === 'party-by-items') {
    const map = new Map();
    for (const e of [...sales, ...purchases]) {
      const pName = partyNameById(e.party);
      const itemLabel = e.productId
        ? state.products.find((pr) => pr.id === e.productId)?.name || e.note
        : e.note;
      const keyStr = pName + '||' + itemLabel;
      const cur = map.get(keyStr) || { party: pName, item: itemLabel, saleQty: 0, saleAmt: 0, purQty: 0, purAmt: 0 };
      const q = Number(e.qty || 0);
      if (e.type === 'Sale') {
        cur.saleQty += q;
        cur.saleAmt += e.amount;
      } else {
        cur.purQty += q;
        cur.purAmt += e.amount;
      }
      map.set(keyStr, cur);
    }
    const rowsHtml = [...map.values()]
      .map(
        (r) =>
          '<tr><td><b>' +
          esc(r.party) +
          '</b><br><small class="muted">' +
          esc(r.item) +
          '</small></td><td class="num">' +
          r.saleQty +
          ' (' +
          money(r.saleAmt) +
          ')</td><td class="num">' +
          r.purQty +
          ' (' +
          money(r.purAmt) +
          ')</td></tr>'
      )
      .join('');
    bodyHtml =
      '<div class="surface" style="margin-top:12px">' +
      (rowsHtml
        ? '<table class="report-table"><thead><tr><th>Party / Item</th><th class="num">Sale</th><th class="num">Purchase</th></tr></thead><tbody>' +
          rowsHtml +
          '</tbody></table>'
        : '<div class="empty">No item transactions yet.</div>') +
      '</div>';
  } else if (reportKey === 'sale-purchase-by-party') {
    const rowsHtml = state.parties
      .map((p) => {
        const sAmt = sum(sales.filter((e) => e.party === p.id), (e) => e.amount);
        const pAmt = sum(purchases.filter((e) => e.party === p.id), (e) => e.amount);
        return (
          '<tr><td>' +
          esc(p.name) +
          '</td><td class="num green">' +
          money(sAmt) +
          '</td><td class="num">' +
          money(pAmt) +
          '</td></tr>'
        );
      })
      .join('');
    bodyHtml =
      '<div class="surface" style="margin-top:12px">' +
      (rowsHtml
        ? '<table class="report-table"><thead><tr><th>Party</th><th class="num">Sales</th><th class="num">Purchases</th></tr></thead><tbody>' +
          rowsHtml +
          '</tbody></table>'
        : '<div class="empty">No parties yet.<div style="margin-top:12px">' + btn('Add party', 'New Party', 'primary') + '</div></div>') +
      '</div>';
  }

  return (
    '<div class="pad" style="padding-bottom:0">' +
    '<div class="line"><span class="muted">Live PostgreSQL Report</span>' +
    btn('Export CSV', 'export', 'primary') +
    '</div></div>' +
    bodyHtml
  );
}
