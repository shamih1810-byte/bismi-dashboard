let draftBill = null;
let draftLine = null;
let billingSaving = false;

function nextBillNumber(type) {
  const isSaleFamily = ['Sale', 'Sale Order', 'Credit Note'].includes(type);
  const seq = isSaleFamily ? state.nextInvoiceSeq || 1 : state.nextBillSeq || 1;
  const salePrefix = String(state.invoicePrefix || 'INV').trim() || 'INV';
  const prefix =
    type === 'Sale'
      ? salePrefix
      : type === 'Sale Order'
      ? 'SO'
      : type === 'Credit Note'
      ? 'CN'
      : type === 'Purchase'
      ? 'BILL'
      : type === 'Purchase Order'
      ? 'PO'
      : 'DN';
  const sep = prefix.endsWith('/') || prefix.endsWith('-') ? '' : '-';
  return `${prefix}${sep}${String(seq).padStart(4, '0')}`;
}

function isDraftGstAllowed(type) {
  if (['Purchase', 'Purchase Order', 'Debit Note'].includes(type)) return true;
  return Boolean(state.gstRegistered && String(state.gstin || '').trim());
}

function normStateCompare(val) {
  return String(val || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function newBillDraft(type = 'Sale', existingEntry = null) {
  const isSaleFamily = ['Sale', 'Sale Order', 'Credit Note'].includes(type);
  if (existingEntry) {
    const p = state.parties.find((x) => x.id === existingEntry.party);
    const items =
      Array.isArray(existingEntry.items) && existingEntry.items.length
        ? existingEntry.items.map((it) => ({ ...it }))
        : existingEntry.productId
        ? [
            {
              productId: existingEntry.productId,
              name:
                state.products.find((pr) => pr.id === existingEntry.productId)?.name ||
                existingEntry.note ||
                'Item',
              hsn: state.products.find((pr) => pr.id === existingEntry.productId)?.hsn || '',
              qty: Number(existingEntry.qty || 1),
              unit: 'Piece',
              rate: Number(existingEntry.unitRate || existingEntry.amount || 0),
              taxMode: 'Without Tax',
              taxRate: 0,
              taxAmount: 0,
              discount: 0,
              total: Number(existingEntry.amount || 0),
              description: '',
              serialNumbers: [],
              batch: '',
              mrp: 0,
              quality: '',
              barcode: '',
            },
          ]
        : [];
    const payments =
      Array.isArray(existingEntry.payments) && existingEntry.payments.length
        ? existingEntry.payments.map((pm) => ({ ...pm }))
        : existingEntry.receivedAmount > 0
        ? [
            {
              method: existingEntry.paymentType === 'Credit' ? 'Cash' : existingEntry.paymentType || 'Cash',
              account: existingEntry.channel === 'Bank' ? 'Bank' : 'Cash',
              amount: Number(existingEntry.receivedAmount),
              reference: '',
            },
          ]
        : [];

    return {
      editId: existingEntry.id,
      type: existingEntry.type,
      returnScreen: screen,
      mode: existingEntry.channel === 'Credit' || existingEntry.balanceDue > 0 ? 'Credit' : 'Cash',
      invoiceNo: existingEntry.invoiceNo || nextBillNumber(existingEntry.type),
      date: existingEntry.date || today(),
      party: existingEntry.party || '',
      phone: existingEntry.customerPhone || p?.phone || '',
      customerAddress: existingEntry.customerAddress || p?.address || '',
      customerGstin: existingEntry.customerGstin || p?.gstin || '',
      items,
      discountTotal: Number(existingEntry.discountTotal || 0),
      autoRoundOff: Number(existingEntry.roundOff || 0) !== 0,
      receivedAmount: Number(existingEntry.receivedAmount ?? 0),
      paymentMethod:
        payments[0]?.method ||
        (existingEntry.channel && existingEntry.channel !== 'Credit' ? existingEntry.channel : 'Cash'),
      payments,
      useMultiplePayments: payments.length > 1,
      stateOfSupply: existingEntry.stateOfSupply || p?.state || state.defaultState || '',
      note: '',
      terms: existingEntry.terms || state.invoiceTerms || '',
      attachments: Array.isArray(existingEntry.attachments) ? [...existingEntry.attachments] : [],
      idempotencyKey: crypto.randomUUID(),
    };
  }

  const initParty = screen === 'party' && partyId ? state.parties.find((x) => x.id === partyId) : null;
  return {
    editId: null,
    type,
    returnScreen: screen,
    mode: isSaleFamily ? 'Cash' : 'Cash',
    invoiceNo: nextBillNumber(type),
    date: today(),
    party: initParty ? initParty.id : '',
    phone: initParty ? initParty.phone || '' : '',
    customerAddress: initParty ? initParty.address || '' : '',
    customerGstin: initParty ? initParty.gstin || '' : '',
    items: [],
    discountTotal: 0,
    autoRoundOff: false,
    receivedAmount: 0,
    receivedTouched: false,
    paymentMethod: 'Cash',
    payments: [],
    useMultiplePayments: false,
    stateOfSupply: initParty?.state || state.defaultState || '',
    note: '',
    terms: state.invoiceTerms || '',
    attachments: [],
    idempotencyKey: crypto.randomUUID(),
  };
}

function calcLineMetrics(line, allowGst = true) {
  const qty = Math.max(1, Number(line.qty || 1));
  const rate = Math.max(0, Number(line.rate || 0));
  const discount = Math.max(0, Number(line.discount || 0));
  const taxRate = allowGst ? Math.max(0, Number(line.taxRate || 0)) : 0;
  const base = Math.round(qty * rate * 100) / 100;
  const afterDisc = Math.max(0, Math.round((base - discount) * 100) / 100);
  let taxableAmount = afterDisc;
  let taxAmount = 0;
  let total = afterDisc;
  if (taxRate > 0) {
    if (line.taxMode === 'With Tax') {
      taxableAmount = Math.round((afterDisc / (1 + taxRate / 100)) * 100) / 100;
      taxAmount = Math.round((afterDisc - taxableAmount) * 100) / 100;
      total = afterDisc;
    } else {
      taxableAmount = afterDisc;
      taxAmount = Math.round(((taxableAmount * taxRate) / 100) * 100) / 100;
      total = Math.round((taxableAmount + taxAmount) * 100) / 100;
    }
  }
  return { base, taxableAmount, taxAmount, total };
}

function calcDraftTotals(bill) {
  const allowGst = isDraftGstAllowed(bill.type);
  const sellerSt = normStateCompare(state.defaultState);
  const placeSt = normStateCompare(bill.stateOfSupply || state.defaultState);
  const isInterState = Boolean(sellerSt && placeSt && sellerSt !== placeSt);

  let subtotal = 0;
  let taxableTotal = 0;
  let itemTax = 0;
  let itemDiscount = 0;
  let totalQty = 0;
  let itemsSum = 0;
  for (const it of bill.items) {
    const m = calcLineMetrics(it, allowGst);
    subtotal = Math.round((subtotal + m.base) * 100) / 100;
    taxableTotal = Math.round((taxableTotal + m.taxableAmount) * 100) / 100;
    itemTax = Math.round((itemTax + m.taxAmount) * 100) / 100;
    itemDiscount = Math.round((itemDiscount + Number(it.discount || 0)) * 100) / 100;
    totalQty += Number(it.qty || 0);
    itemsSum = Math.round((itemsSum + m.total) * 100) / 100;
  }
  const extraDisc = Math.max(0, Number(bill.discountTotal || 0));
  const totalDiscount = Math.round((itemDiscount + extraDisc) * 100) / 100;
  const rawTotal = Math.max(0, Math.round((itemsSum - extraDisc) * 100) / 100);
  const roundOff = bill.autoRoundOff ? Math.round((Math.round(rawTotal) - rawTotal) * 100) / 100 : 0;
  const grandTotal = Math.max(0, Math.round((rawTotal + roundOff) * 100) / 100);

  const cgstTotal = !allowGst || isInterState ? 0 : Math.round((itemTax / 2) * 100) / 100;
  const sgstTotal = !allowGst || isInterState ? 0 : Math.round((itemTax - cgstTotal) * 100) / 100;
  const igstTotal = !allowGst || !isInterState ? 0 : itemTax;

  let paid = 0;
  if (bill.useMultiplePayments) {
    paid = Math.round(bill.payments.reduce((s, p) => s + Number(p.amount || 0), 0) * 100) / 100;
  } else if (bill.receivedTouched || bill.editId) {
    paid = Math.min(grandTotal, Math.max(0, Number(bill.receivedAmount || 0)));
  } else {
    paid = bill.mode === 'Credit' ? 0 : grandTotal;
  }
  const balanceDue = Math.max(0, Math.round((grandTotal - paid) * 100) / 100);
  return {
    allowGst,
    isInterState,
    subtotal,
    taxableTotal,
    cgstTotal,
    sgstTotal,
    igstTotal,
    itemTax,
    totalDiscount,
    totalQty,
    roundOff,
    grandTotal,
    paid,
    balanceDue,
  };
}

let draftBillInitialSig = '';
let draftLineInitialSig = '';

function billDraftSignature(bill) {
  if (!bill) return '';
  return JSON.stringify({
    type: bill.type || '',
    mode: bill.mode || '',
    date: bill.date || '',
    party: bill.party || '',
    phone: bill.phone || '',
    customerAddress: bill.customerAddress || '',
    customerGstin: bill.customerGstin || '',
    items: bill.items || [],
    discountTotal: Number(bill.discountTotal || 0),
    receivedAmount: Number(bill.receivedAmount || 0),
    payments: bill.payments || [],
    stateOfSupply: bill.stateOfSupply || '',
    note: bill.note || '',
    attachments: (bill.attachments || []).map((a) => a.name || ''),
  });
}

function isDraftBillDirty() {
  if (!draftBill) return false;
  return billDraftSignature(draftBill) !== draftBillInitialSig;
}

function lineDraftSignature(line) {
  if (!line) return '';
  return JSON.stringify({
    productId: line.productId || '',
    name: line.name || '',
    searchText: line.searchText || '',
    qty: Number(line.qty || 1),
    unit: line.unit || 'Piece',
    rate: Number(line.rate || 0),
    taxMode: line.taxMode || '',
    taxRate: Number(line.taxRate || 0),
    discount: Number(line.discount || 0),
    description: line.description || '',
    serialNumbers: line.serialNumbers || [],
    batch: line.batch || '',
    mrp: Number(line.mrp || 0),
    quality: line.quality || '',
    barcode: line.barcode || '',
  });
}

function isDraftLineDirty() {
  if (!draftLine) return false;
  return lineDraftSignature(draftLine) !== draftLineInitialSig;
}

function startSaleOrPurchasePage(type = 'Sale', existingEntry = null) {
  draftBill = newBillDraft(type, existingEntry);
  draftBillInitialSig = billDraftSignature(draftBill);
  const isPurchase = ['Purchase', 'Purchase Order', 'Debit Note'].includes(type);
  go(isPurchase ? 'purchaseForm' : 'saleForm');
}

function startAddLineItem(editIndex = -1, preselectedProduct = null) {
  const isPurchase = ['Purchase', 'Purchase Order', 'Debit Note'].includes(draftBill.type);
  if (editIndex >= 0 && draftBill.items[editIndex]) {
    draftLine = {
      editIndex,
      searchText: draftBill.items[editIndex].name,
      hsn: '',
      ...draftBill.items[editIndex],
      serialNumbers: [...(draftBill.items[editIndex].serialNumbers || [])],
    };
  } else if (preselectedProduct) {
    const p = preselectedProduct;
    draftLine = {
      editIndex: -1,
      searchText: p.name,
      productId: p.id,
      name: p.name,
      hsn: p.hsn || '',
      qty: 1,
      unit: p.unit || 'Piece',
      rate: isPurchase ? Number(p.cost || 0) : Number(p.sale || 0),
      taxMode: p.basis === 'With tax' ? 'With Tax' : 'Without Tax',
      taxRate: Number(p.taxRate ?? 0),
      discount: 0,
      description: p.desc || '',
      serialNumbers: p.serial ? [p.serial] : [],
      batch: p.batch || '',
      mrp: Number(p.mrp || 0),
      quality: p.quality || '',
      barcode: p.code || '',
    };
  } else {
    draftLine = {
      editIndex: -1,
      searchText: '',
      productId: '',
      name: '',
      hsn: '',
      qty: 1,
      unit: 'Piece',
      rate: 0,
      taxMode: 'Without Tax',
      taxRate: 0,
      discount: 0,
      description: '',
      serialNumbers: [],
      batch: '',
      mrp: 0,
      quality: '',
      barcode: '',
    };
  }
  draftLineInitialSig = lineDraftSignature(draftLine);
  go('addLineItem');
}

function openFieldConfigModal() {
  const cfg = state.itemFieldConfig || { batch: true, serial: true, mrp: true, quality: true };
  openForm(
    'Billing & Item Field Settings',
    '<div class="btn-row" style="margin-top:0"><button type="button" id="openInvSetFromFields" class="primary">Invoice &amp; Shop Settings</button></div>' +
      '<p class="muted" style="margin-top:0">Configure optional fields shown when adding items to Sale/Purchase bills.</p>' +
      '<label class="sheet-opt"><span>Serial / IMEI Numbers</span><input type="checkbox" name="serial"' +
      (cfg.serial !== false ? ' checked' : '') +
      '></label>' +
      '<label class="sheet-opt"><span>Batch Details</span><input type="checkbox" name="batch"' +
      (cfg.batch !== false ? ' checked' : '') +
      '></label>' +
      '<label class="sheet-opt"><span>MRP</span><input type="checkbox" name="mrp"' +
      (cfg.mrp !== false ? ' checked' : '') +
      '></label>' +
      '<label class="sheet-opt"><span>Quality Type</span><input type="checkbox" name="quality"' +
      (cfg.quality !== false ? ' checked' : '') +
      '></label>' +
      input('Default State of Supply', 'defaultState', state.defaultState || ''),
    async (d) => {
      const res = await api('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          defaultState: d.defaultState || '',
          itemFieldConfig: {
            serial: Boolean(d.serial),
            batch: Boolean(d.batch),
            mrp: Boolean(d.mrp),
            quality: Boolean(d.quality),
          },
        }),
      });
      if (res) state = res;
    },
    { btnClass: 'primary', saveLabel: 'Save Settings' }
  );
  const invBtn = document.getElementById('openInvSetFromFields');
  if (invBtn) {
    invBtn.onclick = () => {
      act('invoiceSettings');
    };
  }
}

