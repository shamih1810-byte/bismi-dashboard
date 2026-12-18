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

let advReportState = {
  status: 'idle',
  error: '',
  data: null,
  preset: 'this_month',
  from: '',
  to: '',
  tab: 'classic', // 'classic' | 'overview' | 'sales' | 'purchases' | 'expenses' | 'inventory' | 'gst'
};

async function fetchAdvancedReports(force = false) {
  if (!force && advReportState.status === 'loading') return;
  advReportState = { ...advReportState, status: 'loading', error: '' };
  render();
  try {
    const qs = new URLSearchParams({
      preset: advReportState.preset || 'this_month',
      from: advReportState.from || '',
      to: advReportState.to || '',
    });
    const data = await api('/api/reports/advanced?' + qs.toString());
    advReportState = { ...advReportState, status: 'ready', error: '', data };
  } catch (err) {
    advReportState = {
      ...advReportState,
      status: 'error',
      error: err.message || 'Could not load business reports.',
    };
  }
  render();
}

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

function buildMiniBarChartSvg(items, { color = '#0d84e8', secondKey = '', secondColor = '#ed1c3d', valueKey = 'value' } = {}) {
  const safe = (items || []).slice(-8);
  if (!safe.length) return '<div class="muted" style="font-size:12.5px;padding:10px 0">No data for this period.</div>';
  const w = 320;
  const h = 132;
  const padX = 14;
  const padBot = 24;
  const plotH = h - 14 - padBot;
  const maxV = Math.max(
    ...safe.map((d) => Math.max(Number(d[valueKey] || 0), secondKey ? Number(d[secondKey] || 0) : 0)),
    1
  );
  const slotW = (w - padX * 2) / safe.length;
  const barW = secondKey ? Math.max(6, Math.min(18, slotW * 0.34)) : Math.max(10, Math.min(28, slotW * 0.55));

  return (
    '<svg class="chart-svg" style="height:138px" viewBox="0 0 ' +
    w +
    ' ' +
    h +
    '">' +
    safe
      .map((d, i) => {
        const cx = padX + i * slotW + slotW / 2;
        const v1 = Math.max(0, Number(d[valueKey] || 0));
        const bh1 = Math.round((v1 / maxV) * plotH);
        const y1 = 14 + plotH - bh1;
        let bars = '';
        if (secondKey) {
          const v2 = Math.max(0, Number(d[secondKey] || 0));
          const bh2 = Math.round((v2 / maxV) * plotH);
          const y2 = 14 + plotH - bh2;
          bars =
            `<rect x="${(cx - barW - 1).toFixed(1)}" y="${y1}" width="${barW}" height="${bh1}" rx="3" fill="${color}"/>` +
            `<rect x="${(cx + 1).toFixed(1)}" y="${y2}" width="${barW}" height="${bh2}" rx="3" fill="${secondColor}"/>`;
        } else {
          bars = `<rect x="${(cx - barW / 2).toFixed(1)}" y="${y1}" width="${barW}" height="${bh1}" rx="3" fill="${color}"/>`;
        }
        return (
          bars +
          `<text x="${cx.toFixed(1)}" y="${h - 6}" text-anchor="middle" font-size="9.5" fill="#6b7a8c">${esc(
            String(d.label || '').slice(0, 7)
          )}</text>`
        );
      })
      .join('') +
    '</svg>'
  );
}

