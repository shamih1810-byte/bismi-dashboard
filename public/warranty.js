// Warranty Management, Claims & IMEI/Serial Tracking UI

let warrantyDashState = { status: 'idle', error: '', data: null };
let warrantySubTab = 'Warranties'; // 'Warranties' | 'Claims' | 'Serialized'
let warrantyStatusFilter = 'all'; // 'all' | 'active' | 'expiring_soon' | 'expired' | 'claimed'
let warrantySearchText = '';

const CLAIM_STATUS_LIST = [
  'Pending',
  'Under Inspection',
  'Sent to Service Centre',
  'Repaired',
  'Replaced',
  'Rejected',
  'Completed',
];

function warrantyStatusBadge(status) {
  const s = String(status || 'Active');
  const cls =
    s === 'Active' || s === 'Repaired' || s === 'Completed'
      ? 'st-active'
      : s === 'Expiring Soon' || s === 'Pending' || s === 'Under Inspection'
      ? 'st-soon'
      : s === 'Sent to Service Centre' || s === 'Replaced' || s === 'Available'
      ? 'st-sent'
      : 'st-expired';
  return '<span class="status-pill ' + cls + '">' + esc(s) + '</span>';
}

async function fetchWarrantyDashboard(force = false) {
  if (!force && warrantyDashState.status === 'loading') return;
  warrantyDashState = { ...warrantyDashState, status: 'loading', error: '' };
  render();
  try {
    const data = await api('/api/warranties');
    warrantyDashState = { status: 'ready', error: '', data };
  } catch (err) {
    warrantyDashState = {
      status: 'error',
      error: err.message || 'Could not load warranty records.',
      data: warrantyDashState.data,
    };
  }
  render();
}

async function sharePdfDocumentViaWhatsApp(urlPath, filename, titleText) {
  const res = await fetch(urlPath + '?download=1', { credentials: 'same-origin' });
  if (!res.ok) throw new Error('Could not generate PDF document.');
  const rawBlob = await res.blob();
  const pdfBlob =
    rawBlob.type === 'application/pdf' ? rawBlob : new Blob([rawBlob], { type: 'application/pdf' });

  if (
    typeof File === 'function' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.canShare === 'function' &&
    typeof navigator.share === 'function'
  ) {
    const file = new File([pdfBlob], filename, { type: 'application/pdf' });
    let canShare = false;
    try {
      canShare = Boolean(navigator.canShare({ files: [file] }));
    } catch {
      canShare = false;
    }
    if (canShare) {
      try {
        await navigator.share({ files: [file], title: titleText });
        return { method: 'native-file-share', filename };
      } catch (err) {
        if (err && err.name === 'AbortError') return { method: 'cancelled', filename };
      }
    }
  }
  download(filename, pdfBlob, 'application/pdf');
  openForm(
    'Attach PDF in WhatsApp',
    '<p style="margin-top:0">PDF downloaded as <b>' +
      esc(filename) +
      '</b>. Open WhatsApp, pick your customer chat, tap Attach → Document, and select the downloaded PDF.</p>',
    null,
    { infoOnly: true }
  );
  return { method: 'download-manual-attach', filename };
}

function openEditWarrantyDatesModal(w) {
  openForm(
    'Edit Warranty Dates · ' + esc(w.certificateNo || w.productName),
    '<div class="muted" style="margin-bottom:8px">Product: <b>' +
      esc(w.productName) +
      '</b>' +
      (w.imei1 || w.serialNumber ? ' · IMEI/SL: ' + esc(w.imei1 || w.serialNumber) : '') +
      '</div>' +
      input('Start date', 'startDate', w.startDate, 'type="date" required') +
      '<div class="grid-2">' +
      input('Duration', 'warrantyDuration', w.warrantyDuration, 'type="number" min="0" step="1"') +
      opt('Unit', 'warrantyUnit', ['Months', 'Days', 'Years'].map((u) => [u, u])) +
      '</div>' +
      input('Manual Expiry Date (optional override)', 'expiryDate', w.expiryDate, 'type="date"') +
      opt('Warranty Type', 'warrantyType', ['Manufacturer', 'Shop', 'Extended Warranty'].map((t) => [t, t])) +
      input('Warranty Provider', 'warrantyProvider', w.warrantyProvider || '') +
      input('Reason for manual correction', 'reason', '', 'required'),
    async (d) => {
      await api('/api/warranties/' + encodeURIComponent(w.id), {
        method: 'PUT',
        body: JSON.stringify({
          startDate: d.startDate,
          warrantyDuration: Number(d.warrantyDuration || 0),
          warrantyUnit: d.warrantyUnit,
          expiryDate: d.expiryDate,
          warrantyType: d.warrantyType,
          warrantyProvider: d.warrantyProvider,
          reason: d.reason,
        }),
      });
      await refreshState();
      await fetchWarrantyDashboard(true);
    },
    { btnClass: 'primary', saveLabel: 'Update Warranty' }
  );
  if (form.elements.warrantyUnit) form.elements.warrantyUnit.value = w.warrantyUnit || 'Months';
  if (form.elements.warrantyType) form.elements.warrantyType.value = w.warrantyType || 'Manufacturer';
}