function renderSalePurchasePage(isPurchase) {
  if (!draftBill) draftBill = newBillDraft(isPurchase ? 'Purchase' : 'Sale');
  const bill = draftBill;
  const totals = calcDraftTotals(bill);
  const accentBtn = isPurchase ? 'primary' : 'red';
  const toggleActiveCls = isPurchase ? 'active blue-on' : 'active red-on';
  const partyLabel = isPurchase ? 'Supplier' : 'Customer';
  const selectedParty = state.parties.find((p) => p.id === bill.party);

  setHeader(
    'back',
    (bill.editId ? 'Edit ' : '') + bill.type,
    '<div class="toggle-pill" style="margin-right:2px">' +
      '<button type="button" id="modeCashBtn" class="' +
      (bill.mode === 'Cash' ? toggleActiveCls : '') +
      '">Cash</button>' +
      '<button type="button" id="modeCreditBtn" class="' +
      (bill.mode === 'Credit' ? toggleActiveCls : '') +
      '">Credit</button>' +
      '</div>' +
      '<button type="button" class="icon-btn" data-act="billingSettings" aria-label="Settings">' +
      ICONS.settings +
      '</button>'
  );

  const allowGst = isDraftGstAllowed(bill.type);
  const itemsHtml =
    bill.items
      .map((it, idx) => {
        const m = calcLineMetrics(it, allowGst);
        const serials = (it.serialNumbers || []).length
          ? '<div class="serial-chips">' +
            it.serialNumbers.map((s) => '<span class="serial-chip">IMEI/SN: ' + esc(s) + '</span>').join('') +
            '</div>'
          : '';
        return (
          '<div class="line-item-card">' +
          '<div class="line"><b>' +
          esc(it.name) +
          '</b><b>' +
          money(m.total) +
          '</b></div>' +
          '<div class="party-sub">' +
          '<span>Qty: ' +
          it.qty +
          ' ' +
          esc(it.unit) +
          ' × ' +
          money(it.rate) +
          '</span>' +
          (it.hsn ? '<span>HSN: ' + esc(it.hsn) + '</span>' : '') +
          (it.discount ? '<span>Disc: ' + money(it.discount) + '</span>' : '') +
          (allowGst && m.taxAmount ? '<span>GST ' + Number(it.taxRate || 0) + '%: ' + money(m.taxAmount) + '</span>' : '') +
          '<span>Subtotal: ' +
          money(m.base) +
          '</span>' +
          '</div>' +
          serials +
          '<div class="btn-row" style="margin:8px 0 0">' +
          '<button type="button" class="plain" data-edit-line="' +
          idx +
          '">Edit</button>' +
          '<button type="button" class="plain danger" data-del-line="' +
          idx +
          '">Remove</button>' +
          '</div></div>'
        );
      })
      .join('') || '<div class="muted" style="padding:8px 0">No items added yet. Tap Add Items below.</div>';

  const paymentsHtml = bill.useMultiplePayments
    ? '<div>' +
      bill.payments
        .map(
          (pm, idx) =>
            '<div class="grid-2" style="margin-bottom:8px;align-items:end">' +
            '<label>Method<select data-pay-method="' +
            idx +
            '">' +
            ['Cash', 'Bank', 'UPI', 'Card', 'Cheque']
              .map(
                (m) =>
                  '<option value="' +
                  m +
                  '"' +
                  (pm.method === m ? ' selected' : '') +
                  '>' +
                  m +
                  '</option>'
              )
              .join('') +
            '</select></label>' +
            '<div style="display:flex;gap:6px;align-items:end">' +
            '<label style="flex:1">Amount (₹)<input type="number" min="0" step="0.01" data-pay-amt="' +
            idx +
            '" value="' +
            esc(pm.amount) +
            '"></label>' +
            '<button type="button" class="plain danger" data-del-pay="' +
            idx +
            '">✕</button>' +
            '</div></div>'
        )
        .join('') +
      '<button type="button" id="addPaySplitBtn" class="plain" style="color:var(--blue)">+ Add Payment Method</button></div>'
    : '<div class="grid-2">' +
      '<label>' +
      (isPurchase ? 'Paid Amount (₹)' : 'Received Amount (₹)') +
      '<input id="billReceivedInput" type="number" min="0" step="0.01" value="' +
      esc(totals.paid) +
      '"></label>' +
      '<label>Payment Method<select id="billPayMethod">' +
      ['Cash', 'Bank', 'UPI', 'Card', 'Cheque']
        .map(
          (m) =>
            '<option value="' +
            m +
            '"' +
            (bill.paymentMethod === m ? ' selected' : '') +
            '>' +
            m +
            '</option>'
        )
        .join('') +
      '</select></label></div>';

  const attachHtml = isPurchase
    ? '<div class="section-card">' +
      '<h3>Attachments &amp; Terms</h3>' +
      '<div class="grid-2">' +
      '<label>Image Attachment<input type="file" id="billImgAttach" accept="image/*"></label>' +
      '<label>Document Attachment<input type="file" id="billDocAttach" accept=".pdf,.doc,.docx,.txt,image/*"></label>' +
      '</div>' +
      (bill.attachments.length
        ? '<div class="serial-chips" style="margin-bottom:8px">' +
          bill.attachments
            .map(
              (a, i) =>
                '<span class="serial-chip">' +
                esc(a.name) +
                ' <button type="button" data-del-attach="' +
                i +
                '">×</button></span>'
            )
            .join('') +
          '</div>'
        : '') +
      '<label>Terms &amp; Conditions<textarea id="billTermsInput" rows="2">' +
      esc(bill.terms) +
      '</textarea></label>' +
      '</div>'
    : '';

  panel.innerHTML =
    '<div class="form-page">' +
    '<div class="section-card">' +
    '<div class="grid-2">' +
    '<label>' +
    (isPurchase ? 'Bill Number' : 'Invoice Number') +
    '<input id="billNoInput" value="' +
    esc(bill.invoiceNo) +
    '"></label>' +
    '<label>Date<input id="billDateInput" type="date" value="' +
    esc(bill.date) +
    '"></label>' +
    '</div>' +
    '<div class="line" style="align-items:end;gap:8px">' +
    '<label style="flex:1;margin-bottom:0">' +
    partyLabel +
    '<select id="billPartySelect">' +
    '<option value="">Walk-in / Cash</option>' +
    state.parties
      .map(
        (p) =>
          '<option value="' +
          esc(p.id) +
          '"' +
          (bill.party === p.id ? ' selected' : '') +
          '>' +
          esc(p.name) +
          (p.phone ? ' (' + esc(p.phone) + ')' : '') +
          '</option>'
      )
      .join('') +
    '</select></label>' +
    '<button type="button" id="billQuickParty" style="margin-bottom:0;white-space:nowrap">+ New</button>' +
    '</div>' +
    '<div class="grid-2" style="margin-top:8px">' +
    '<label>' +
    partyLabel +
    ' Phone<input id="billPhoneInput" type="tel" value="' +
    esc(bill.phone) +
    '"></label>' +
    (isPurchase
      ? '<div style="padding-top:10px"><small class="muted">Existing Balance</small><div class="' +
        (selectedParty
          ? balance(selectedParty) > 0
            ? 'green'
            : balance(selectedParty) < 0
            ? 'danger'
            : ''
          : 'muted') +
        '" style="font-weight:700;font-size:15px;margin-top:4px">' +
        (selectedParty
          ? money(Math.abs(balance(selectedParty))) + ' (' + balanceText(balance(selectedParty)) + ')'
          : 'No supplier selected') +
        '</div></div>'
      : '<label>State of Supply<input id="billStateInput" value="' +
        esc(bill.stateOfSupply) +
        '"></label>') +
    '</div></div>' +
    '<div class="section-card">' +
    '<div class="line" style="margin-bottom:10px"><h3>Billed Items (' +
    totals.totalQty +
    ')</h3>' +
    '<button type="button" class="square-btn" id="billBarcodeBtn" aria-label="Barcode scan">' +
    ICONS.barcode +
    '</button></div>' +
    itemsHtml +
    '<button type="button" id="billAddItemsBtn" class="' +
    accentBtn +
    '" style="width:100%;margin-top:8px">+ Add Items</button>' +
    '</div>' +
    '<div class="section-card">' +
    '<h3>Summary &amp; Payment</h3>' +
    '<div class="line"><span>Subtotal</span><b>' +
    money(totals.subtotal) +
    '</b></div>' +
    '<div class="line" style="margin-top:6px"><span>Item + Extra Discount</span><b>' +
    money(totals.totalDiscount) +
    '</b></div>' +
    (totals.allowGst
      ? '<div class="line" style="margin-top:6px"><span>Taxable Amount</span><b>' +
        money(totals.taxableTotal) +
        '</b></div>' +
        (totals.isInterState
          ? '<div class="line" style="margin-top:6px"><span>IGST</span><b>' +
            money(totals.igstTotal) +
            '</b></div>'
          : '<div class="line" style="margin-top:6px"><span>CGST + SGST</span><b>' +
            money(totals.cgstTotal) +
            ' + ' +
            money(totals.sgstTotal) +
            '</b></div>')
      : !isPurchase
      ? '<div class="muted" style="font-size:12px;margin-top:6px">Non-GST Retail Invoice (enable GST Registered + GSTIN in Invoice Settings to charge GST).</div>'
      : '') +
    '<div class="line" style="margin-top:6px"><span>Total Quantity</span><b>' +
    totals.totalQty +
    '</b></div>' +
    '<label>Additional Bill Discount (₹)<input id="billExtraDisc" type="number" min="0" step="0.01" value="' +
    esc(bill.discountTotal) +
    '"></label>' +
    '<label class="sheet-opt" style="padding:6px 0"><span>Auto Round-Off Total' +
    (totals.roundOff ? ' (' + (totals.roundOff > 0 ? '+' : '') + money(totals.roundOff) + ')' : '') +
    '</span><input type="checkbox" id="billAutoRoundOff"' +
    (bill.autoRoundOff ? ' checked' : '') +
    '></label>' +
    '<div class="line" style="font-size:17px;margin:8px 0"><b>Total Amount</b><b>' +
    money(totals.grandTotal) +
    '</b></div>' +
    '<div class="line" style="margin-bottom:8px"><span>Payment Type: <b>' +
    esc(
      bill.useMultiplePayments
        ? 'Multiple'
        : totals.paid === 0
        ? 'Credit'
        : totals.balanceDue > 0
        ? 'Partial'
        : bill.paymentMethod
    ) +
    '</b></span>' +
    '<button type="button" id="toggleMultiPay" class="plain" style="color:var(--blue);font-size:13px">' +
    (bill.useMultiplePayments ? 'Use Single Payment' : 'Multiple Payments') +
    '</button></div>' +
    paymentsHtml +
    '<div class="line" style="margin-top:8px;padding-top:8px;border-top:1px solid var(--line)"><span>Balance Due</span><b class="' +
    (totals.balanceDue > 0 ? 'danger' : 'green') +
    '">' +
    money(totals.balanceDue) +
    '</b></div>' +
    (isPurchase
      ? '<label>State of Supply<input id="billStateInput" value="' + esc(bill.stateOfSupply) + '"></label>'
      : '') +
    '<label>Description / Notes<textarea id="billNotesInput" rows="2">' +
    esc(bill.note) +
    '</textarea></label>' +
    '</div>' +
    attachHtml +
    '</div>';

  fabHost.innerHTML =
    '<div class="fixed-form-bar">' +
    '<button type="button" class="grow" id="billSaveNewBtn">Save &amp; New</button>' +
    '<button type="button" class="grow ' +
    accentBtn +
    '" id="billSaveBtn">' +
    (bill.editId ? 'Update' : 'Save') +
    '</button>' +
    '<button type="button" class="icon-btn" id="billMoreBtn" aria-label="More bill options">' +
    ICONS.dots +
    '</button>' +
    '</div>';

  bindSalePurchaseEvents(isPurchase);
}