function buildPercentBarsHtml(items, { color = '#0d84e8', subFormatter } = {}) {
  if (!items || !items.length) {
    return '<div class="muted" style="font-size:12.5px">No records in selected period.</div>';
  }
  const maxVal = Math.max(...items.map((x) => Number(x.value || 0)), 1);
  return items
    .slice(0, 6)
    .map((it) => {
      const pct = Math.max(2, Math.round((Number(it.value || 0) / maxVal) * 100));
      return (
        '<div style="margin-bottom:8px">' +
        '<div class="line" style="font-size:12.5px"><span>' +
        esc(it.label) +
        '</span><b>' +
        esc(subFormatter ? subFormatter(it) : money(it.value)) +
        '</b></div>' +
        '<div style="height:7px;background:#eef3f9;border-radius:6px;overflow:hidden;margin-top:3px">' +
        '<div style="height:100%;width:' +
        pct +
        '%;background:' +
        color +
        ';border-radius:6px"></div></div></div>'
      );
    })
    .join('');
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
    '<p>View sales, GST, inventory, profit, and party reports from your database records.</p>' +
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

async function exportStructuredExcel(filename, columns, rows) {
  if (typeof window !== 'undefined' && typeof window.writeXlsxFile === 'function') {
    const schema = columns.map((col, idx) => ({
      column: col.label,
      type: col.type === 'number' ? Number : String,
      value: (row) => (col.type === 'number' ? Number(row[idx] || 0) : String(row[idx] ?? '')),
    }));
    const blob = await window.writeXlsxFile(rows, { schema, fileName: filename });
    if (blob) return;
  }
  exportExcelCsv(
    filename.replace(/\.xlsx$/i, '.csv'),
    [columns.map((c) => c.label), ...rows]
  );
}

async function requestBusinessReportPdfBlob(payload) {
  const res = await fetch('/api/reports/pdf', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error('Could not generate PDF report.');
  return res.blob();
}

async function downloadBusinessReportPdf(payload) {
  const blob = await requestBusinessReportPdfBlob(payload);
  const clean = String(payload.slug || payload.reportName || 'report').replace(/[^A-Za-z0-9_-]/g, '-');
  download(`Bismillah-Mobiles-Report-${clean}.pdf`, blob, 'application/pdf');
}

async function shareBusinessReportPdfWhatsApp(payload) {
  const blob = await requestBusinessReportPdfBlob(payload);
  const clean = String(payload.slug || payload.reportName || 'report').replace(/[^A-Za-z0-9_-]/g, '-');
  const filename = `Bismillah-Mobiles-Report-${clean}.pdf`;
  const pdfBlob = blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' });
  if (
    typeof File === 'function' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.canShare === 'function' &&
    typeof navigator.share === 'function'
  ) {
    const file = new File([pdfBlob], filename, { type: 'application/pdf' });
    let ok = false;
    try {
      ok = Boolean(navigator.canShare({ files: [file] }));
    } catch {}
    if (ok) {
      try {
        await navigator.share({ files: [file], title: `${payload.reportName} - ${state.shop}` });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
  }
  download(filename, pdfBlob, 'application/pdf');
  openForm(
    'Attach Report PDF in WhatsApp',
    '<p style="margin-top:0">PDF report downloaded as <b>' +
      esc(filename) +
      '</b>. Open WhatsApp and attach it from your Downloads folder.</p>',
    null,
    { infoOnly: true }
  );
}

function printBusinessReport(payload) {
  const printArea = document.getElementById('printArea');
  if (!printArea) return;
  const cols = payload.columns || [];
  const rows = payload.rows || [];
  printArea.innerHTML =
    '<div style="border-bottom:2px solid #0d84e8;padding-bottom:8px;margin-bottom:12px">' +
    '<h2 style="margin:0">' +
    esc(state.shop || 'BISMILLAH MOBILES') +
    '</h2>' +
    '<div>Contact: ' +
    esc(state.phone || '+91 9486475357') +
    ' · Web: ' +
    esc(state.websiteUrl || 'https://bismillahmobiles.in/') +
    '</div>' +
    '<div style="margin-top:6px"><b>' +
    esc(payload.reportName) +
    '</b> · ' +
    esc(payload.rangeLabel || '') +
    '</div>' +
    '<small>Generated: ' +
    esc(payload.generatedAtIst || new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })) +
    '</small></div>' +
    (payload.summaryRows?.length
      ? '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:12px">' +
        payload.summaryRows
          .map(
            (r) =>
              '<div style="border:1px solid #cbd5e1;padding:6px"><div><small>' +
              esc(r.label) +
              '</small></div><b>' +
              esc(r.value) +
              '</b></div>'
          )
          .join('') +
        '</div>'
      : '') +
    (cols.length
      ? '<table><thead><tr>' +
        cols.map((c) => '<th class="' + (c.align === 'right' ? 'num' : '') + '">' + esc(c.label) + '</th>').join('') +
        '</tr></thead><tbody>' +
        rows
          .map(
            (r) =>
              '<tr>' +
              cols
                .map((c, idx) => '<td class="' + (c.align === 'right' ? 'num' : '') + '">' + esc(r[idx]) + '</td>')
                .join('') +
              '</tr>'
          )
          .join('') +
        '</tbody></table>'
      : '');
  if (typeof window.print === 'function') window.print();
}

function buildActiveTabExportPayload() {
  const d = advReportState.data;
  if (!d) return null;
  const tab = advReportState.tab;
  const s = d.summary;
  const base = {
    rangeLabel: d.range?.label || 'Selected Period',
    generatedAtIst: d.generatedAtIst,
  };
  if (tab === 'sales') {
    return {
      ...base,
      reportName: 'Sales & Product Profit Report',
      slug: 'sales',
      summaryRows: [
        { label: 'Total Sales', value: money(s.totalSales) },
        { label: 'Net Sales (Excl. GST)', value: money(s.netSalesExclGst) },
        { label: 'Cash Received on Sales', value: money(d.salesReports.cashSales) },
        { label: 'Credit Sales Due', value: money(d.salesReports.creditSales) },
      ],
      columns: [
        { label: 'Product', w: 2.2 },
        { label: 'Qty', w: 0.7, align: 'right', type: 'number' },
        { label: 'Sales (INR)', w: 1.3, align: 'right', type: 'number' },
        { label: 'Profit (INR)', w: 1.3, align: 'right', type: 'number' },
      ],
      rows: (d.salesReports.productWiseProfit || []).map((p) => [
        p.name,
        p.qty,
        p.salesAmount,
        p.costMissingCount && !p.costKnownCount ? 'Cost unavailable' : p.profit,
      ]),
    };
  }
  if (tab === 'purchases') {
    return {
      ...base,
      reportName: 'Purchase & Supplier Report',
      slug: 'purchases',
      summaryRows: [
        { label: 'Total Purchases', value: money(s.totalPurchases) },
        { label: 'Purchase Returns', value: money(s.purchaseReturns) },
        { label: 'Total Payables', value: money(s.totalPayables) },
      ],
      columns: [
        { label: 'Supplier', w: 2.2 },
        { label: 'Bills', w: 0.7, align: 'right', type: 'number' },
        { label: 'Purchases', w: 1.3, align: 'right', type: 'number' },
        { label: 'Due', w: 1.3, align: 'right', type: 'number' },
      ],
      rows: (d.purchaseReports.supplierWisePurchases || []).map((sp) => [
        sp.name,
        sp.bills,
        sp.amount,
        sp.due,
      ]),
    };
  }
  if (tab === 'expenses') {
    return {
      ...base,
      reportName: 'Expenses Report',
      slug: 'expenses',
      summaryRows: [
        { label: 'Total Expenses', value: money(d.expenseReports.totalExpenses) },
        { label: 'Entries', value: String((d.expenseReports.items || []).length) },
      ],
      columns: [
        { label: 'Date', w: 1.1 },
        { label: 'Category', w: 1.4 },
        { label: 'Description', w: 2.0 },
        { label: 'Amount', w: 1.2, align: 'right', type: 'number' },
      ],
      rows: (d.expenseReports.items || []).map((ex) => [
        ex.date,
        ex.expenseCategory || 'Miscellaneous',
        ex.note,
        ex.amount,
      ]),
    };
  }
  if (tab === 'inventory') {
    return {
      ...base,
      reportName: 'Inventory Valuation & Stock Report',
      slug: 'inventory',
      summaryRows: [
        { label: 'Total Stock Value', value: money(d.inventoryReports.stockValuation) },
        { label: 'Low Stock Items', value: String(d.inventoryReports.lowStockProducts.length) },
        { label: 'Out of Stock', value: String(d.inventoryReports.outOfStockProducts.length) },
      ],
      columns: [
        { label: 'Product', w: 2.2 },
        { label: 'Stock Qty', w: 0.9, align: 'right', type: 'number' },
        { label: 'Cost', w: 1.1, align: 'right', type: 'number' },
        { label: 'Stock Value', w: 1.3, align: 'right', type: 'number' },
      ],
      rows: (d.inventoryReports.currentStock || []).map((p) => [
        p.name,
        p.qty,
        p.cost,
        p.stockValue,
      ]),
    };
  }
  if (tab === 'gst') {
    return {
      ...base,
      reportName: 'GST Tax Summary Report',
      slug: 'gst',
      summaryRows: [
        { label: 'Sales Taxable', value: money(d.gstReports.salesGstSummary.taxable) },
        { label: 'CGST', value: money(d.gstReports.salesGstSummary.cgst) },
        { label: 'SGST', value: money(d.gstReports.salesGstSummary.sgst) },
        { label: 'IGST', value: money(d.gstReports.salesGstSummary.igst) },
      ],
      columns: [
        { label: 'HSN / SAC', w: 1.3 },
        { label: 'Taxable', w: 1.3, align: 'right', type: 'number' },
        { label: 'CGST', w: 1.0, align: 'right', type: 'number' },
        { label: 'SGST', w: 1.0, align: 'right', type: 'number' },
        { label: 'IGST', w: 1.0, align: 'right', type: 'number' },
        { label: 'Total Tax', w: 1.2, align: 'right', type: 'number' },
      ],
      rows: (d.gstReports.hsnSummary || []).map((h) => [
        h.hsn,
        h.taxable,
        h.cgst,
        h.sgst,
        h.igst,
        h.totalTax,
      ]),
    };
  }
  return {
    ...base,
    reportName: 'Executive Business Summary',
    slug: 'summary',
    summaryRows: [
      { label: 'Total Sales', value: money(s.totalSales) },
      { label: 'Total Purchases', value: money(s.totalPurchases) },
      { label: 'COGS', value: money(s.costOfGoodsSold) },
      { label: 'Gross Profit', value: money(s.grossProfit) },
      { label: 'Expenses', value: money(s.totalExpenses) },
      { label: 'Net Profit', value: money(s.netProfit) },
    ],
    columns: [
      { label: 'Metric', w: 2.5 },
      { label: 'Amount / Value', w: 1.5, align: 'right' },
    ],
    rows: [
      ['Total Sales', money(s.totalSales)],
      ['Sales Returns', money(s.salesReturns)],
      ['Net Sales (Excl. GST)', money(s.netSalesExclGst)],
      ['Cost of Goods Sold', money(s.costOfGoodsSold)],
      ['Gross Profit', money(s.grossProfit)],
      ['Operating Expenses', money(s.totalExpenses)],
      ['Net Profit', money(s.netProfit)],
      ['Total Purchases', money(s.totalPurchases)],
      ['Purchase Returns', money(s.purchaseReturns)],
      ['Payments Received', money(s.totalPaymentsReceived)],
      ['Payments Made', money(s.totalPaymentsMade)],
      ['Receivables', money(s.totalReceivables)],
      ['Payables', money(s.totalPayables)],
      ['Closing Stock Value', money(s.stockValue)],
    ],
  };
}

function renderAdvancedReportBody() {
  if (advReportState.status === 'idle') {
    fetchAdvancedReports();
    return '<div class="empty card">Loading business analytics…</div>';
  }
  if (advReportState.status === 'loading' && !advReportState.data) {
    return '<div class="empty card">Calculating reports…</div>';
  }
  if (advReportState.status === 'error' && !advReportState.data) {
    return (
      '<div class="card"><h3>Could not load report</h3><p class="err">' +
      esc(advReportState.error) +
      '</p><button type="button" class="primary" id="advRepRetryBtn">Retry</button></div>'
    );
  }
  const d = advReportState.data;
  if (!d) return '';
  const s = d.summary;
  const tab = advReportState.tab;

  const exportBar =
    '<div class="btn-row" style="margin:0">' +
    '<button type="button" class="primary" id="advPdfBtn">Download PDF</button>' +
    '<button type="button" id="advXlsBtn">Export Excel</button>' +
    '<button type="button" id="advPrintBtn">Print</button>' +
    '<button type="button" style="background:#169c51;color:#fff;border-color:transparent" id="advWaPdfBtn">Share WhatsApp</button>' +
    '</div>';

  if (tab === 'overview') {
    return (
      exportBar +
      '<div class="kpi-grid">' +
      '<div class="kpi-box"><small>Total Sales</small><b>' + money(s.totalSales) + '</b></div>' +
      '<div class="kpi-box"><small>Total Purchases</small><b>' + money(s.totalPurchases) + '</b></div>' +
      '<div class="kpi-box"><small>Sales Returns</small><b>' + money(s.salesReturns) + '</b></div>' +
      '<div class="kpi-box"><small>Purchase Returns</small><b>' + money(s.purchaseReturns) + '</b></div>' +
      '<div class="kpi-box"><small>COGS</small><b>' + money(s.costOfGoodsSold) + '</b></div>' +
      '<div class="kpi-box"><small>Gross Profit</small><b class="' + (s.grossProfit >= 0 ? 'green' : 'danger') + '">' + money(s.grossProfit) + '</b></div>' +
      '<div class="kpi-box"><small>Expenses</small><b class="danger">' + money(s.totalExpenses) + '</b></div>' +
      '<div class="kpi-box"><small>Net Profit</small><b class="' + (s.netProfit >= 0 ? 'green' : 'danger') + '">' + money(s.netProfit) + '</b></div>' +
      '<div class="kpi-box"><small>Payments Received</small><b class="green">' + money(s.totalPaymentsReceived) + '</b></div>' +
      '<div class="kpi-box"><small>Payments Made</small><b>' + money(s.totalPaymentsMade) + '</b></div>' +
      '<div class="kpi-box"><small>Receivables</small><b class="green">' + money(s.totalReceivables) + '</b></div>' +
      '<div class="kpi-box"><small>Payables</small><b class="danger">' + money(s.totalPayables) + '</b></div>' +
      '<div class="kpi-box"><small>Stock Value</small><b>' + money(s.stockValue) + '</b></div>' +
      '<div class="kpi-box"><small>Transactions</small><b>' + s.transactionCount + '</b></div>' +
      '</div>' +
      (s.missingCostCount
        ? '<div class="notice"><b>Note:</b> Gross &amp; Net Profit exclude ' +
          s.missingCostCount +
          ' older sale bill(s) with <span class="tag-warn">Cost unavailable</span>. Cashflow (' +
          money(s.cashflow.netCashflow) +
          ' net) is tracked separately from Profit.</div>'
        : '<div class="notice"><b>Cash Flow vs Profit:</b> Cashflow In ' +
          money(s.cashflow.inflow) +
          ' / Out ' +
          money(s.cashflow.outflow) +
          ' (Net ' +
          money(s.cashflow.netCashflow) +
          ') · Gross Profit = Net Sales Excl. GST − COGS.</div>') +
      '<div class="chart-card"><h3>Daily Sales Trend</h3>' +
      buildMiniBarChartSvg(d.charts.dailySales, { color: '#0d84e8' }) +
      '</div>' +
      '<div class="chart-card"><h3>Monthly Sales vs Purchases</h3>' +
      buildMiniBarChartSvg(d.charts.monthlySales, { valueKey: 'sales', secondKey: 'purchases', color: '#0c9b6e', secondColor: '#0d84e8' }) +
      '</div>' +
      '<div class="chart-card"><h3>Revenue vs Profit</h3>' +
      buildMiniBarChartSvg(d.charts.revenueAndProfit, { valueKey: 'revenue', secondKey: 'profit', color: '#0d84e8', secondColor: '#0c9b6e' }) +
      '</div>' +
      '<div class="chart-card"><h3>Expense Categories</h3>' +
      buildPercentBarsHtml(d.charts.expenseCategories, { color: '#ed1c3d' }) +
      '</div>' +
      '<div class="chart-card"><h3>Top-Selling Products</h3>' +
      buildPercentBarsHtml(d.charts.topProducts, { color: '#0c9b6e', subFormatter: (it) => `${it.qty} sold · ${money(it.value)}` }) +
      '</div>' +
      '<div class="chart-card"><h3>Payment Methods</h3>' +
      buildPercentBarsHtml(d.charts.paymentMethods, { color: '#0d84e8' }) +
      '</div>'
    );
  }

  if (tab === 'sales') {
    const sr = d.salesReports;
    return (
      exportBar +
      '<div class="card">' +
      '<div class="line"><span>Cash Received Sales</span><b class="green">' + money(sr.cashSales) + '</b></div>' +
      '<div class="line" style="margin-top:6px"><span>Credit Due Sales</span><b class="danger">' + money(sr.creditSales) + '</b></div>' +
      '</div>' +
      '<div class="card"><h3>Product-Wise Sales &amp; Profit</h3>' +
      (sr.productWiseProfit.length
        ? '<table class="report-table"><thead><tr><th>Product</th><th class="num">Qty</th><th class="num">Sales</th><th class="num">Profit</th></tr></thead><tbody>' +
          sr.productWiseProfit
            .map(
              (p) =>
                '<tr><td>' + esc(p.name) + '</td><td class="num">' + p.qty + '</td><td class="num">' + money(p.salesAmount) + '</td><td class="num">' +
                (p.costKnownCount ? money(p.profit) : '<span class="tag-warn">Cost unavailable</span>') +
                '</td></tr>'
            )
            .join('') +
          '</tbody></table>'
        : '<div class="muted">No sales in this period.</div>') +
      '</div>' +
      '<div class="card"><h3>Category-Wise Sales</h3>' +
      (sr.categoryWiseSales.length
        ? '<table class="report-table"><thead><tr><th>Category</th><th class="num">Qty</th><th class="num">Sales</th></tr></thead><tbody>' +
          sr.categoryWiseSales.map((c) => '<tr><td>' + esc(c.category) + '</td><td class="num">' + c.qty + '</td><td class="num">' + money(c.amount) + '</td></tr>').join('') +
          '</tbody></table>'
        : '<div class="muted">No category sales.</div>') +
      '</div>' +
      '<div class="card"><h3>Customer-Wise Sales</h3>' +
      (sr.customerWiseSales.length
        ? '<table class="report-table"><thead><tr><th>Customer</th><th class="num">Bills</th><th class="num">Total</th></tr></thead><tbody>' +
          sr.customerWiseSales.map((c) => '<tr><td>' + esc(c.name) + '</td><td class="num">' + c.bills + '</td><td class="num">' + money(c.amount) + '</td></tr>').join('') +
          '</tbody></table>'
        : '<div class="muted">No customer sales.</div>') +
      '</div>'
    );
  }

  if (tab === 'purchases') {
    const pr = d.purchaseReports;
    return (
      exportBar +
      '<div class="card"><h3>Supplier-Wise Purchases</h3>' +
      (pr.supplierWisePurchases.length
        ? '<table class="report-table"><thead><tr><th>Supplier</th><th class="num">Bills</th><th class="num">Total</th><th class="num">Due</th></tr></thead><tbody>' +
          pr.supplierWisePurchases.map((sp) => '<tr><td>' + esc(sp.name) + '</td><td class="num">' + sp.bills + '</td><td class="num">' + money(sp.amount) + '</td><td class="num">' + money(sp.due) + '</td></tr>').join('') +
          '</tbody></table>'
        : '<div class="muted">No purchases in this period.</div>') +
      '</div>' +
      '<div class="card"><h3>Product-Wise Purchases</h3>' +
      (pr.productWisePurchases.length
        ? '<table class="report-table"><thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Amount</th></tr></thead><tbody>' +
          pr.productWisePurchases.map((pp) => '<tr><td>' + esc(pp.name) + '</td><td class="num">' + pp.qty + '</td><td class="num">' + money(pp.amount) + '</td></tr>').join('') +
          '</tbody></table>'
        : '<div class="muted">No product purchases.</div>') +
      '</div>' +
      '<div class="card"><h3>Outstanding Supplier Payables</h3>' +
      (pr.outstandingSupplierBalances.length
        ? '<table class="report-table"><thead><tr><th>Supplier</th><th class="num">Payable</th></tr></thead><tbody>' +
          pr.outstandingSupplierBalances.map((sb) => '<tr><td>' + esc(sb.name) + '</td><td class="num danger">' + money(sb.payable) + '</td></tr>').join('') +
          '</tbody></table>'
        : '<div class="muted">No outstanding supplier balances.</div>') +
      '</div>'
    );
  }

  if (tab === 'expenses') {
    const er = d.expenseReports;
    return (
      exportBar +
      '<div class="card"><div class="line"><span>Total Expenses</span><b class="danger">' +
      money(er.totalExpenses) +
      '</b></div><div style="margin-top:10px">' +
      buildPercentBarsHtml(er.categories.map((c) => ({ label: c.category, value: c.amount })), { color: '#ed1c3d' }) +
      '</div></div>' +
      '<div class="card"><h3>Expense Entries</h3>' +
      (er.items.length
        ? '<table class="report-table"><thead><tr><th>Date</th><th>Category / Note</th><th class="num">Amount</th></tr></thead><tbody>' +
          er.items.map((ex) => '<tr><td>' + esc(shortDate(ex.date)) + '</td><td><b>' + esc(ex.expenseCategory || 'Expense') + '</b><br><small class="muted">' + esc(ex.note) + '</small></td><td class="num danger">' + money(ex.amount) + '</td></tr>').join('') +
          '</tbody></table>'
        : '<div class="muted">No expenses in this period.</div>') +
      '</div>'
    );
  }

  if (tab === 'inventory') {
    const ir = d.inventoryReports;
    return (
      exportBar +
      '<div class="kpi-grid">' +
      '<div class="kpi-box"><small>Total Stock Value</small><b>' + money(ir.stockValuation) + '</b></div>' +
      '<div class="kpi-box"><small>Low Stock</small><b style="color:#b45309">' + ir.lowStockProducts.length + '</b></div>' +
      '<div class="kpi-box"><small>Out of Stock</small><b>' + ir.outOfStockProducts.length + '</b></div>' +
      '<div class="kpi-box"><small>Negative Stock</small><b class="danger">' + ir.negativeStockWarnings.length + '</b></div>' +
      '</div>' +
      (ir.negativeStockWarnings.length
        ? '<div class="err"><b>Negative Stock Warning:</b> ' + ir.negativeStockWarnings.map((p) => `${esc(p.name)} (${p.qty})`).join(', ') + '</div>'
        : '') +
      '<div class="card"><h3>Fast &amp; Slow Moving Items</h3>' +
      '<div class="muted" style="font-size:12.5px">Fast Moving: ' +
      (ir.fastMovingProducts.map((p) => `${esc(p.name)} (${p.soldInPeriod})`).join(', ') || 'None yet') +
      '</div><div class="muted" style="font-size:12.5px;margin-top:6px">Slow Moving (unsold stock): ' +
      (ir.slowMovingProducts.map((p) => `${esc(p.name)} (${p.qty})`).join(', ') || 'None') +
      '</div></div>' +
      '<div class="card"><h3>Current Stock &amp; Valuation</h3>' +
      (ir.currentStock.length
        ? '<table class="report-table"><thead><tr><th>Item</th><th class="num">Stock</th><th class="num">Value</th></tr></thead><tbody>' +
          ir.currentStock.map((p) => '<tr><td>' + esc(p.name) + '</td><td class="num ' + stockColorClass(p.qty) + '">' + p.qty + '</td><td class="num">' + money(p.stockValue) + '</td></tr>').join('') +
          '</tbody></table>'
        : '<div class="muted">No products yet.</div>') +
      '</div>' +
      '<div class="card"><h3>Serialized IMEI / Serial Inventory (' + ir.serializedInventory.length + ')</h3>' +
      (ir.serializedInventory.length
        ? '<table class="report-table"><thead><tr><th>Item / IMEI</th><th>Party</th><th>Status</th></tr></thead><tbody>' +
          ir.serializedInventory.slice(0, 30).map((u) => '<tr><td><b>' + esc(u.productName) + '</b><br><small class="muted">' + esc(u.imei1 || u.serialNumber) + '</small></td><td><small>' + esc(u.customerName || u.supplierName || '—') + '</small></td><td>' + esc(u.status) + '</td></tr>').join('') +
          '</tbody></table>'
        : '<div class="muted">No serialized units recorded.</div>') +
      '</div>'
    );
  }

  if (tab === 'gst') {
    const gr = d.gstReports;
    return (
      exportBar +
      '<div class="card"><h3>Sales GST Summary</h3>' +
      '<div class="line"><span>Taxable Sales</span><b>' + money(gr.salesGstSummary.taxable) + '</b></div>' +
      '<div class="line" style="margin-top:6px"><span>CGST / SGST / IGST</span><b>' + money(gr.salesGstSummary.cgst) + ' / ' + money(gr.salesGstSummary.sgst) + ' / ' + money(gr.salesGstSummary.igst) + '</b></div>' +
      '<div class="line" style="margin-top:6px"><b>Total Sales GST</b><b>' + money(gr.salesGstSummary.totalTax) + '</b></div>' +
      '</div>' +
      '<div class="card"><h3>Purchase GST Summary</h3>' +
      '<div class="line"><span>Taxable Purchases</span><b>' + money(gr.purchaseGstSummary.taxable) + '</b></div>' +
      '<div class="line" style="margin-top:6px"><b>Total Purchase GST</b><b>' + money(gr.purchaseGstSummary.totalTax) + '</b></div>' +
      '</div>' +
      '<div class="card"><h3>HSN-Wise GST Summary</h3>' +
      (gr.hsnSummary.length
        ? '<table class="report-table"><thead><tr><th>HSN</th><th class="num">Taxable</th><th class="num">Total Tax</th></tr></thead><tbody>' +
          gr.hsnSummary.map((h) => '<tr><td>' + esc(h.hsn) + '</td><td class="num">' + money(h.taxable) + '</td><td class="num">' + money(h.totalTax) + '</td></tr>').join('') +
          '</tbody></table>'
        : '<div class="muted">No GST records in this period.</div>') +
      '</div>' +
      '<div class="card"><h3>GST Rate-Wise Summary</h3>' +
      (gr.rateSummary.length
        ? '<table class="report-table"><thead><tr><th>Rate %</th><th class="num">Taxable</th><th class="num">Tax</th></tr></thead><tbody>' +
          gr.rateSummary.map((r) => '<tr><td>' + r.rate + '%</td><td class="num">' + money(r.taxable) + '</td><td class="num">' + money(r.totalTax) + '</td></tr>').join('') +
          '</tbody></table>'
        : '<div class="muted">No rate summary data.</div>') +
      '</div>'
    );
  }
  return '';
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

  const dateFilterBar =
    '<div class="card" style="padding:10px 12px">' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
    [
      ['today', 'Today'],
      ['yesterday', 'Yesterday'],
      ['this_week', 'This Week'],
      ['this_month', 'This Month'],
      ['last_month', 'Last Month'],
      ['this_fy', 'This Financial Year'],
      ['custom', 'Custom'],
    ]
      .map(
        ([p, lbl]) =>
          '<button type="button" class="chip ' +
          (advReportState.preset === p ? 'active' : '') +
          '" data-rep-preset="' +
          p +
          '">' +
          lbl +
          '</button>'
      )
      .join('') +
    '</div>' +
    (advReportState.preset === 'custom'
      ? '<div class="grid-2" style="margin-top:8px">' +
        '<label style="margin:0">From<input type="date" id="repCustomFrom" value="' + esc(advReportState.from) + '"></label>' +
        '<label style="margin:0">To<input type="date" id="repCustomTo" value="' + esc(advReportState.to) + '"></label>' +
        '</div><button type="button" class="primary" id="repApplyCustomBtn" style="margin-top:8px;width:100%">Apply Date Range</button>'
      : '') +
    '</div>';

  const tabsBar =
    '<div class="rep-tabs">' +
    [
      ['classic', 'All Reports'],
      ['overview', 'Dashboard & Charts'],
      ['sales', 'Sales Reports'],
      ['purchases', 'Purchase Reports'],
      ['expenses', 'Expenses'],
      ['inventory', 'Inventory Reports'],
      ['gst', 'GST Reports'],
    ]
      .map(
        ([k, lbl]) =>
          '<button type="button" class="' +
          (advReportState.tab === k ? 'active' : '') +
          '" data-rep-tab="' +
          k +
          '">' +
          lbl +
          '</button>'
      )
      .join('') +
    '</div>';

  return (
    tabsBar +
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
    (!state.reportsTutorialDismissed && advReportState.tab === 'classic'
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
    (advReportState.tab === 'classic'
      ? groupsHtml || '<div class="empty card">No matching reports.</div>'
      : dateFilterBar + renderAdvancedReportBody()) +
    '</div>'
  );
}

function bindReportsViewEvents() {
  const qsa = (sel) => (typeof document.querySelectorAll === 'function' ? document.querySelectorAll(sel) : []);
  qsa('[data-rep-tab]').forEach((b) => {
    b.onclick = () => {
      advReportState.tab = b.dataset.repTab;
      if (advReportState.tab !== 'classic' && !advReportState.data) {
        fetchAdvancedReports(true);
      } else {
        render();
      }
    };
  });
  qsa('[data-rep-preset]').forEach((b) => {
    b.onclick = () => {
      advReportState.preset = b.dataset.repPreset;
      if (advReportState.preset !== 'custom') {
        fetchAdvancedReports(true);
      } else {
        render();
      }
    };
  });
  const applyCustom = document.getElementById('repApplyCustomBtn');
  if (applyCustom) {
    applyCustom.onclick = () => {
      advReportState.from = document.getElementById('repCustomFrom')?.value || '';
      advReportState.to = document.getElementById('repCustomTo')?.value || '';
      fetchAdvancedReports(true);
    };
  }
  const retry = document.getElementById('advRepRetryBtn');
  if (retry) retry.onclick = () => fetchAdvancedReports(true);

  const pdfBtn = document.getElementById('advPdfBtn');
  if (pdfBtn) {
    pdfBtn.onclick = () => {
      const pl = buildActiveTabExportPayload();
      if (pl) downloadBusinessReportPdf(pl).catch((err) => alert(err.message));
    };
  }
  const xlsBtn = document.getElementById('advXlsBtn');
  if (xlsBtn) {
    xlsBtn.onclick = () => {
      const pl = buildActiveTabExportPayload();
      if (pl) exportStructuredExcel(`Bismillah-Mobiles-${pl.slug}.xlsx`, pl.columns, pl.rows);
    };
  }
  const prnBtn = document.getElementById('advPrintBtn');
  if (prnBtn) {
    prnBtn.onclick = () => {
      const pl = buildActiveTabExportPayload();
      if (pl) printBusinessReport(pl);
    };
  }
  const waBtn = document.getElementById('advWaPdfBtn');
  if (waBtn) {
    waBtn.onclick = () => {
      const pl = buildActiveTabExportPayload();
      if (pl) shareBusinessReportPdfWhatsApp(pl).catch((err) => alert(err.message));
    };
  }
}

function openReportsTutorialModal() {
  openForm(
    'Reports Walkthrough',
    '<div class="notice"><b>1. Transaction Reports</b><br>Sale Report, Purchase Report, Day Book, All Transactions, and Cashflow track every bill, payment, and shop expense directly from your PostgreSQL ledger.</div>' +
      '<div class="notice"><b>2. Profit &amp; Balance Sheet</b><br>Bill Wise Profit, Profit &amp; Loss, and Party Wise Profit &amp; Loss calculate profit using the item purchase cost captured when the sale is recorded. Older sales without a recorded purchase cost are clearly marked <b>Cost unavailable</b>.</div>' +
      '<div class="notice"><b>3. Party Reports</b><br>Use Party Statement, All Parties Report, Party Report by Items, and Sale/Purchase by Party to inspect balances, item volumes, and export CSV/Excel/PDF statements.</div>',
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
    const netExcl = Number(e.taxableTotal || 0) > 0 ? Number(e.taxableTotal) : Math.round((e.amount - Number(e.taxTotal || 0)) * 100) / 100;
    return { known: true, cost: totalCost, profit: Math.round((netExcl - totalCost) * 100) / 100 };
  }
  if (e.unitCost !== null && e.unitCost !== undefined && Number.isFinite(Number(e.unitCost))) {
    const qty = Number(e.qty || 1);
    const totalCost = Math.round(Number(e.unitCost) * qty * 100) / 100;
    const netExcl = Number(e.taxableTotal || 0) > 0 ? Number(e.taxableTotal) : Math.round((e.amount - Number(e.taxTotal || 0)) * 100) / 100;
    return { known: true, cost: totalCost, profit: Math.round((netExcl - totalCost) * 100) / 100 };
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
          knownSales += Number(e.taxableTotal || e.amount - Number(e.taxTotal || 0));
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
        knownSales += Number(e.taxableTotal || e.amount - Number(e.taxTotal || 0));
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
            knownSale += Number(s.taxableTotal || s.amount - Number(s.taxTotal || 0));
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
    '<div class="line"><span class="muted">Live PostgreSQL Report · ' +
    esc(meta.label) +
    '</span>' +
    btn('Export CSV', 'export', 'primary') +
    '</div></div>' +
    bodyHtml
  );
}