function openRegisterClaimModal(w) {
  openForm(
    'Register Warranty Claim',
    '<div class="card" style="margin-bottom:10px">' +
      '<div><b>' +
      esc(w.productName) +
      '</b> (' +
      esc(w.certificateNo) +
      ')</div>' +
      '<small class="muted">Customer: ' +
      esc(w.customerName) +
      (w.customerPhone ? ' · ' + esc(w.customerPhone) : '') +
      '</small>' +
      (w.imei1 || w.serialNumber
        ? '<br><small class="muted">IMEI / SL: ' + esc(w.imei1 || w.serialNumber) + '</small>'
        : '') +
      '</div>' +
      input('Reported issue', 'reportedIssue', '', 'required') +
      '<div class="grid-2">' +
      input('Claim date', 'claimDate', today(), 'type="date" required') +
      input('Expected completion date', 'expectedCompletionDate', '', 'type="date"') +
      '</div>' +
      input('Service centre / Supplier', 'serviceCentre', w.warrantyProvider || '') +
      '<div class="grid-2">' +
      input('Service cost (₹)', 'serviceCost', '0', 'type="number" min="0" step="0.01"') +
      opt('Claim status', 'status', CLAIM_STATUS_LIST.map((s) => [s, s])) +
      '</div>' +
      input('Repair notes', 'repairNotes', '') +
      input('Replacement details', 'replacementDetails', ''),
    async (d) => {
      await api('/api/warranty-claims', {
        method: 'POST',
        body: JSON.stringify({
          warrantyId: w.id,
          reportedIssue: d.reportedIssue,
          claimDate: d.claimDate,
          expectedCompletionDate: d.expectedCompletionDate,
          serviceCentre: d.serviceCentre,
          serviceCost: Number(d.serviceCost || 0),
          status: d.status,
          repairNotes: d.repairNotes,
          replacementDetails: d.replacementDetails,
        }),
      });
      warrantySubTab = 'Claims';
      await refreshState();
      await fetchWarrantyDashboard(true);
    },
    { btnClass: 'primary', saveLabel: 'Register Claim' }
  );
}

function openUpdateClaimModal(cl) {
  const histHtml = Array.isArray(cl.history) && cl.history.length
    ? '<div class="notice" style="max-height:130px;overflow-y:auto"><b>Claim History</b>' +
      cl.history
        .map(
          (h) =>
            '<div style="font-size:12px;margin-top:4px">• ' +
            esc(String(h.at || '').slice(0, 10)) +
            ' <b>[' +
            esc(h.status) +
            ']</b> ' +
            esc(h.note || '') +
            '</div>'
        )
        .join('') +
      '</div>'
    : '';
  openForm(
    'Update Claim · ' + esc(cl.claimNo),
    histHtml +
      opt('Claim status', 'status', CLAIM_STATUS_LIST.map((s) => [s, s])) +
      input('Service centre / Supplier', 'serviceCentre', cl.serviceCentre || '') +
      '<div class="grid-2">' +
      input('Expected completion', 'expectedCompletionDate', cl.expectedCompletionDate || '', 'type="date"') +
      input('Service cost (₹)', 'serviceCost', cl.serviceCost || 0, 'type="number" min="0" step="0.01"') +
      '</div>' +
      input('Repair notes', 'repairNotes', cl.repairNotes || '') +
      input('Replacement details', 'replacementDetails', cl.replacementDetails || '') +
      input('Status update note', 'statusNote', ''),
    async (d) => {
      await api('/api/warranty-claims/' + encodeURIComponent(cl.id), {
        method: 'PUT',
        body: JSON.stringify({
          status: d.status,
          serviceCentre: d.serviceCentre,
          expectedCompletionDate: d.expectedCompletionDate,
          serviceCost: Number(d.serviceCost || 0),
          repairNotes: d.repairNotes,
          replacementDetails: d.replacementDetails,
          statusNote: d.statusNote,
        }),
      });
      await refreshState();
      await fetchWarrantyDashboard(true);
    },
    { btnClass: 'primary', saveLabel: 'Update Claim' }
  );
  if (form.elements.status) form.elements.status.value = cl.status || 'Pending';
}