function bindSalePurchaseEvents(isPurchase) {
  const bill = draftBill;
  const rerender = () => render();

  const cashBtn = document.getElementById('modeCashBtn');
  const creditBtn = document.getElementById('modeCreditBtn');
  if (cashBtn) {
    cashBtn.onclick = () => {
      bill.mode = 'Cash';
      bill.receivedTouched = false;
      bill.useMultiplePayments = false;
      rerender();
    };
  }
  if (creditBtn) {
    creditBtn.onclick = () => {
      bill.mode = 'Credit';
      bill.receivedTouched = false;
      bill.useMultiplePayments = false;
      bill.receivedAmount = 0;
      rerender();
    };
  }

  document.getElementById('billNoInput').oninput = (e) => {
    bill.invoiceNo = e.target.value;
  };
  document.getElementById('billDateInput').oninput = (e) => {
    bill.date = e.target.value;
  };
  document.getElementById('billPartySelect').onchange = (e) => {
    bill.party = e.target.value;
    const p = state.parties.find((x) => x.id === bill.party);
    bill.phone = p?.phone || '';
    bill.customerAddress = p?.address || '';
    bill.customerGstin = p?.gstin || '';
    if (p?.state) bill.stateOfSupply = p.state;
    rerender();
  };
  document.getElementById('billPhoneInput').oninput = (e) => {
    bill.phone = e.target.value;
  };
  document.getElementById('billQuickParty').onclick = () => {
    partyForm(null, (created) => {
      bill.party = created.id;
      bill.phone = created.phone || '';
      bill.customerAddress = created.address || '';
      bill.customerGstin = created.gstin || '';
      if (created.state) bill.stateOfSupply = created.state;
    });
  };
  document.getElementById('billAddItemsBtn').onclick = () => startAddLineItem(-1);
  document.getElementById('billBarcodeBtn').onclick = () => {
    if (typeof openScannerModal === 'function') {
      openScannerModal({
        mode: isPurchase ? 'purchase' : 'sale',
        onResult: (code, lookup) => {
          if (!lookup?.found) {
            throw new Error('No product matched "' + code + '".');
          }
          addScannedItemToDraftBill(bill, lookup, code, {
            isPurchase,
            allowRepeatIncrement: true,
          });
          rerender();
        },
        onCreateProduct: (code) => edit({ code }),
      });
    } else {
      openBarcodeModal((matchedProduct) => {
        if (matchedProduct) startAddLineItem(-1, matchedProduct);
      });
    }
  };

  document.querySelectorAll('[data-edit-line]').forEach((btnEl) => {
    btnEl.onclick = () => startAddLineItem(Number(btnEl.dataset.editLine));
  });
  document.querySelectorAll('[data-del-line]').forEach((btnEl) => {
    btnEl.onclick = () => {
      bill.items.splice(Number(btnEl.dataset.delLine), 1);
      rerender();
    };
  });

  document.getElementById('billExtraDisc').oninput = (e) => {
    bill.discountTotal = Number(e.target.value || 0);
    rerender();
  };
  const roChk = document.getElementById('billAutoRoundOff');
  if (roChk) {
    roChk.onchange = (e) => {
      bill.autoRoundOff = Boolean(e.target.checked);
      rerender();
    };
  }

  document.getElementById('toggleMultiPay').onclick = () => {
    bill.useMultiplePayments = !bill.useMultiplePayments;
    if (bill.useMultiplePayments && !bill.payments.length) {
      const t = calcDraftTotals(bill);
      bill.payments = [{ method: bill.paymentMethod || 'Cash', account: 'Cash', amount: t.paid, reference: '' }];
    }
    rerender();
  };

  if (bill.useMultiplePayments) {
    document.querySelectorAll('[data-pay-method]').forEach((sel) => {
      sel.onchange = (e) => {
        const idx = Number(sel.dataset.payMethod);
        bill.payments[idx].method = e.target.value;
        bill.payments[idx].account = e.target.value === 'Cash' ? 'Cash' : 'Bank';
      };
    });
    document.querySelectorAll('[data-pay-amt]').forEach((inp) => {
      inp.oninput = (e) => {
        bill.payments[Number(inp.dataset.payAmt)].amount = Number(e.target.value || 0);
        rerender();
      };
    });
    document.querySelectorAll('[data-del-pay]').forEach((b) => {
      b.onclick = () => {
        bill.payments.splice(Number(b.dataset.delPay), 1);
        rerender();
      };
    });
    const addSplit = document.getElementById('addPaySplitBtn');
    if (addSplit) {
      addSplit.onclick = () => {
        bill.payments.push({ method: 'Bank', account: 'Bank', amount: 0, reference: '' });
        rerender();
      };
    }
  } else {
    const recInput = document.getElementById('billReceivedInput');
    if (recInput) {
      recInput.oninput = (e) => {
        bill.receivedTouched = true;
        bill.receivedAmount = Number(e.target.value || 0);
      };
      recInput.onblur = () => rerender();
    }
    const pmSel = document.getElementById('billPayMethod');
    if (pmSel) {
      pmSel.onchange = (e) => {
        bill.paymentMethod = e.target.value;
      };
    }
  }

  const stInp = document.getElementById('billStateInput');
  if (stInp) stInp.oninput = (e) => (bill.stateOfSupply = e.target.value);
  const notesInp = document.getElementById('billNotesInput');
  if (notesInp) notesInp.oninput = (e) => (bill.note = e.target.value);
  const termsInp = document.getElementById('billTermsInput');
  if (termsInp) termsInp.oninput = (e) => (bill.terms = e.target.value);

  const bindAttach = (id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.onchange = () => {
      const f = el.files[0];
      if (!f) return;
      if (f.size > 900000) {
        alert('Choose a file under 900 KB.');
        el.value = '';
        return;
      }
      const r = new FileReader();
      r.onload = () => {
        bill.attachments.push({ name: f.name, type: f.type, size: f.size, data: r.result });
        rerender();
      };
      r.readAsDataURL(f);
    };
  };
  bindAttach('billImgAttach');
  bindAttach('billDocAttach');
  document.querySelectorAll('[data-del-attach]').forEach((b) => {
    b.onclick = () => {
      bill.attachments.splice(Number(b.dataset.delAttach), 1);
      rerender();
    };
  });

  const submitBill = async (saveAndNew) => {
    if (billingSaving) return;
    if (!bill.items.length) {
      alert('Add at least one item before saving.');
      return;
    }
    const totals = calcDraftTotals(bill);
    if (totals.balanceDue > 0 && !bill.party && !['Sale Order', 'Purchase Order'].includes(bill.type)) {
      alert('Select a party for a credit or partial-payment bill.');
      return;
    }
    const paymentsPayload = bill.useMultiplePayments
      ? bill.payments.filter((p) => Number(p.amount) > 0)
      : totals.paid > 0
      ? [
          {
            method: bill.paymentMethod || 'Cash',
            account: bill.paymentMethod === 'Cash' ? 'Cash' : 'Bank',
            amount: totals.paid,
            reference: '',
          },
        ]
      : [];

    const payload = {
      type: bill.type,
      invoiceNo: bill.invoiceNo.trim(),
      date: bill.date,
      party: bill.party,
      customerPhone: bill.phone.trim(),
      customerAddress: (bill.customerAddress || '').trim(),
      customerGstin: (bill.customerGstin || '').trim(),
      items: bill.items,
      discountTotal: Number(bill.discountTotal || 0),
      autoRoundOff: Boolean(bill.autoRoundOff),
      receivedAmount: totals.paid,
      payments: paymentsPayload,
      paymentMethod: bill.paymentMethod,
      channel:
        totals.paid === 0
          ? 'Credit'
          : paymentsPayload.length > 1
          ? 'Multiple'
          : totals.balanceDue > 0
          ? 'Partial'
          : paymentsPayload[0]?.account || 'Cash',
      stateOfSupply: bill.stateOfSupply,
      note: bill.note,
      terms: bill.terms,
      attachments: bill.attachments,
      idempotencyKey: bill.editId ? undefined : bill.idempotencyKey,
    };

    billingSaving = true;
    const saveBtn = document.getElementById('billSaveBtn');
    const saveNewBtn = document.getElementById('billSaveNewBtn');
    if (saveBtn) saveBtn.disabled = true;
    if (saveNewBtn) saveNewBtn.disabled = true;
    try {
      const url = bill.editId
        ? '/api/transactions/' + encodeURIComponent(bill.editId)
        : '/api/transactions';
      const method = bill.editId ? 'PUT' : 'POST';
      const res = await api(url, { method, body: JSON.stringify(payload) });
      if (res && res.state) state = res.state;
      if (saveAndNew) {
        draftBill = newBillDraft(bill.type);
        draftBillInitialSig = billDraftSignature(draftBill);
        render();
      } else {
        const savedEntry = res?.entry || null;
        const wasSale = bill.type === 'Sale' && !bill.editId;
        const dest = bill.returnScreen && !['saleForm', 'purchaseForm', 'addLineItem'].includes(bill.returnScreen)
          ? bill.returnScreen
          : 'Transactions';
        draftBill = null;
        draftBillInitialSig = '';
        if (typeof popToScreen === 'function') {
          popToScreen(dest, dest);
        } else {
          go(dest);
        }
        if (wasSale && savedEntry) {
          openSaleSuccessPopup(savedEntry);
        }
      }
    } catch (err) {
      alert(err.message || 'Could not save bill.');
    } finally {
      billingSaving = false;
      if (saveBtn) saveBtn.disabled = false;
      if (saveNewBtn) saveNewBtn.disabled = false;
    }
  };

  document.getElementById('billSaveBtn').onclick = () => submitBill(false);
  document.getElementById('billSaveNewBtn').onclick = () => submitBill(true);
  document.getElementById('billMoreBtn').onclick = () => {
    const types = isPurchase
      ? ['Purchase', 'Purchase Order', 'Debit Note']
      : ['Sale', 'Sale Order', 'Credit Note'];
    openSheet(
      'Bill Options',
      '<div style="margin-bottom:8px;font-size:13px;color:var(--muted)">Transaction type</div>' +
        types
          .map(
            (t) =>
              '<button type="button" class="list-row" data-switch-bill="' +
              esc(t) +
              '">' +
              esc(t) +
              (bill.type === t ? ' ✓' : '') +
              '</button>'
          )
          .join('') +
        '<button type="button" class="list-row" id="sheetClearBill">Clear form</button>',
      () => {
        document.querySelectorAll('[data-switch-bill]').forEach((b) => {
          b.onclick = () => {
            bill.type = b.dataset.switchBill;
            if (!bill.editId) bill.invoiceNo = nextBillNumber(bill.type);
            closeSheet();
            render();
          };
        });
        document.getElementById('sheetClearBill').onclick = () => {
          draftBill = newBillDraft(bill.type);
          closeSheet();
          render();
        };
      }
    );
  };
}

