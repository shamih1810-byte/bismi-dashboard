import { todayIstIso, mapSerializedUnit } from './warranty-service.js';

function round2(n) {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
}

function addDaysIso(iso, deltaDays) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

function weekStartIso(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 Sun..6 Sat
  const diffToMon = (dow + 6) % 7;
  return addDaysIso(iso, -diffToMon);
}

export function resolveDateRange(preset = 'this_month', customFrom = '', customTo = '') {
  const today = todayIstIso();
  const [y, m] = today.split('-').map(Number);

  if (preset === 'today') {
    return { preset: 'today', label: 'Today', from: today, to: today };
  }
  if (preset === 'yesterday') {
    const yest = addDaysIso(today, -1);
    return { preset: 'yesterday', label: 'Yesterday', from: yest, to: yest };
  }
  if (preset === 'this_week') {
    return { preset: 'this_week', label: 'This Week', from: weekStartIso(today), to: today };
  }
  if (preset === 'this_month') {
    const from = `${y}-${String(m).padStart(2, '0')}-01`;
    return { preset: 'this_month', label: 'This Month', from, to: today };
  }
  if (preset === 'last_month') {
    const pmDate = new Date(Date.UTC(y, m - 2, 1));
    const py = pmDate.getUTCFullYear();
    const pm = pmDate.getUTCMonth() + 1;
    const lastDay = new Date(Date.UTC(py, pm, 0)).getUTCDate();
    return {
      preset: 'last_month',
      label: 'Last Month',
      from: `${py}-${String(pm).padStart(2, '0')}-01`,
      to: `${py}-${String(pm).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
    };
  }
  if (preset === 'this_fy') {
    // Indian Financial Year: Apr 1 .. Mar 31
    const fyStartYear = m >= 4 ? y : y - 1;
    return {
      preset: 'this_fy',
      label: `FY ${fyStartYear}-${String((fyStartYear + 1) % 100).padStart(2, '0')}`,
      from: `${fyStartYear}-04-01`,
      to: `${fyStartYear + 1}-03-31`,
    };
  }
  if (preset === 'custom' && /^\d{4}-\d{2}-\d{2}$/.test(customFrom) && /^\d{4}-\d{2}-\d{2}$/.test(customTo)) {
    const from = customFrom <= customTo ? customFrom : customTo;
    const to = customFrom <= customTo ? customTo : customFrom;
    return { preset: 'custom', label: `${from} to ${to}`, from, to };
  }
  return { preset: 'all', label: 'All Time', from: '', to: '' };
}

function inRange(dateStr, range) {
  if (!range.from && !range.to) return true;
  const d = String(dateStr || '').slice(0, 10);
  if (!d) return false;
  if (range.from && d < range.from) return false;
  if (range.to && d > range.to) return false;
  return true;
}

function timestampToIstIso(ts) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(Number(ts)));
  } catch {
    return '';
  }
}

function entryNetExclGst(e) {
  const taxable = Number(e.taxableTotal || 0);
  if (taxable > 0) return round2(taxable);
  return round2(Math.max(0, Number(e.amount || 0) - Number(e.taxTotal || 0)));
}

function saleCostBreakdown(e) {
  if (Array.isArray(e.items) && e.items.length > 0) {
    let totalCost = 0;
    for (const it of e.items) {
      if (it.unitCost === null || it.unitCost === undefined || !Number.isFinite(Number(it.unitCost))) {
        return { known: false, cost: null };
      }
      totalCost += Number(it.unitCost) * Number(it.qty || 1);
    }
    return { known: true, cost: round2(totalCost) };
  }
  if (e.unitCost !== null && e.unitCost !== undefined && Number.isFinite(Number(e.unitCost))) {
    return { known: true, cost: round2(Number(e.unitCost) * Number(e.qty || 1)) };
  }
  return { known: false, cost: null };
}

function normalizeLineItemsForReport(e, prodById) {
  if (Array.isArray(e.items) && e.items.length > 0) return e.items;
  const p = e.productId ? prodById.get(e.productId) : null;
  return [
    {
      productId: e.productId || '',
      name: p?.name || e.note || 'Item',
      hsn: p?.hsn || '',
      qty: Number(e.qty || 1),
      rate: Number(e.unitRate || e.amount || 0),
      unitCost: e.unitCost ?? null,
      taxableAmount: entryNetExclGst(e),
      taxRate: 0,
      taxAmount: Number(e.taxTotal || 0),
      cgstAmount: Number(e.cgstTotal || 0),
      sgstAmount: Number(e.sgstTotal || 0),
      igstAmount: Number(e.igstTotal || 0),
      total: Number(e.amount || 0),
    },
  ];
}

export async function generateAdvancedReports(db, storeState, query = {}) {
  const range = resolveDateRange(query.preset || 'this_month', query.from || '', query.to || '');
  const { products, parties, entries, log, accounts } = storeState;

  const serRes = await db.query('SELECT * FROM serialized_units ORDER BY created_at DESC');
  const serializedUnits = serRes.rows.map(mapSerializedUnit);

  const prodById = new Map(products.map((p) => [p.id, p]));
  const partyById = new Map(parties.map((p) => [p.id, p]));

  const filteredEntries = entries.filter((e) => inRange(e.date, range));
  const sales = filteredEntries.filter((e) => e.type === 'Sale');
  const creditNotes = filteredEntries.filter((e) => e.type === 'Credit Note');
  const purchases = filteredEntries.filter((e) => e.type === 'Purchase');
  const debitNotes = filteredEntries.filter((e) => e.type === 'Debit Note');
  const expenses = filteredEntries.filter((e) => e.type === 'Expense');
  const takePayments = filteredEntries.filter((e) => e.type === 'Take Payment');
  const payParties = filteredEntries.filter((e) => e.type === 'Pay Party');

  const totalSales = round2(sales.reduce((s, e) => s + Number(e.amount || 0), 0));
  const salesReturns = round2(creditNotes.reduce((s, e) => s + Number(e.amount || 0), 0));
  const totalPurchases = round2(purchases.reduce((s, e) => s + Number(e.amount || 0), 0));
  const purchaseReturns = round2(debitNotes.reduce((s, e) => s + Number(e.amount || 0), 0));
  const totalExpenses = round2(expenses.reduce((s, e) => s + Number(e.amount || 0), 0));

  // Gross Profit = Net Sales (excl GST) - COGS (only over bills with known historical cost; never invent cost)
  let totalSalesExclGst = 0;
  let knownSalesExclGst = 0;
  let totalCogs = 0;
  let missingCostCount = 0;

  for (const s of sales) {
    const netExcl = entryNetExclGst(s);
    totalSalesExclGst = round2(totalSalesExclGst + netExcl);
    const cInfo = saleCostBreakdown(s);
    if (cInfo.known) {
      knownSalesExclGst = round2(knownSalesExclGst + netExcl);
      totalCogs = round2(totalCogs + cInfo.cost);
    } else {
      missingCostCount += 1;
    }
  }
  const salesReturnsExclGst = round2(creditNotes.reduce((s, c) => s + entryNetExclGst(c), 0));
  let returnsCogs = 0;
  for (const cn of creditNotes) {
    for (const it of normalizeLineItemsForReport(cn, prodById)) {
      const p = it.productId ? prodById.get(it.productId) : null;
      const c = it.unitCost ?? p?.cost ?? null;
      if (c !== null && Number.isFinite(Number(c))) {
        returnsCogs = round2(returnsCogs + Number(c) * Number(it.qty || 1));
      }
    }
  }

  const netSalesExclGst = round2(totalSalesExclGst - salesReturnsExclGst);
  const netKnownSalesExclGst = round2(knownSalesExclGst - salesReturnsExclGst);
  const netCogs = round2(Math.max(0, totalCogs - returnsCogs));
  const grossProfit = round2(netKnownSalesExclGst - netCogs);
  const netProfit = round2(grossProfit - totalExpenses);

  // Cash flow vs Profit (explicit separation!)
  const totalPaymentsReceived = round2(
    takePayments.reduce((s, e) => s + Number(e.amount || 0), 0) +
      sales.reduce((s, e) => s + Number(e.receivedAmount ?? (e.channel === 'Credit' ? 0 : e.amount)), 0)
  );
  const totalPaymentsMade = round2(
    payParties.reduce((s, e) => s + Number(e.amount || 0), 0) +
      purchases.reduce((s, e) => s + Number(e.receivedAmount ?? (e.channel === 'Credit' ? 0 : e.amount)), 0) +
      expenses.reduce((s, e) => s + Number(e.amount || 0), 0)
  );
  const cashInflow = round2(filteredEntries.filter((e) => e.cash > 0).reduce((s, e) => s + Number(e.cash), 0));
  const cashOutflow = round2(filteredEntries.filter((e) => e.cash < 0).reduce((s, e) => s + Math.abs(Number(e.cash)), 0));

  const totalReceivables = round2(parties.reduce((s, p) => s + Math.max(0, Number(p.balance || 0)), 0));
  const totalPayables = round2(parties.reduce((s, p) => s + Math.max(0, -Number(p.balance || 0)), 0));
  const stockValue = round2(products.reduce((s, p) => s + Number(p.qty || 0) * Number(p.cost || 0), 0));

  const summary = {
    totalSales,
    totalPurchases,
    salesReturns,
    purchaseReturns,
    netSalesExclGst,
    costOfGoodsSold: netCogs,
    grossProfit,
    totalExpenses,
    netProfit,
    missingCostCount,
    totalPaymentsReceived,
    totalPaymentsMade,
    totalReceivables,
    totalPayables,
    stockValue,
    transactionCount: filteredEntries.length,
    cashflow: {
      inflow: cashInflow,
      outflow: cashOutflow,
      netCashflow: round2(cashInflow - cashOutflow),
      cashBalance: round2(accounts?.Cash ?? 0),
      bankBalance: round2(accounts?.Bank ?? 0),
    },
  };

  // Daily / Weekly / Monthly Aggregations
  const dailyMap = new Map();
  const weeklyMap = new Map();
  const monthlyMap = new Map();

  for (const e of filteredEntries) {
    const d = String(e.date || '').slice(0, 10);
    if (!d) continue;
    const wk = weekStartIso(d);
    const mo = d.slice(0, 7);

    for (const [key, map] of [
      [d, dailyMap],
      [wk, weeklyMap],
      [mo, monthlyMap],
    ]) {
      const b = map.get(key) || { period: key, sales: 0, salesExclGst: 0, purchases: 0, expenses: 0, profit: 0, count: 0 };
      if (e.type === 'Sale') {
        b.sales = round2(b.sales + Number(e.amount || 0));
        b.salesExclGst = round2(b.salesExclGst + entryNetExclGst(e));
        const cInfo = saleCostBreakdown(e);
        if (cInfo.known) b.profit = round2(b.profit + (entryNetExclGst(e) - cInfo.cost));
      } else if (e.type === 'Purchase') {
        b.purchases = round2(b.purchases + Number(e.amount || 0));
      } else if (e.type === 'Expense') {
        b.expenses = round2(b.expenses + Number(e.amount || 0));
        b.profit = round2(b.profit - Number(e.amount || 0));
      }
      b.count += 1;
      map.set(key, b);
    }
  }
  const sortAsc = (m) => [...m.values()].sort((a, b) => a.period.localeCompare(b.period));

  // Product-wise & Category-wise & Customer-wise Sales & Profit
  const prodSalesMap = new Map();
  const catSalesMap = new Map();
  const custSalesMap = new Map();
  const payMethodMap = new Map();
  let cashSales = 0;
  let creditSales = 0;

  for (const s of sales) {
    const paidPart = Number(s.receivedAmount ?? (s.channel === 'Credit' ? 0 : s.amount));
    const duePart = Number(s.balanceDue ?? Math.max(0, Number(s.amount || 0) - paidPart));
    cashSales = round2(cashSales + paidPart);
    creditSales = round2(creditSales + duePart);

    // Payment method breakdown
    if (Array.isArray(s.payments) && s.payments.length > 0) {
      for (const pm of s.payments) {
        const mName = pm.method || pm.account || 'Cash';
        payMethodMap.set(mName, round2((payMethodMap.get(mName) || 0) + Number(pm.amount || 0)));
      }
    } else if (paidPart > 0) {
      const mName = s.paymentType || s.channel || 'Cash';
      payMethodMap.set(mName, round2((payMethodMap.get(mName) || 0) + paidPart));
    }
    if (duePart > 0) {
      payMethodMap.set('Credit Due', round2((payMethodMap.get('Credit Due') || 0) + duePart));
    }

    const partyName = s.party ? partyById.get(s.party)?.name || 'Unknown' : 'Walk-in Customer';
    const cu = custSalesMap.get(partyName) || { name: partyName, bills: 0, amount: 0, received: 0, due: 0 };
    cu.bills += 1;
    cu.amount = round2(cu.amount + Number(s.amount || 0));
    cu.received = round2(cu.received + paidPart);
    cu.due = round2(cu.due + duePart);
    custSalesMap.set(partyName, cu);

    for (const it of normalizeLineItemsForReport(s, prodById)) {
      const prod = it.productId ? prodById.get(it.productId) : null;
      const pKey = it.productId || it.name;
      const ps = prodSalesMap.get(pKey) || {
        productId: it.productId || '',
        name: it.name || prod?.name || 'Item',
        category: prod?.category || 'Uncategorized',
        qty: 0,
        salesAmount: 0,
        salesExclGst: 0,
        cost: 0,
        profit: 0,
        costKnownCount: 0,
        costMissingCount: 0,
      };
      const qty = Number(it.qty || 1);
      const excl =
        it.taxableAmount !== undefined && Number(it.taxableAmount) > 0
          ? Number(it.taxableAmount)
          : round2(Number(it.total || 0) - Number(it.taxAmount || 0));
      ps.qty += qty;
      ps.salesAmount = round2(ps.salesAmount + Number(it.total || 0));
      ps.salesExclGst = round2(ps.salesExclGst + excl);
      if (it.unitCost !== null && it.unitCost !== undefined && Number.isFinite(Number(it.unitCost))) {
        const lineCost = round2(Number(it.unitCost) * qty);
        ps.cost = round2(ps.cost + lineCost);
        ps.profit = round2(ps.profit + (excl - lineCost));
        ps.costKnownCount += 1;
      } else {
        ps.costMissingCount += 1;
      }
      prodSalesMap.set(pKey, ps);

      const cat = prod?.category || 'Uncategorized';
      const cs = catSalesMap.get(cat) || { category: cat, qty: 0, amount: 0, salesExclGst: 0 };
      cs.qty += qty;
      cs.amount = round2(cs.amount + Number(it.total || 0));
      cs.salesExclGst = round2(cs.salesExclGst + excl);
      catSalesMap.set(cat, cs);
    }
  }

  const productWiseSales = [...prodSalesMap.values()].sort((a, b) => b.salesAmount - a.salesAmount);
  const bestSellingProducts = [...prodSalesMap.values()].sort((a, b) => b.qty - a.qty).slice(0, 10);

  // Purchase Reports
  const supMap = new Map();
  const prodPurMap = new Map();
  for (const p of purchases) {
    const supName = p.party ? partyById.get(p.party)?.name || 'Unknown Supplier' : 'Cash Supplier';
    const sb = supMap.get(supName) || { name: supName, bills: 0, amount: 0, paid: 0, due: 0 };
    sb.bills += 1;
    sb.amount = round2(sb.amount + Number(p.amount || 0));
    sb.paid = round2(sb.paid + Number(p.receivedAmount ?? 0));
    sb.due = round2(sb.due + Number(p.balanceDue ?? 0));
    supMap.set(supName, sb);

    for (const it of normalizeLineItemsForReport(p, prodById)) {
      const k = it.productId || it.name;
      const pp = prodPurMap.get(k) || { name: it.name || 'Item', qty: 0, amount: 0 };
      pp.qty += Number(it.qty || 1);
      pp.amount = round2(pp.amount + Number(it.total || 0));
      prodPurMap.set(k, pp);
    }
  }
  const outstandingSupplierBalances = parties
    .filter((p) => Number(p.balance || 0) < 0)
    .map((p) => ({ id: p.id, name: p.name, phone: p.phone, payable: round2(-Number(p.balance)) }))
    .sort((a, b) => b.payable - a.payable);

  // Expense Category Breakdown
  const expCatMap = new Map();
  for (const ex of expenses) {
    const cat = ex.expenseCategory || ex.note || 'Miscellaneous';
    expCatMap.set(cat, round2((expCatMap.get(cat) || 0) + Number(ex.amount || 0)));
  }
  const expenseCategories = [...expCatMap.entries()]
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount);

  // Inventory Reports
  const soldQtyByProdId = new Map();
  for (const ps of prodSalesMap.values()) {
    if (ps.productId) soldQtyByProdId.set(ps.productId, ps.qty);
  }
  const currentStock = products
    .filter((p) => !p.archived)
    .map((p) => ({
      id: p.id,
      name: p.name,
      code: p.code,
      category: p.category,
      qty: Number(p.qty || 0),
      cost: Number(p.cost || 0),
      sale: Number(p.sale || 0),
      stockValue: round2(Number(p.qty || 0) * Number(p.cost || 0)),
      lowThreshold: Number(p.lowStockThreshold ?? 3),
      soldInPeriod: soldQtyByProdId.get(p.id) || 0,
    }));
  const lowStockProducts = currentStock.filter((p) => p.qty > 0 && p.qty <= p.lowThreshold);
  const outOfStockProducts = currentStock.filter((p) => p.qty === 0);
  const negativeStockWarnings = currentStock.filter((p) => p.qty < 0);
  const fastMovingProducts = currentStock
    .filter((p) => p.soldInPeriod > 0)
    .sort((a, b) => b.soldInPeriod - a.soldInPeriod)
    .slice(0, 10);
  const slowMovingProducts = currentStock
    .filter((p) => p.qty > 0 && p.soldInPeriod === 0)
    .sort((a, b) => b.stockValue - a.stockValue)
    .slice(0, 10);
  const stockAdjustmentHistory = log
    .filter((l) => inRange(timestampToIstIso(l.date), range))
    .slice()
    .reverse();

  // GST Reports (ONLY actual saved tax fields)
  const hsnMap = new Map();
  const gstRateMap = new Map();
  const sumGstBlock = (list) => ({
    taxable: round2(list.reduce((s, e) => s + entryNetExclGst(e), 0)),
    cgst: round2(list.reduce((s, e) => s + Number(e.cgstTotal || 0), 0)),
    sgst: round2(list.reduce((s, e) => s + Number(e.sgstTotal || 0), 0)),
    igst: round2(list.reduce((s, e) => s + Number(e.igstTotal || 0), 0)),
    totalTax: round2(list.reduce((s, e) => s + Number(e.taxTotal || 0), 0)),
    gross: round2(list.reduce((s, e) => s + Number(e.amount || 0), 0)),
  });

  for (const s of sales) {
    for (const it of normalizeLineItemsForReport(s, prodById)) {
      const hsn = String(it.hsn || 'Unassigned').trim() || 'Unassigned';
      const taxable = Number(it.taxableAmount ?? round2(Number(it.total || 0) - Number(it.taxAmount || 0)));
      const cgst = Number(it.cgstAmount || 0);
      const sgst = Number(it.sgstAmount || 0);
      const igst = Number(it.igstAmount || 0);
      const totalTax = Number(it.taxAmount || 0);
      const hb = hsnMap.get(hsn) || { hsn, qty: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, totalTax: 0 };
      hb.qty += Number(it.qty || 1);
      hb.taxable = round2(hb.taxable + taxable);
      hb.cgst = round2(hb.cgst + cgst);
      hb.sgst = round2(hb.sgst + sgst);
      hb.igst = round2(hb.igst + igst);
      hb.totalTax = round2(hb.totalTax + totalTax);
      hsnMap.set(hsn, hb);

      const rateKey = Number(it.taxRate || 0);
      const rb = gstRateMap.get(rateKey) || { rate: rateKey, taxable: 0, cgst: 0, sgst: 0, igst: 0, totalTax: 0 };
      rb.taxable = round2(rb.taxable + taxable);
      rb.cgst = round2(rb.cgst + cgst);
      rb.sgst = round2(rb.sgst + sgst);
      rb.igst = round2(rb.igst + igst);
      rb.totalTax = round2(rb.totalTax + totalTax);
      gstRateMap.set(rateKey, rb);
    }
  }

  return {
    range,
    generatedAtIst: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
    summary,
    salesReports: {
      dailySales: sortAsc(dailyMap),
      weeklySales: sortAsc(weeklyMap),
      monthlySales: sortAsc(monthlyMap),
      productWiseSales,
      categoryWiseSales: [...catSalesMap.values()].sort((a, b) => b.amount - a.amount),
      customerWiseSales: [...custSalesMap.values()].sort((a, b) => b.amount - a.amount),
      cashSales,
      creditSales,
      paymentMethodBreakdown: [...payMethodMap.entries()].map(([method, amount]) => ({ method, amount })),
      bestSellingProducts,
      productWiseProfit: [...prodSalesMap.values()].sort((a, b) => b.profit - a.profit),
    },
    purchaseReports: {
      dailyPurchases: sortAsc(dailyMap).filter((d) => d.purchases > 0),
      monthlyPurchases: sortAsc(monthlyMap).filter((m) => m.purchases > 0),
      supplierWisePurchases: [...supMap.values()].sort((a, b) => b.amount - a.amount),
      productWisePurchases: [...prodPurMap.values()].sort((a, b) => b.amount - a.amount),
      purchaseReturns: debitNotes.map((d) => ({
        id: d.id,
        date: d.date,
        invoiceNo: d.invoiceNo,
        supplier: partyById.get(d.party)?.name || 'Cash Supplier',
        amount: d.amount,
      })),
      outstandingSupplierBalances,
    },
    expenseReports: {
      totalExpenses,
      categories: expenseCategories,
      items: expenses.slice().reverse(),
    },
    inventoryReports: {
      currentStock,
      stockValuation: stockValue,
      lowStockProducts,
      outOfStockProducts,
      negativeStockWarnings,
      fastMovingProducts,
      slowMovingProducts,
      stockAdjustmentHistory,
      serializedInventory: serializedUnits,
    },
    gstReports: {
      salesGstSummary: sumGstBlock(sales),
      salesReturnGstSummary: sumGstBlock(creditNotes),
      purchaseGstSummary: sumGstBlock(purchases),
      hsnSummary: [...hsnMap.values()].sort((a, b) => b.taxable - a.taxable),
      rateSummary: [...gstRateMap.values()].sort((a, b) => a.rate - b.rate),
    },
    charts: {
      dailySales: sortAsc(dailyMap).map((d) => ({ label: d.period.slice(5), value: d.sales })),
      monthlySales: sortAsc(monthlyMap).map((m) => ({ label: m.period, sales: m.sales, purchases: m.purchases })),
      revenueAndProfit: sortAsc(monthlyMap).map((m) => ({ label: m.period, revenue: m.salesExclGst, profit: m.profit })),
      expenseCategories: expenseCategories.map((c) => ({ label: c.category, value: c.amount })),
      topProducts: bestSellingProducts.map((p) => ({ label: p.name, qty: p.qty, value: p.salesAmount })),
      paymentMethods: [...payMethodMap.entries()].map(([label, value]) => ({ label, value })),
    },
  };
}