function openSerializedUnitModal(existing = null) {
  openForm(
    existing ? 'Edit IMEI / Serial Unit' : 'Register Serialized Unit',
    '<label>Product<select name="productId">' +
      '<option value="">Select Product</option>' +
      state.products
        .map(
          (p) =>
            '<option value="' +
            esc(p.id) +
            '"' +
            (existing?.productId === p.id ? ' selected' : '') +
            '>' +
            esc(p.name) +
            '</option>'
        )
        .join('') +
      '</select></label>' +
      '<div style="display:flex;gap:8px;align-items:end">' +
      '<div style="flex:1">' +
      input('IMEI 1', 'imei1', existing?.imei1 || '', 'id="serImei1Input"') +
      '</div>' +
      '<button type="button" class="square-btn" id="scanSerImei1Btn" aria-label="Scan IMEI 1">' +
      ICONS.barcode +
      '</button></div>' +
      '<div class="grid-2">' +
      input('IMEI 2 (optional)', 'imei2', existing?.imei2 || '') +
      input('Serial Number', 'serialNumber', existing?.serialNumber || '') +
      '</div>' +
      '<div class="grid-2">' +
      input('Brand', 'brand', existing?.brand || '') +
      input('Model', 'model', existing?.model || '') +
      '</div>' +
      input('Variant / Color / Storage', 'variant', existing?.variant || '') +
      input('Notes', 'notes', existing?.notes || ''),
    async (d) => {
      const url = existing
        ? '/api/serialized/' + encodeURIComponent(existing.id)
        : '/api/serialized';
      const method = existing ? 'PUT' : 'POST';
      const res = await api(url, {
        method,
        body: JSON.stringify({
          productId: d.productId,
          imei1: d.imei1,
          imei2: d.imei2,
          serialNumber: d.serialNumber,
          brand: d.brand,
          model: d.model,
          variant: d.variant,
          notes: d.notes,
        }),
      });
      if (res && res.state) state = res.state;
      await fetchWarrantyDashboard(true);
    },
    { btnClass: 'primary', saveLabel: existing ? 'Update Unit' : 'Save Unit' }
  );
  const scanBtn = document.getElementById('scanSerImei1Btn');
  if (scanBtn && typeof openScannerModal === 'function') {
    scanBtn.onclick = () => {
      const captured = {
        ...(existing || {}),
        ...(typeof form !== 'undefined' && form ? Object.fromEntries(new FormData(form)) : {}),
      };
      const cur = document.getElementById('serImei1Input')?.value || captured.imei1 || '';
      openScannerModal({
        mode: 'imei',
        initialValue: cur,
        onCode: (codeStr) => {
          openSerializedUnitModal({ ...captured, imei1: codeStr });
        },
        onCancel: () => {
          openSerializedUnitModal(captured);
        },
      });
    };
  }
}