function renderAddLineItemPage() {
  if (!draftBill) {
    go('Parties');
    return;
  }
  if (!draftLine) startAddLineItem(-1);
  const line = draftLine;
  const isPurchase = ['Purchase', 'Purchase Order', 'Debit Note'].includes(draftBill.type);
  const allowGst = isDraftGstAllowed(draftBill.type);
  const cfg = state.itemFieldConfig || { batch: true, serial: true, mrp: true, quality: true };
  const metrics = calcLineMetrics(line, allowGst);
  const accentBtn = isPurchase ? 'primary' : 'red';

  setHeader('back', line.editIndex >= 0 ? 'Edit Item' : 'Add Items to ' + draftBill.type, '');

  const q = String(line.searchText || '').trim();
  const activeProducts = state.products.filter((p) => !p.archived);
  const matchedProducts = q
    ? activeProducts.filter((p) => matchesItemQuery(p, q)).slice(0, 8)
    : activeProducts.slice(0, 8);

  panel.innerHTML =
    '<div class="form-page">' +
    '<div class="section-card">' +
    '<label>Item Name (search or type)<input id="liNameSearch" value="' +
    esc(line.searchText) +
    '" autocomplete="off"></label>' +
    '<div class="picker-list" id="liPickerList">' +
    (matchedProducts
      .map(
        (p) =>
          '<button type="button" class="picker-item" data-pick-prod="' +
          esc(p.id) +
          '"><span><b>' +
          esc(p.name) +
          '</b>' +
          (p.code ? ' <small class="muted">(' + esc(p.code) + ')</small>' : '') +
          '</span><span class="' +
          stockColorClass(p.qty) +
          '">' +
          qtyFmt(p.qty) +
          ' · ' +
          money(isPurchase ? p.cost : p.sale) +
          '</span></button>'
      )
      .join('') || '<div class="muted" style="padding:10px">No saved items match. You can still enter a rate below.</div>') +
    '</div>' +
    '</div>' +
    '<div class="section-card">' +
    '<div class="grid-2">' +
    '<label>Quantity<input id="liQty" type="number" min="1" step="1" value="' +
    esc(line.qty) +
    '"></label>' +
    '<label>Unit<select id="liUnit">' +
    ['Piece', 'Box', 'Pack', 'Kg', 'Meter', 'Set', 'Unit']
      .map(
        (u) =>
          '<option value="' + u + '"' + (line.unit === u ? ' selected' : '') + '>' + u + '</option>'
      )
      .join('') +
    '</select></label>' +
    '</div>' +
    '<div class="grid-2">' +
    '<label>Rate per Unit (₹)<input id="liRate" type="number" min="0" step="0.01" value="' +
    esc(line.rate) +
    '"></label>' +
    '<label>Discount (₹)<input id="liDiscount" type="number" min="0" step="0.01" value="' +
    esc(line.discount) +
    '"></label>' +
    '</div>' +
    '<div class="grid-2">' +
    '<label>Tax Option<select id="liTaxMode">' +
    ['Without Tax', 'With Tax']
      .map(
        (m) =>
          '<option value="' +
          m +
          '"' +
          (line.taxMode === m ? ' selected' : '') +
          '>' +
          m +
          '</option>'
      )
      .join('') +
    '</select></label>' +
    '<label>GST % (0, 5, 12, 18, 28 or custom)<input id="liTaxRate" type="number" min="0" max="100" step="0.01" value="' +
    esc(line.taxRate) +
    '"></label>' +
    '</div>' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;margin:-2px 0 8px">' +
    [0, 5, 12, 18, 28]
      .map(
        (r) =>
          '<button type="button" data-gst-preset="' +
          r +
          '" style="padding:4px 10px;border-radius:999px;font-size:12px;' +
          (Number(line.taxRate) === r ? 'background:var(--blue);color:#fff;border-color:var(--blue)' : '') +
          '">' +
          r +
          '%</button>'
      )
      .join('') +
    '</div>' +
    (!allowGst
      ? '<div class="muted" style="font-size:12px;margin-bottom:8px">Non-GST mode active: GST is 0% on Retail Invoices unless GST Registered + GSTIN is enabled in Invoice Settings.</div>'
      : '') +
    '<div class="grid-2">' +
    '<label>HSN / SAC Code<input id="liHsn" value="' +
    esc(line.hsn || '') +
    '"></label>' +
    '<label>Description<input id="liDesc" value="' +
    esc(line.description) +
    '"></label>' +
    '</div>' +
    '</div>' +
    (cfg.serial !== false || cfg.batch !== false || cfg.mrp !== false || cfg.quality !== false
      ? '<div class="section-card">' +
        '<h3>Mobile / Product Details</h3>' +
        (cfg.serial !== false
          ? '<div><label>Add Serial / IMEI Number</label>' +
            '<div style="display:flex;gap:8px"><input id="liSerialInput" style="flex:1"><button type="button" class="square-btn" id="liScanSerialBtn" aria-label="Scan IMEI or serial">' +
            ICONS.barcode +
            '</button><button type="button" id="liAddSerialBtn" class="primary">Add</button></div>' +
            '<div class="serial-chips" id="liSerialChips">' +
            (line.serialNumbers || [])
              .map(
                (s, i) =>
                  '<span class="serial-chip">' +
                  esc(s) +
                  ' <button type="button" data-del-serial="' +
                  i +
                  '">×</button></span>'
              )
              .join('') +
            '</div></div>'
          : '') +
        '<div class="grid-2" style="margin-top:8px">' +
        (cfg.batch !== false
          ? '<label>Batch Details<input id="liBatch" value="' + esc(line.batch) + '"></label>'
          : '') +
        (cfg.mrp !== false
          ? '<label>MRP (₹)<input id="liMrp" type="number" min="0" step="0.01" value="' +
            esc(line.mrp) +
            '"></label>'
          : '') +
        (cfg.quality !== false
          ? '<label>Quality Type<input id="liQuality" value="' + esc(line.quality) + '"></label>'
          : '') +
        '<label>Barcode<input id="liBarcode" value="' + esc(line.barcode) + '"></label>' +
        '</div></div>'
      : '') +
    '<div class="section-card">' +
    '<div class="line"><span>Subtotal</span><b id="liSubDisp">' +
    money(metrics.base) +
    '</b></div>' +
    '<div class="line" style="margin-top:4px"><span>GST / Tax</span><b id="liTaxDisp">' +
    money(metrics.taxAmount) +
    '</b></div>' +
    '<div class="line" style="margin-top:6px;font-size:16px"><b>Item Total</b><b id="liTotalDisp">' +
    money(metrics.total) +
    '</b></div>' +
    '</div></div>';

  fabHost.innerHTML =
    '<div class="fixed-form-bar">' +
    '<button type="button" class="grow" id="liSaveNewBtn">Save &amp; New</button>' +
    '<button type="button" class="grow ' +
    accentBtn +
    '" id="liSaveBtn">Save</button>' +
    '</div>';

  bindAddLineEvents(isPurchase);
}

function bindAddLineEvents(isPurchase) {
  const line = draftLine;
  const allowGst = isDraftGstAllowed(draftBill.type);
  const updateTotals = () => {
    const m = calcLineMetrics(line, allowGst);
    const baseEl = document.getElementById('liSubDisp');
    const taxEl = document.getElementById('liTaxDisp');
    const el = document.getElementById('liTotalDisp');
    if (baseEl) baseEl.textContent = money(m.base);
    if (taxEl) taxEl.textContent = money(m.taxAmount);
    if (el) el.textContent = money(m.total);
  };

  document.getElementById('liNameSearch').oninput = (e) => {
    line.searchText = e.target.value;
    line.name = e.target.value;
    const listEl = document.getElementById('liPickerList');
    const q = e.target.value.trim();
    const activeProducts = state.products.filter((p) => !p.archived);
    const hits = q ? activeProducts.filter((p) => matchesItemQuery(p, q)).slice(0, 8) : activeProducts.slice(0, 8);
    listEl.innerHTML =
      hits
        .map(
          (p) =>
            '<button type="button" class="picker-item" data-pick-prod="' +
            esc(p.id) +
            '"><span><b>' +
            esc(p.name) +
            '</b>' +
            (p.code ? ' <small class="muted">(' + esc(p.code) + ')</small>' : '') +
            '</span><span class="' +
            stockColorClass(p.qty) +
            '">' +
            qtyFmt(p.qty) +
            ' · ' +
            money(isPurchase ? p.cost : p.sale) +
            '</span></button>'
        )
        .join('') || '<div class="muted" style="padding:10px">No matching items.</div>';
    bindPickerClicks();
  };

  function bindPickerClicks() {
    document.querySelectorAll('[data-pick-prod]').forEach((b) => {
      b.onclick = () => {
        const p = state.products.find((x) => x.id === b.dataset.pickProd);
        if (!p) return;
        line.productId = p.id;
        line.name = p.name;
        line.searchText = p.name;
        line.hsn = p.hsn || '';
        line.unit = p.unit || 'Piece';
        line.rate = isPurchase ? Number(p.cost || 0) : Number(p.sale || 0);
        line.taxMode = p.basis === 'With tax' ? 'With Tax' : 'Without Tax';
        line.taxRate = Number(p.taxRate ?? 0);
        line.description = p.desc || '';
        line.batch = p.batch || '';
        line.mrp = Number(p.mrp || 0);
        line.quality = p.quality || '';
        line.barcode = p.code || '';
        if (p.serial && !(line.serialNumbers || []).includes(p.serial)) {
          line.serialNumbers = [p.serial];
        }
        render();
      };
    });
  }
  bindPickerClicks();

  document.getElementById('liQty').oninput = (e) => {
    line.qty = Math.max(1, parseInt(e.target.value || '1', 10) || 1);
    updateTotals();
  };
  document.getElementById('liUnit').onchange = (e) => (line.unit = e.target.value);
  document.getElementById('liRate').oninput = (e) => {
    line.rate = Number(e.target.value || 0);
    updateTotals();
  };
  document.getElementById('liDiscount').oninput = (e) => {
    line.discount = Number(e.target.value || 0);
    updateTotals();
  };
  document.getElementById('liTaxMode').onchange = (e) => {
    line.taxMode = e.target.value;
    updateTotals();
  };
  const taxRateInp = document.getElementById('liTaxRate');
  const syncTaxPresetStyles = () => {
    document.querySelectorAll('[data-gst-preset]').forEach((b) => {
      const active = Number(b.dataset.gstPreset) === Number(line.taxRate || 0);
      b.style.background = active ? 'var(--blue)' : '';
      b.style.color = active ? '#fff' : '';
      b.style.borderColor = active ? 'var(--blue)' : '';
    });
  };
  taxRateInp.oninput = (e) => {
    line.taxRate = Math.max(0, Math.min(100, Number(e.target.value || 0)));
    syncTaxPresetStyles();
    updateTotals();
  };
  document.querySelectorAll('[data-gst-preset]').forEach((b) => {
    b.onclick = () => {
      line.taxRate = Number(b.dataset.gstPreset || 0);
      taxRateInp.value = String(line.taxRate);
      syncTaxPresetStyles();
      updateTotals();
    };
  });
  const hsnInp = document.getElementById('liHsn');
  if (hsnInp) hsnInp.oninput = (e) => (line.hsn = e.target.value);
  document.getElementById('liDesc').oninput = (e) => (line.description = e.target.value);

  const addSerialVal = (raw) => {
    const val = String(raw || '').trim();
    if (!val) return;
    line.serialNumbers = line.serialNumbers || [];
    if (line.serialNumbers.some((s) => s.toLowerCase() === val.toLowerCase())) {
      alert('Duplicate IMEI / Serial number already added.');
      return;
    }
    line.serialNumbers.push(val);
    render();
  };
  const serInp = document.getElementById('liSerialInput');
  if (serInp) {
    serInp.onkeydown = (e) => {
      if (e.key === 'Enter' && serInp.value.trim()) {
        e.preventDefault();
        addSerialVal(serInp.value);
      }
    };
  }
  const addSerBtn = document.getElementById('liAddSerialBtn');
  if (addSerBtn) {
    addSerBtn.onclick = () => {
      const inp = document.getElementById('liSerialInput');
      addSerialVal(inp?.value);
    };
  }
  const scanSerBtn = document.getElementById('liScanSerialBtn');
  if (scanSerBtn && typeof openScannerModal === 'function') {
    scanSerBtn.onclick = () =>
      openScannerModal({
        mode: 'imei',
        onCode: (codeStr) => addSerialVal(codeStr),
      });
  }
  document.querySelectorAll('[data-del-serial]').forEach((b) => {
    b.onclick = () => {
      line.serialNumbers.splice(Number(b.dataset.delSerial), 1);
      render();
    };
  });

  const batchEl = document.getElementById('liBatch');
  if (batchEl) batchEl.oninput = (e) => (line.batch = e.target.value);
  const mrpEl = document.getElementById('liMrp');
  if (mrpEl) mrpEl.oninput = (e) => (line.mrp = Number(e.target.value || 0));
  const qualEl = document.getElementById('liQuality');
  if (qualEl) qualEl.oninput = (e) => (line.quality = e.target.value);
  const barEl = document.getElementById('liBarcode');
  if (barEl) barEl.oninput = (e) => (line.barcode = e.target.value);

  const commitLine = (addAnother) => {
    const cleanName = String(line.name || line.searchText || '').trim();
    if (!cleanName) {
      alert('Select or enter an item name.');
      return;
    }
    const m = calcLineMetrics(line, allowGst);
    const saved = {
      productId: line.productId || '',
      name: cleanName,
      hsn: String(line.hsn || '').trim(),
      qty: Math.max(1, Number(line.qty || 1)),
      unit: line.unit || 'Piece',
      rate: Math.max(0, Number(line.rate || 0)),
      taxMode: line.taxMode || 'Without Tax',
      taxRate: Number(line.taxRate || 0),
      taxAmount: m.taxAmount,
      discount: Math.max(0, Number(line.discount || 0)),
      total: m.total,
      description: line.description || '',
      serialNumbers: line.serialNumbers || [],
      batch: line.batch || '',
      mrp: Number(line.mrp || 0),
      quality: line.quality || '',
      barcode: line.barcode || '',
    };
    if (line.editIndex >= 0) {
      draftBill.items[line.editIndex] = saved;
    } else {
      draftBill.items.push(saved);
    }
    if (addAnother) {
      startAddLineItem(-1);
    } else {
      draftLine = null;
      draftLineInitialSig = '';
      const targetForm = isPurchase ? 'purchaseForm' : 'saleForm';
      if (typeof popToScreen === 'function') {
        popToScreen(targetForm, targetForm);
      } else {
        go(targetForm);
      }
    }
  };

  document.getElementById('liSaveBtn').onclick = () => commitLine(false);
  document.getElementById('liSaveNewBtn').onclick = () => commitLine(true);
}