function renderWarrantyManagementView() {
  if (warrantyDashState.status === 'idle') {
    fetchWarrantyDashboard();
    return '<div class="empty">Loading warranty records…</div>';
  }
  if (warrantyDashState.status === 'loading' && !warrantyDashState.data) {
    return '<div class="empty">Loading warranties &amp; claims…</div>';
  }
  if (warrantyDashState.status === 'error' && !warrantyDashState.data) {
    return (
      '<div class="card" style="margin:12px"><h3>Could not load warranties</h3><p class="err">' +
      esc(warrantyDashState.error) +
      '</p><button type="button" class="primary" id="wRetryBtn">Retry</button></div>'
    );
  }

  const data = warrantyDashState.data || { summary: {}, warranties: [], claims: [] };
  const s = data.summary || {};
  const q = warrantySearchText.trim().toLowerCase();

  let listW = data.warranties || [];
  if (warrantyStatusFilter === 'active') listW = listW.filter((w) => w.computedStatus === 'Active');
  else if (warrantyStatusFilter === 'expiring_soon')
    listW = listW.filter((w) => w.computedStatus === 'Expiring Soon');
  else if (warrantyStatusFilter === 'expired') listW = listW.filter((w) => w.computedStatus === 'Expired');
  else if (warrantyStatusFilter === 'claimed') listW = listW.filter((w) => Number(w.claimCount || 0) > 0);

  if (q) {
    listW = listW.filter((w) =>
      [w.certificateNo, w.customerName, w.customerPhone, w.imei1, w.imei2, w.serialNumber, w.invoiceNo, w.productName]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }

  const claimsList = (data.claims || []).filter(
    (c) =>
      !q ||
      [c.claimNo, c.customerName, c.customerPhone, c.imei1, c.serialNumber, c.invoiceNo, c.productName, c.status]
        .join(' ')
        .toLowerCase()
        .includes(q)
  );

  const serList = (state.serializedUnits || []).filter(
    (u) =>
      !q ||
      [u.imei1, u.imei2, u.serialNumber, u.productName, u.brand, u.model, u.customerName, u.invoiceNo, u.status]
        .join(' ')
        .toLowerCase()
        .includes(q)
  );

  let bodyHtml = '';
  if (warrantySubTab === 'Warranties') {
    bodyHtml =
      '<div class="chips">' +
      [
        ['all', 'All'],
        ['active', 'Active'],
        ['expiring_soon', 'Expiring Soon'],
        ['expired', 'Expired'],
        ['claimed', 'Claimed'],
      ]
        .map(
          ([k, lbl]) =>
            '<button type="button" class="chip ' +
            (warrantyStatusFilter === k ? 'active' : '') +
            '" data-w-filter="' +
            k +
            '">' +
            lbl +
            '</button>'
        )
        .join('') +
      '</div>' +
      '<div class="surface">' +
      (listW
        .map(
          (w) =>
            '<div class="tx-row">' +
            '<div class="tx-top"><div><b>' +
            esc(w.productName) +
            '</b> · <small class="muted">' +
            esc(w.certificateNo) +
            '</small>' +
            '<div class="party-sub"><span>Customer: ' +
            esc(w.customerName) +
            (w.customerPhone ? ' (' + esc(w.customerPhone) + ')' : '') +
            '</span></div>' +
            '<div class="party-sub"><span>Invoice: ' +
            esc(w.invoiceNo || '—') +
            '</span>' +
            (w.imei1 || w.serialNumber ? '<span>IMEI/SL: ' + esc(w.imei1 || w.serialNumber) + '</span>' : '') +
            '</div></div>' +
            '<div style="text-align:right">' +
            warrantyStatusBadge(w.computedStatus) +
            '<div class="muted" style="font-size:11.5px;margin-top:4px">' +
            esc(shortDate(w.startDate)) +
            ' → ' +
            esc(shortDate(w.expiryDate)) +
            '</div></div></div>' +
            '<div class="btn-row" style="margin:8px 0 0">' +
            (w.computedStatus !== 'Voided'
              ? '<button type="button" class="plain" data-w-claim="' + esc(w.id) + '">+ Claim</button>'
              : '') +
            '<button type="button" class="plain" data-w-pdf="' + esc(w.id) + '">PDF Certificate</button>' +
            '<button type="button" class="plain" data-w-wa="' + esc(w.id) + '">Share WhatsApp</button>' +
            '<button type="button" class="plain" data-w-edit="' + esc(w.id) + '">Edit Dates</button>' +
            '</div></div>'
        )
        .join('') || '<div class="empty">No warranty records match your filter.</div>') +
      '</div>';
  } else if (warrantySubTab === 'Claims') {
    bodyHtml =
      '<div class="surface">' +
      (claimsList
        .map(
          (cl) =>
            '<div class="tx-row">' +
            '<div class="tx-top"><div><b>' +
            esc(cl.claimNo) +
            ' · ' +
            esc(cl.productName) +
            '</b><div class="party-sub"><span>Customer: ' +
            esc(cl.customerName) +
            '</span><span>Issue: ' +
            esc(cl.reportedIssue) +
            '</span></div>' +
            (cl.serviceCentre
              ? '<div class="party-sub"><span>Service: ' + esc(cl.serviceCentre) + '</span></div>'
              : '') +
            '</div><div style="text-align:right">' +
            warrantyStatusBadge(cl.status) +
            '<div class="muted" style="font-size:11.5px;margin-top:4px">' +
            esc(shortDate(cl.claimDate)) +
            (cl.serviceCost ? ' · ' + money(cl.serviceCost) : '') +
            '</div></div></div>' +
            '<div class="btn-row" style="margin:8px 0 0">' +
            '<button type="button" class="plain" data-cl-edit="' + esc(cl.id) + '">Update Status</button>' +
            '<button type="button" class="plain" data-cl-pdf="' + esc(cl.id) + '">Service PDF</button>' +
            '<button type="button" class="plain" data-cl-wa="' + esc(cl.id) + '">Share WhatsApp</button>' +
            '</div></div>'
        )
        .join('') || '<div class="empty">No warranty claims yet.</div>') +
      '</div>';
  } else {
    bodyHtml =
      '<div class="pad" style="padding-bottom:6px"><button type="button" class="primary" id="addSerUnitBtn">+ Add IMEI / Serial Unit</button></div>' +
      '<div class="surface">' +
      (serList
        .map(
          (u) =>
            '<div class="tx-row">' +
            '<div class="tx-top"><div><b>' +
            esc(u.productName || 'Unassigned Unit') +
            '</b><div class="party-sub">' +
            (u.imei1 ? '<span>IMEI1: ' + esc(u.imei1) + '</span>' : '') +
            (u.imei2 ? '<span>IMEI2: ' + esc(u.imei2) + '</span>' : '') +
            (u.serialNumber ? '<span>SL: ' + esc(u.serialNumber) + '</span>' : '') +
            '</div><div class="party-sub">' +
            (u.supplierName ? '<span>Supplier: ' + esc(u.supplierName) + '</span>' : '') +
            (u.customerName ? '<span>Sold to: ' + esc(u.customerName) + ' (' + esc(u.invoiceNo) + ')</span>' : '') +
            '</div></div><div>' +
            warrantyStatusBadge(u.status) +
            '</div></div>' +
            '<div class="btn-row" style="margin:6px 0 0"><button type="button" class="plain" data-ser-edit="' +
            esc(u.id) +
            '">Edit Unit</button></div></div>'
        )
        .join('') || '<div class="empty">No serialized IMEI/serial units recorded yet.</div>') +
      '</div>';
  }

  return (
    '<div class="dash-wrap">' +
    '<div class="kpi-grid">' +
    '<div class="kpi-box"><small>Active Warranties</small><b class="green">' +
    (s.active || 0) +
    '</b></div>' +
    '<div class="kpi-box"><small>Expiring Soon</small><b style="color:#b45309">' +
    (s.expiringSoon || 0) +
    '</b></div>' +
    '<div class="kpi-box"><small>Expired</small><b class="danger">' +
    (s.expired || 0) +
    '</b></div>' +
    '<div class="kpi-box"><small>Open Claims</small><b style="color:var(--blue)">' +
    (s.openClaims || 0) +
    '</b></div></div></div>' +
    '<div class="search-wrap">' +
    '<label class="search-field-label" for="wSearchInp">Search by customer, phone, IMEI, serial, invoice, or product</label>' +
    '<div class="search-row"><div class="search-box">' +
    ICONS.search +
    '<input id="wSearchInp" type="search" value="' +
    esc(warrantySearchText) +
    '"></div>' +
    '<button type="button" class="square-btn" id="wScanBtn" aria-label="Scan IMEI or serial">' +
    ICONS.barcode +
    '</button></div></div>' +
    '<div class="subtabs">' +
    ['Warranties', 'Claims', 'Serialized']
      .map(
        (t) =>
          '<button type="button" class="' +
          (warrantySubTab === t ? 'active' : '') +
          '" data-w-tab="' +
          t +
          '">' +
          (t === 'Serialized' ? 'IMEI / SERIAL' : t.toUpperCase()) +
          '</button>'
      )
      .join('') +
    '</div>' +
    bodyHtml
  );
}

function bindWarrantyDashboardEvents() {
  const retry = document.getElementById('wRetryBtn');
  if (retry) retry.onclick = () => fetchWarrantyDashboard(true);
  const sinp = document.getElementById('wSearchInp');
  if (sinp) {
    sinp.oninput = (e) => {
      warrantySearchText = e.target.value;
      render();
      const el = document.getElementById('wSearchInp');
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    };
  }
  const wScanBtn = document.getElementById('wScanBtn');
  if (wScanBtn && typeof openScannerModal === 'function') {
    wScanBtn.onclick = () =>
      openScannerModal({
        mode: 'imei',
        onCode: (codeStr) => {
          warrantySearchText = codeStr;
          render();
        },
      });
  }
  document.querySelectorAll('[data-w-tab]').forEach((b) => {
    b.onclick = () => {
      warrantySubTab = b.dataset.wTab;
      render();
    };
  });
  document.querySelectorAll('[data-w-filter]').forEach((b) => {
    b.onclick = () => {
      warrantyStatusFilter = b.dataset.wFilter;
      render();
    };
  });
  const data = warrantyDashState.data || { warranties: [], claims: [] };
  document.querySelectorAll('[data-w-edit]').forEach((b) => {
    b.onclick = () => {
      const w = (data.warranties || []).find((x) => x.id === b.dataset.wEdit);
      if (w) openEditWarrantyDatesModal(w);
    };
  });
  document.querySelectorAll('[data-w-claim]').forEach((b) => {
    b.onclick = () => {
      const w = (data.warranties || []).find((x) => x.id === b.dataset.wClaim);
      if (w) openRegisterClaimModal(w);
    };
  });
  document.querySelectorAll('[data-w-pdf]').forEach((b) => {
    b.onclick = async () => {
      const w = (data.warranties || []).find((x) => x.id === b.dataset.wPdf);
      if (!w) return;
      const res = await fetch('/api/warranties/' + encodeURIComponent(w.id) + '/pdf?download=1', {
        credentials: 'same-origin',
      });
      if (!res.ok) return alert('Could not download certificate.');
      download(`Bismillah-Mobiles-Warranty-${w.certificateNo || w.id}.pdf`, await res.blob(), 'application/pdf');
    };
  });
  document.querySelectorAll('[data-w-wa]').forEach((b) => {
    b.onclick = () => {
      const w = (data.warranties || []).find((x) => x.id === b.dataset.wWa);
      if (w) {
        sharePdfDocumentViaWhatsApp(
          '/api/warranties/' + encodeURIComponent(w.id) + '/pdf',
          `Bismillah-Mobiles-Warranty-${w.certificateNo || w.id}.pdf`,
          `Warranty Certificate ${w.certificateNo}`
        ).catch((err) => alert(err.message));
      }
    };
  });
  document.querySelectorAll('[data-cl-edit]').forEach((b) => {
    b.onclick = () => {
      const cl = (data.claims || []).find((x) => x.id === b.dataset.clEdit);
      if (cl) openUpdateClaimModal(cl);
    };
  });
  document.querySelectorAll('[data-cl-pdf]').forEach((b) => {
    b.onclick = async () => {
      const cl = (data.claims || []).find((x) => x.id === b.dataset.clPdf);
      if (!cl) return;
      const res = await fetch('/api/warranty-claims/' + encodeURIComponent(cl.id) + '/pdf?download=1', {
        credentials: 'same-origin',
      });
      if (!res.ok) return alert('Could not download service receipt.');
      download(`Bismillah-Mobiles-Claim-${cl.claimNo || cl.id}.pdf`, await res.blob(), 'application/pdf');
    };
  });
  document.querySelectorAll('[data-cl-wa]').forEach((b) => {
    b.onclick = () => {
      const cl = (data.claims || []).find((x) => x.id === b.dataset.clWa);
      if (cl) {
        sharePdfDocumentViaWhatsApp(
          '/api/warranty-claims/' + encodeURIComponent(cl.id) + '/pdf',
          `Bismillah-Mobiles-Claim-${cl.claimNo || cl.id}.pdf`,
          `Service Claim Receipt ${cl.claimNo}`
        ).catch((err) => alert(err.message));
      }
    };
  });
  const addSerBtn = document.getElementById('addSerUnitBtn');
  if (addSerBtn) addSerBtn.onclick = () => openSerializedUnitModal();
  document.querySelectorAll('[data-ser-edit]').forEach((b) => {
    b.onclick = () => {
      const u = (state.serializedUnits || []).find((x) => x.id === b.dataset.serEdit);
      if (u) openSerializedUnitModal(u);
    };
  });
}