function getInvoiceHeading(e) {
  const isSaleFamily = ['Sale', 'Sale Order', 'Credit Note'].includes(e.type);
  const showGst =
    isSaleFamily
      ? Boolean((e.gstRegistered === null ? Number(e.taxTotal || 0) > 0 : e.gstRegistered) && state.gstin)
      : Number(e.taxTotal || 0) > 0 || Boolean(e.gstRegistered && state.gstin);
  if (e.type === 'Sale') return { heading: showGst ? 'TAX INVOICE' : 'RETAIL INVOICE', showGst };
  if (e.type === 'Sale Order') return { heading: 'SALE ORDER', showGst };
  if (e.type === 'Credit Note') return { heading: showGst ? 'GST CREDIT NOTE' : 'CREDIT NOTE', showGst };
  if (e.type === 'Purchase') return { heading: 'PURCHASE BILL', showGst };
  if (e.type === 'Purchase Order') return { heading: 'PURCHASE ORDER', showGst };
  if (e.type === 'Debit Note') return { heading: showGst ? 'GST DEBIT NOTE' : 'DEBIT NOTE', showGst };
  return { heading: String(e.type || 'INVOICE').toUpperCase(), showGst };
}

function printTransaction(e) {
  const party = state.parties.find((p) => p.id === e.party);
  const custPhone = e.customerPhone || party?.phone || '';
  const custAddress = e.customerAddress || party?.address || '';
  const custGstin = e.customerGstin || party?.gstin || '';
  const items = Array.isArray(e.items) && e.items.length ? e.items : [];
  const { heading, showGst } = getInvoiceHeading(e);
  const logoSrc = state.shopLogo || '/assets/bismillah-logo.jpg';
  const printArea = document.getElementById('printArea');
  if (!printArea) return;

  printArea.innerHTML =
    '<div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0d84e8;padding-bottom:10px">' +
    '<div style="display:flex;gap:12px;align-items:flex-start">' +
    '<img src="' +
    esc(logoSrc) +
    '" alt="Shop Logo" style="width:60px;height:60px;object-fit:contain;border-radius:6px">' +
    '<div><h2 style="margin:0">' +
    esc(state.shop) +
    '</h2>' +
    (state.shopAddress ? '<div>' + esc(state.shopAddress) + '</div>' : '') +
    (state.phone ? '<div>Contact: ' + esc(state.phone) + '</div>' : '') +
    (state.websiteUrl ? '<div>Web: ' + esc(state.websiteUrl) + '</div>' : '') +
    (state.email ? '<div>Email: ' + esc(state.email) + '</div>' : '') +
    (showGst && state.gstin ? '<div><b>GSTIN: ' + esc(state.gstin) + '</b></div>' : '') +
    '</div></div>' +
    '<div style="text-align:right"><b style="color:#0d84e8;font-size:16px">' +
    esc(heading) +
    '</b><div>No: ' +
    esc(e.invoiceNo || e.id.slice(0, 8).toUpperCase()) +
    '</div><div>Date: ' +
    esc(shortDate(e.date)) +
    (e.entryTime ? ' ' + esc(e.entryTime) : '') +
    '</div>' +
    (e.stateOfSupply ? '<div>Place of Supply: ' + esc(e.stateOfSupply) + '</div>' : '') +
    '</div></div>' +
    '<div style="margin:12px 0"><b>Customer:</b> ' +
    esc(party?.name || 'Walk-in Customer') +
    (custPhone ? ' · Mobile: ' + esc(custPhone) : '') +
    (custAddress ? '<div style="font-size:12px">Address: ' + esc(custAddress) + '</div>' : '') +
    (custGstin ? '<div style="font-size:12px"><b>Customer GSTIN:</b> ' + esc(custGstin) + '</div>' : '') +
    '</div>' +
    (items.length
      ? '<table><thead><tr><th>#</th><th>Item &amp; Details</th>' +
        (showGst ? '<th>HSN</th>' : '') +
        '<th class="num">Qty</th><th class="num">Rate</th><th class="num">Disc</th>' +
        (showGst ? '<th class="num">Taxable</th><th class="num">GST %</th><th class="num">GST Amt</th>' : '') +
        '<th class="num">Amount</th></tr></thead><tbody>' +
        items
          .map(
            (it, idx) =>
              '<tr><td>' +
              (idx + 1) +
              '</td><td><b>' +
              esc(it.name) +
              '</b>' +
              (it.description ? '<br><small>' + esc(it.description) + '</small>' : '') +
              (it.serialNumbers?.length ? '<br><small>IMEI/SN: ' + esc(it.serialNumbers.join(', ')) + '</small>' : '') +
              '</td>' +
              (showGst ? '<td>' + esc(it.hsn || '—') + '</td>' : '') +
              '<td class="num">' +
              it.qty +
              ' ' +
              esc(it.unit || 'Piece') +
              '</td><td class="num">' +
              money(it.rate) +
              '</td><td class="num">' +
              money(it.discount || 0) +
              '</td>' +
              (showGst
                ? '<td class="num">' +
                  money(it.taxableAmount ?? Number(it.total || 0) - Number(it.taxAmount || 0)) +
                  '</td><td class="num">' +
                  Number(it.taxRate || 0) +
                  '%</td><td class="num">' +
                  money(it.taxAmount || 0) +
                  '</td>'
                : '') +
              '<td class="num">' +
              money(it.total) +
              '</td></tr>'
          )
          .join('') +
        '</tbody></table>'
      : '<p>' + esc(e.note) + '</p>') +
    '<div style="margin-top:12px;text-align:right">' +
    '<div>Subtotal: <b>' +
    money(e.subtotal ?? e.amount) +
    '</b></div>' +
    (Number(e.discountTotal || 0) > 0 ? '<div>Discount: <b>-' + money(e.discountTotal) + '</b></div>' : '') +
    (showGst
      ? '<div>Taxable: <b>' +
        money(e.taxableTotal ?? 0) +
        '</b></div><div>GST Total: <b>' +
        money(e.taxTotal || 0) +
        '</b></div>'
      : '') +
    (Number(e.roundOff || 0) !== 0
      ? '<div>Round Off: <b>' + (e.roundOff > 0 ? '+' : '') + money(e.roundOff) + '</b></div>'
      : '') +
    '<div style="font-size:16px;margin-top:4px">Grand Total: <b>' +
    money(e.amount) +
    '</b></div>' +
    '<div>Amount Received: <b>' +
    money(e.receivedAmount ?? (e.channel === 'Credit' ? 0 : e.amount)) +
    '</b></div>' +
    '<div>Balance Due: <b>' +
    money(e.balanceDue ?? 0) +
    '</b></div>' +
    '<div>Payment Method: <b>' +
    esc(e.paymentType || e.channel || 'Cash') +
    '</b></div></div>' +
    (state.warrantyInfo
      ? '<div style="margin-top:12px;font-size:12px"><b>Warranty:</b> ' + esc(state.warrantyInfo) + '</div>'
      : '') +
    (e.terms || state.invoiceTerms
      ? '<div style="margin-top:8px;font-size:12px"><b>Terms &amp; Conditions:</b> ' +
        esc(e.terms || state.invoiceTerms) +
        '</div>'
      : '') +
    '<div style="margin-top:18px;text-align:right;font-size:12px">For ' +
    esc(state.shop) +
    '<div style="margin-top:22px;font-weight:700">' +
    esc(state.signatureText || 'Authorised Signatory') +
    '</div></div>' +
    '<div style="margin-top:14px;text-align:center;font-weight:700">' +
    esc(state.invoiceThankYou || 'Thank you for shopping with Bismillah Mobiles!') +
    '</div>' +
    (state.websiteUrl
      ? '<div style="margin-top:4px;text-align:center;font-size:12px">Visit our website: ' +
        esc(state.websiteUrl) +
        '</div>'
      : '') +
    '<div style="margin-top:4px;text-align:center;font-size:11px;color:#64748b">This is a computer-generated invoice.</div>';

  if (typeof window.print === 'function') window.print();
}

function getEntryCustomerPhone(e) {
  const party = state.parties.find((p) => p.id === e.party);
  return String(e.customerPhone || party?.phone || '').trim();
}

function formatWhatsAppDigits(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return '91' + digits;
  if (digits.length === 11 && digits.startsWith('0')) return '91' + digits.slice(1);
  return digits;
}

function formatInvoicePdfFilename(e) {
  const raw = String(e?.invoiceNo || e?.id?.slice(0, 8) || 'invoice').trim();
  const stripped = raw.replace(/^inv[-_/\s]*/i, '');
  const cleanNum = (stripped || raw).replace(/[^A-Za-z0-9_-]/g, '-').replace(/^-+|-+$/g, '');
  return `Bismillah-Mobiles-INV-${cleanNum || '0000'}.pdf`;
}

function buildWhatsAppChatUrl(e) {
  const digits = formatWhatsAppDigits(getEntryCustomerPhone(e));
  if (!digits) return '';
  return `https://wa.me/${digits}`;
}

function openCustomerWhatsAppChat(e) {
  const url = buildWhatsAppChatUrl(e);
  if (!url) {
    alert('No customer mobile number is saved for this invoice. Add a phone number to open WhatsApp chat.');
    return false;
  }
  if (typeof window.open === 'function') {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
  return true;
}

const preparedPdfCache = new Map();
const pendingPdfRequests = new Map();

function pdfCacheKey(e) {
  return [e?.id || '', e?.invoiceNo || '', Number(e?.amount || 0), Number(e?.receivedAmount || 0)].join('|');
}

async function fetchInvoicePdfBlob(entryId) {
  const res = await fetch('/api/invoices/' + encodeURIComponent(entryId) + '/pdf?download=1', {
    credentials: 'same-origin',
  });
  if (res.status === 401 && typeof window.onAuthExpired === 'function') {
    window.onAuthExpired();
  }
  if (!res.ok) {
    throw new Error('Could not generate PDF invoice.');
  }
  return res.blob();
}

function prepareInvoicePdfFile(e) {
  const key = pdfCacheKey(e);
  const cached = preparedPdfCache.get(key);
  if (cached) return Promise.resolve(cached);
  if (pendingPdfRequests.has(key)) return pendingPdfRequests.get(key);

  const filename = formatInvoicePdfFilename(e);
  const promise = fetchInvoicePdfBlob(e.id)
    .then((blob) => {
      const pdfBlob =
        blob && blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' });
      const file =
        typeof File === 'function' ? new File([pdfBlob], filename, { type: 'application/pdf' }) : null;
      const entry = { blob: pdfBlob, file, filename };
      if (preparedPdfCache.size > 15) {
        const firstKey = preparedPdfCache.keys().next().value;
        if (firstKey) preparedPdfCache.delete(firstKey);
      }
      preparedPdfCache.set(key, entry);
      pendingPdfRequests.delete(key);
      return entry;
    })
    .catch((err) => {
      pendingPdfRequests.delete(key);
      throw err;
    });

  pendingPdfRequests.set(key, promise);
  return promise;
}

async function downloadInvoicePdf(e) {
  const prepared = await prepareInvoicePdfFile(e);
  download(prepared.filename, prepared.blob, 'application/pdf');
  return prepared;
}

function openWhatsAppManualFallbackModal(e, filename) {
  const custPhone = getEntryCustomerPhone(e);
  openForm(
    'Attach PDF in WhatsApp',
    '<div style="font-size:13.5px;line-height:1.5">' +
      '<p style="margin-top:0">Your browser cannot attach PDF files directly through native share, so the invoice PDF has been downloaded to your device:</p>' +
      '<div class="card" style="padding:10px;margin-bottom:10px;font-weight:700;word-break:break-all">' +
      esc(filename) +
      '</div>' +
      '<ol style="padding-left:18px;margin:8px 0">' +
      '<li>Tap <b>Open Customer Chat</b> below (or open WhatsApp).</li>' +
      '<li>Tap the attachment clip icon and select <b>Document</b>.</li>' +
      '<li>Pick <b>' +
      esc(filename) +
      '</b> from your Downloads folder and tap Send.</li>' +
      '</ol>' +
      (custPhone
        ? '<button type="button" id="waManualChatBtn" style="width:100%;background:#169c51;color:#fff;border-color:transparent;margin-top:6px">Open Customer Chat (' +
          esc(custPhone) +
          ')</button>'
        : '<div class="muted" style="margin-top:6px">No customer mobile number is saved on this invoice. Open WhatsApp manually and select your customer.</div>') +
      '</div>',
    null,
    { infoOnly: true }
  );
  const btn = document.getElementById('waManualChatBtn');
  if (btn) btn.onclick = () => openCustomerWhatsAppChat(e);
}

async function shareInvoiceViaWhatsApp(e) {
  const invNo = e.invoiceNo || e.id.slice(0, 8).toUpperCase();
  const key = pdfCacheKey(e);
  // Use pre-prepared File synchronously when cached to preserve transient user gesture
  const prepared = preparedPdfCache.get(key) || (await prepareInvoicePdfFile(e));
  const { blob, file, filename } = prepared;

  if (
    file &&
    typeof File === 'function' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.canShare === 'function' &&
    typeof navigator.share === 'function'
  ) {
    let canShareFiles = false;
    try {
      canShareFiles = Boolean(navigator.canShare({ files: [file] }));
    } catch {
      canShareFiles = false;
    }
    if (canShareFiles) {
      try {
        await navigator.share({
          files: [file],
          title: `${state.shop} - Invoice ${invNo}`,
        });
        return { method: 'native-file-share', filename };
      } catch (err) {
        if (err && err.name === 'AbortError') return { method: 'cancelled', filename };
      }
    }
  }

  // Unsupported browser or desktop fallback: download actual PDF & guide manual WhatsApp attachment
  download(filename, blob, 'application/pdf');
  openWhatsAppManualFallbackModal(e, filename);
  return { method: 'download-manual-attach', filename };
}

function previewInvoiceModal(e, opts = {}) {
  prepareInvoicePdfFile(e).catch(() => {});
  const party = state.parties.find((p) => p.id === e.party);
  const custPhone = getEntryCustomerPhone(e);
  const custAddress = e.customerAddress || party?.address || '';
  const custGstin = e.customerGstin || party?.gstin || '';
  const invNo = e.invoiceNo || e.id.slice(0, 8).toUpperCase();
  const items = Array.isArray(e.items) && e.items.length ? e.items : [];
  const paid = e.receivedAmount ?? (e.channel === 'Credit' ? 0 : e.amount);
  const bal = e.balanceDue ?? 0;
  const { heading, showGst } = getInvoiceHeading(e);
  const logoSrc = state.shopLogo || '/assets/bismillah-logo.jpg';

  openForm(
    'Invoice Preview · #' + esc(invNo),
    '<div style="border:1px solid #dce4ee;border-radius:10px;padding:12px;background:#fff;font-size:13px">' +
      '<div class="line" style="align-items:flex-start;gap:10px">' +
      '<div style="display:flex;gap:8px;align-items:flex-start">' +
      '<img src="' +
      esc(logoSrc) +
      '" alt="Shop Logo" style="width:44px;height:44px;object-fit:contain;border-radius:6px">' +
      '<div><b style="font-size:14.5px">' +
      esc(state.shop) +
      '</b>' +
      (state.shopAddress ? '<div class="muted">' + esc(state.shopAddress) + '</div>' : '') +
      (state.phone ? '<div class="muted">Contact: ' + esc(state.phone) + '</div>' : '') +
      (state.websiteUrl ? '<div style="color:var(--blue)">' + esc(state.websiteUrl) + '</div>' : '') +
      (showGst && state.gstin ? '<div style="font-weight:700">GSTIN: ' + esc(state.gstin) + '</div>' : '') +
      '</div></div>' +
      '<div style="text-align:right"><b style="color:var(--blue)">' +
      esc(heading) +
      '</b><div><b>' +
      esc(invNo) +
      '</b></div><div class="muted">' +
      esc(shortDate(e.date)) +
      (e.entryTime ? ' · ' + esc(e.entryTime) : '') +
      '</div></div></div>' +
      '<hr style="border:0;border-top:1px solid #eef2f6;margin:10px 0">' +
      '<div><b>Customer:</b> ' +
      esc(party?.name || 'Walk-in Customer') +
      (custPhone ? ' (' + esc(custPhone) + ')' : '') +
      (custAddress ? '<div class="muted">' + esc(custAddress) + '</div>' : '') +
      (custGstin ? '<div><b>Customer GSTIN:</b> ' + esc(custGstin) + '</div>' : '') +
      (e.stateOfSupply ? '<div class="muted">Place of Supply: ' + esc(e.stateOfSupply) + '</div>' : '') +
      '</div>' +
      '<div style="margin-top:8px">' +
      (items.length
        ? items
            .map(
              (it) =>
                '<div class="line" style="padding:5px 0;border-bottom:1px solid #f4f7fb;align-items:flex-start"><span><b>' +
                esc(it.name) +
                '</b> × ' +
                it.qty +
                ' ' +
                esc(it.unit || 'Pcs') +
                (it.hsn ? ' <small class="muted">(HSN: ' + esc(it.hsn) + ')</small>' : '') +
                (showGst && Number(it.taxRate || 0) > 0
                  ? ' <small class="muted">[GST ' + Number(it.taxRate) + '%: ' + money(it.taxAmount || 0) + ']</small>'
                  : '') +
                (it.description ? '<br><small class="muted">' + esc(it.description) + '</small>' : '') +
                (it.serialNumbers?.length
                  ? '<br><small class="muted">IMEI/SN: ' + esc(it.serialNumbers.join(', ')) + '</small>'
                  : '') +
                '</span><b>' +
                money(it.total) +
                '</b></div>'
            )
            .join('')
        : '<div class="muted">' + esc(e.note || e.type) + '</div>') +
      '</div>' +
      '<div style="margin-top:10px;text-align:right">' +
      '<div>Subtotal: ' +
      money(e.subtotal ?? e.amount) +
      (Number(e.discountTotal || 0) > 0 ? ' · Discount: -' + money(e.discountTotal) : '') +
      '</div>' +
      (showGst
        ? '<div class="muted">Taxable: ' +
          money(e.taxableTotal ?? 0) +
          ' · GST: ' +
          money(e.taxTotal || 0) +
          '</div>'
        : '') +
      (Number(e.roundOff || 0) !== 0
        ? '<div class="muted">Round Off: ' + (e.roundOff > 0 ? '+' : '') + money(e.roundOff) + '</div>'
        : '') +
      '<div style="font-size:15px;margin-top:4px"><b>Total: ' +
      money(e.amount) +
      '</b></div>' +
      '<div>Paid: <span class="green">' +
      money(paid) +
      '</span> · Balance: <span class="' +
      (bal > 0 ? 'danger' : 'green') +
      '">' +
      money(bal) +
      '</span></div>' +
      '<div class="muted">Payment: ' +
      esc(e.paymentType || e.channel || 'Cash') +
      '</div></div>' +
      (state.warrantyInfo
        ? '<div class="muted" style="margin-top:6px;font-size:11.5px"><b>Warranty:</b> ' +
          esc(state.warrantyInfo) +
          '</div>'
        : '') +
      (e.terms || state.invoiceTerms
        ? '<div class="muted" style="margin-top:6px;font-size:11.5px"><b>Terms:</b> ' +
          esc(e.terms || state.invoiceTerms) +
          '</div>'
        : '') +
      '<div style="margin-top:8px;text-align:center;color:var(--blue);font-weight:600">' +
      esc(state.invoiceThankYou || 'Thank you for shopping with Bismillah Mobiles!') +
      '</div></div>' +
      '<div class="btn-row" style="margin-bottom:0">' +
      '<button type="button" class="primary" id="pvDlPdfBtn">Download PDF</button>' +
      '<button type="button" style="background:#169c51;color:#fff;border-color:transparent" id="pvWaShareBtn">Share PDF via WhatsApp</button>' +
      '<button type="button" id="pvPrintBtn">Print Invoice</button>' +
      '</div>',
    null,
    {
      infoOnly: true,
      closeLabel: typeof opts.onBack === 'function' ? 'Back' : 'Close',
      onBack: typeof opts.onBack === 'function' ? opts.onBack : null,
    }
  );

  document.getElementById('pvDlPdfBtn').onclick = () =>
    downloadInvoicePdf(e).catch((err) => alert(err.message));
  document.getElementById('pvWaShareBtn').onclick = () =>
    shareInvoiceViaWhatsApp(e).catch((err) => alert(err.message));
  document.getElementById('pvPrintBtn').onclick = () => printTransaction(e);
}

function openSaleSuccessPopup(e) {
  prepareInvoicePdfFile(e).catch(() => {});
  const party = state.parties.find((p) => p.id === e.party);
  const custName = party?.name || 'Walk-in Customer';
  const custPhone = getEntryCustomerPhone(e);
  const invNo = e.invoiceNo || e.id.slice(0, 8).toUpperCase();

  openForm(
    'Sale Successful',
    '<div style="text-align:center;margin-bottom:12px">' +
      '<div style="display:inline-flex;align-items:center;justify-content:center;width:46px;height:46px;border-radius:50%;background:#e2f6ef;color:#0c9b6e;font-size:22px;font-weight:800">✓</div>' +
      '<div style="margin-top:6px;font-weight:700;font-size:16px">Invoice #' +
      esc(invNo) +
      '</div>' +
      '</div>' +
      '<div class="card" style="margin-bottom:12px">' +
      '<div class="line"><span>Customer</span><b>' +
      esc(custName) +
      '</b></div>' +
      '<div class="line" style="margin-top:6px"><span>Mobile</span><b>' +
      esc(custPhone || 'Not provided') +
      '</b></div>' +
      '<div class="line" style="margin-top:6px"><span>Total Amount</span><b style="font-size:16px">' +
      money(e.amount) +
      '</b></div>' +
      '<div class="line" style="margin-top:6px"><span>Paid / Balance Due</span><b>' +
      money(e.receivedAmount ?? 0) +
      ' / <span class="' +
      ((e.balanceDue ?? 0) > 0 ? 'danger' : 'green') +
      '">' +
      money(e.balanceDue ?? 0) +
      '</span></b></div>' +
      '</div>' +
      '<div class="btn-row" style="flex-direction:column;gap:8px;margin:0">' +
      '<button type="button" id="ssPreviewBtn" style="width:100%">Preview Invoice</button>' +
      '<button type="button" id="ssPdfBtn" class="primary" style="width:100%">Download PDF</button>' +
      '<button type="button" id="ssWaBtn" style="width:100%;background:#169c51;color:#fff;border-color:transparent">Share PDF via WhatsApp</button>' +
      (custPhone
        ? '<button type="button" id="ssChatBtn" style="width:100%">Open Customer Chat</button>'
        : '') +
      '<button type="button" id="ssPrintBtn" style="width:100%">Print Invoice</button>' +
      '</div>',
    null,
    { infoOnly: true, closeLabel: 'Done' }
  );

  // Replace default Close label with Done
  const closeBtn = document.querySelector('#modalActions button');
  if (closeBtn) closeBtn.textContent = 'Done';

  document.getElementById('ssPreviewBtn').onclick = () =>
    previewInvoiceModal(e, { onBack: () => openSaleSuccessPopup(e) });
  document.getElementById('ssPdfBtn').onclick = () =>
    downloadInvoicePdf(e).catch((err) => alert(err.message));
  document.getElementById('ssWaBtn').onclick = () =>
    shareInvoiceViaWhatsApp(e).catch((err) => alert(err.message));
  const chatBtn = document.getElementById('ssChatBtn');
  if (chatBtn) chatBtn.onclick = () => openCustomerWhatsAppChat(e);
  document.getElementById('ssPrintBtn').onclick = () => printTransaction(e);
}

async function shareTransaction(e) {
  prepareInvoicePdfFile(e).catch(() => {});
  const custPhone = getEntryCustomerPhone(e);
  openSheet(
    'Share Invoice · #' + (e.invoiceNo || e.id.slice(0, 8).toUpperCase()),
    '<button type="button" class="list-row" id="shWaPdf">Share PDF via WhatsApp</button>' +
      (custPhone
        ? '<button type="button" class="list-row" id="shWaChat">Open Customer Chat (WhatsApp)</button>'
        : '') +
      '<button type="button" class="list-row" id="shDlPdf">Download PDF Invoice</button>' +
      '<button type="button" class="list-row" id="shPreview">Preview Invoice</button>',
    () => {
      document.getElementById('shWaPdf').onclick = () => {
        closeSheet();
        shareInvoiceViaWhatsApp(e).catch((err) => alert(err.message));
      };
      const chatBtn = document.getElementById('shWaChat');
      if (chatBtn) {
        chatBtn.onclick = () => {
          closeSheet();
          openCustomerWhatsAppChat(e);
        };
      }
      document.getElementById('shDlPdf').onclick = () => {
        closeSheet();
        downloadInvoicePdf(e).catch((err) => alert(err.message));
      };
      document.getElementById('shPreview').onclick = () => {
        closeSheet();
        previewInvoiceModal(e);
      };
    }
  );
}

function exportExcelCsv(filename, rowsList) {
  const content = '\uFEFF' + csv(rowsList);
  download(filename, content, 'text/csv;charset=utf-8');
}
