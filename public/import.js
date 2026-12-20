let importState = makeEmptyImportState();

function makeEmptyImportState() {
  return {
    step: 'upload', // 'upload' | 'map' | 'preview' | 'importing' | 'done'
    fileName: '',
    fileObj: null,
    fileBase64: '',
    sheetNames: [],
    selectedSheet: '',
    headerRowIndex: 1,
    headers: [],
    fields: [],
    mapping: {},
    mode: 'skip',
    confirmOverwrite: false,
    totalRows: 0,
    sampleRows: [],
    rows: [],
    preview: null,
    previewFilter: 'all',
    result: null,
    error: '',
    progressText: '',
  };
}

function resetImportState() {
  importState = makeEmptyImportState();
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function downloadImportTemplate() {
  const res = await fetch('/api/products/import/template', { credentials: 'same-origin' });
  if (!res.ok) {
    let msg = 'Could not download template.';
    try {
      const errData = await res.json();
      if (errData?.error) msg = errData.error;
    } catch {}
    throw new Error(msg);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Bismillah-Mobiles-Item-Import-Template.xlsx';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderImportStatusPill(status) {
  const s = String(status || 'valid');
  if (s === 'valid') return '<span class="status-pill st-available">Valid (New)</span>';
  if (s === 'update') return '<span class="status-pill" style="background:#e6f2fe;color:#0b66b8">Update</span>';
  if (s === 'duplicate') return '<span class="status-pill" style="background:#fef3c7;color:#92400e">Duplicate (Skip)</span>';
  return '<span class="status-pill st-expired">Invalid</span>';
}

function renderImportItemsView() {
  const s = importState;

  const uploadCard =
    '<div class="card">' +
    '<div class="line" style="margin-bottom:8px"><div>' +
    '<h2 style="margin:0">Bulk Import Inventory</h2>' +
    '<p class="muted" style="margin:4px 0 0;font-size:13px">Import products from official Vyapar Excel exports (.xlsx, .xls) or .csv files. No fake sales or purchase bills are created.</p>' +
    '</div></div>' +
    '<div class="btn-row" style="margin-top:8px">' +
    '<button type="button" id="impTemplateBtn">Download Excel Template (.xlsx)</button>' +
    '</div>' +
    '<label>Choose Excel or CSV file (.xlsx, .xls, .csv)' +
    '<input type="file" id="impFileInput" accept=".xlsx,.xls,.csv">' +
    '</label>' +
    (s.fileName
      ? '<p class="muted" style="margin:4px 0 0;font-size:13px">Loaded file: <b>' +
        esc(s.fileName) +
        '</b> · ' +
        s.totalRows +
        ' data row(s) detected</p>'
      : '') +
    (s.error
      ? '<div class="err" style="background:#fff1f3;border:1px solid #fecdd3;border-radius:10px;padding:10px;margin-top:10px;font-size:13px">' +
        esc(s.error) +
        '</div>'
      : '') +
    (s.progressText
      ? '<div style="background:#e6f2fe;border:1px solid #bfdbfe;color:#0b66b8;border-radius:10px;padding:10px;margin-top:10px;font-size:13px;font-weight:600">' +
        esc(s.progressText) +
        '</div>'
      : '') +
    '</div>';

  if (s.step === 'done' && s.result) {
    const sum = s.result.summary || {};
    return (
      '<div class="form-page">' +
      uploadCard +
      '<div class="card">' +
      '<h2 style="margin:0 0 8px;color:var(--green)">Import Completed Successfully</h2>' +
      '<p class="muted" style="margin:0 0 12px;font-size:13px">Batch Audit ID: <b>' +
      esc(s.result.batchId || '') +
      '</b> (saved atomically and recorded in audit history)</p>' +
      '<div class="kpi-grid">' +
      '<div class="kpi-box"><small>New Items Imported</small><b class="green">' +
      Number(sum.imported || 0) +
      '</b></div>' +
      '<div class="kpi-box"><small>Existing Updated</small><b style="color:var(--blue)">' +
      Number(sum.updated || 0) +
      '</b></div>' +
      '<div class="kpi-box"><small>Duplicates Skipped</small><b>' +
      Number(sum.skipped || 0) +
      '</b></div>' +
      '<div class="kpi-box"><small>Invalid Skipped</small><b class="danger">' +
      Number(sum.invalid || 0) +
      '</b></div>' +
      '</div>' +
      (Number(sum.serialsAdded || 0) > 0
        ? '<p class="muted" style="margin:10px 0 0;font-size:13px">Serialized IMEI / Serial units added: <b>' +
          Number(sum.serialsAdded) +
          '</b></p>'
        : '') +
      '<div class="btn-row" style="margin-bottom:0">' +
      '<button type="button" class="primary" id="impDoneViewItems">View Items</button>' +
      '<button type="button" id="impDoneReset">Import Another File</button>' +
      '</div>' +
      '</div></div>'
    );
  }

  let mapCard = '';
  if (s.headers.length > 0 && s.step !== 'done') {
    const sample0 = s.sampleRows[0]?.raw || {};
    mapCard =
      '<div class="card">' +
      '<div class="line" style="margin-bottom:8px"><div>' +
      '<h3 style="margin:0">Column Mapping &amp; Duplicate Mode</h3>' +
      '<small class="muted">Header row #' +
      s.headerRowIndex +
      ' · Review auto-detected columns or adjust manually</small>' +
      '</div>' +
      '<button type="button" class="plain" id="impResetBtn" style="color:var(--blue)">Reset</button>' +
      '</div>' +
      (s.sheetNames.length > 1
        ? '<label>Worksheet' +
          '<select id="impSheetSelect">' +
          s.sheetNames
            .map(
              (sn) =>
                '<option value="' +
                esc(sn) +
                '"' +
                (sn === s.selectedSheet ? ' selected' : '') +
                '>' +
                esc(sn) +
                '</option>'
            )
            .join('') +
          '</select></label>'
        : '') +
      '<div style="display:grid;gap:8px;margin-top:8px">' +
      s.headers
        .map((h, idx) => {
          const curTarget = s.mapping[h] || '';
          const sampleVal = String(sample0[h] ?? '').trim();
          return (
            '<div style="border:1px solid var(--line);border-radius:10px;padding:8px 10px;background:#f8fafd">' +
            '<div class="line" style="margin-bottom:4px">' +
            '<strong style="font-size:13px">' +
            esc(h) +
            '</strong>' +
            (sampleVal ? '<span class="muted" style="font-size:12px">e.g. ' + esc(sampleVal.slice(0, 32)) + '</span>' : '') +
            '</div>' +
            '<select data-map-col="' +
            esc(h) +
            '" aria-label="Map column ' +
            esc(h) +
            '" id="impMap_' +
            idx +
            '">' +
            '<option value="">-- Ignore / Do not import --</option>' +
            s.fields
              .map(
                (f) =>
                  '<option value="' +
                  esc(f.key) +
                  '"' +
                  (curTarget === f.key ? ' selected' : '') +
                  '>' +
                  esc(f.label) +
                  '</option>'
              )
              .join('') +
            '</select></div>'
          );
        })
        .join('') +
      '</div>' +
      '<div style="margin-top:12px;border-top:1px solid var(--line);padding-top:10px">' +
      '<div style="font-size:13px;font-weight:700;margin-bottom:6px">Duplicate Item Handling</div>' +
      '<label class="sheet-opt" style="margin:0;padding:8px 0;border:0">' +
      '<span>Skip Duplicates (Keep existing inventory untouched)</span>' +
      '<input type="radio" name="impMode" value="skip" style="width:auto"' +
      (s.mode !== 'update' ? ' checked' : '') +
      '>' +
      '</label>' +
      '<label class="sheet-opt" style="margin:0;padding:8px 0;border:0">' +
      '<span>Update Existing Items (Match by Barcode, Code, or Name)</span>' +
      '<input type="radio" name="impMode" value="update" style="width:auto"' +
      (s.mode === 'update' ? ' checked' : '') +
      '>' +
      '</label>' +
      '</div>' +
      '<div class="btn-row" style="margin-bottom:0">' +
      '<button type="button" class="primary" id="impPreviewBtn">Preview Import (' +
      s.totalRows +
      ' rows)</button>' +
      '</div>' +
      '</div>';
  }

  let previewCard = '';
  if (s.preview && (s.step === 'preview' || s.step === 'importing')) {
    const pv = s.preview;
    const c = pv.counts || {};
    const filteredRows = (pv.rows || []).filter((r) =>
      s.previewFilter === 'all' ? true : r.status === s.previewFilter
    );
    const actionable =
      Number(c.valid || 0) + (pv.mode === 'update' ? Number(c.update || 0) : 0);
    const needsConfirm = Boolean(pv.requiresOverwriteConfirmation);
    const canCommit =
      s.step !== 'importing' && actionable > 0 && (!needsConfirm || Boolean(s.confirmOverwrite));

    previewCard =
      '<div class="card">' +
      '<h3 style="margin:0 0 10px">Import Preview</h3>' +
      '<div class="kpi-grid">' +
      '<div class="kpi-box"><small>Valid (New)</small><b class="green">' +
      Number(c.valid || 0) +
      '</b></div>' +
      '<div class="kpi-box"><small>Updates</small><b style="color:var(--blue)">' +
      Number(c.update || 0) +
      '</b></div>' +
      '<div class="kpi-box"><small>Duplicates</small><b style="color:#92400e">' +
      Number(c.duplicate || 0) +
      '</b></div>' +
      '<div class="kpi-box"><small>Invalid</small><b class="danger">' +
      Number(c.invalid || 0) +
      '</b></div>' +
      '</div>' +
      '<div class="chips" style="padding:10px 0;border-bottom:0">' +
      [
        ['all', 'All (' + Number(c.total || 0) + ')'],
        ['valid', 'Valid (' + Number(c.valid || 0) + ')'],
        ['update', 'Updates (' + Number(c.update || 0) + ')'],
        ['duplicate', 'Duplicates (' + Number(c.duplicate || 0) + ')'],
        ['invalid', 'Invalid (' + Number(c.invalid || 0) + ')'],
      ]
        .map(
          ([k, lbl]) =>
            '<button type="button" class="chip ' +
            (s.previewFilter === k ? 'active' : '') +
            '" data-imp-filter="' +
            k +
            '">' +
            esc(lbl) +
            '</button>'
        )
        .join('') +
      '</div>' +
      '<div style="max-height:360px;overflow:auto;border:1px solid var(--line);border-radius:10px">' +
      (filteredRows.length
        ? filteredRows
            .slice(0, 200)
            .map((r) => {
              const p = r.parsed || {};
              return (
                '<div style="padding:10px;border-bottom:1px solid var(--line)">' +
                '<div class="line" style="margin-bottom:4px">' +
                '<div><b>Row ' +
                r.rowNumber +
                ': ' +
                esc(p.name || '(Unnamed)') +
                '</b>' +
                (p.code ? ' <span class="item-code">(' + esc(p.code) + ')</span>' : '') +
                (p.category ? ' <span class="item-cat">' + esc(p.category) + '</span>' : '') +
                '</div>' +
                renderImportStatusPill(r.status) +
                '</div>' +
                '<div class="muted" style="font-size:12px">' +
                'Sale: ' +
                money(p.sale || 0) +
                ' · Cost: ' +
                money(p.cost || 0) +
                ' · Stock: ' +
                qtyFmt(p.qty || 0) +
                ' ' +
                esc(p.unit || 'Piece') +
                (p.gstRate ? ' · GST ' + p.gstRate + '%' : '') +
                (p.hsn ? ' · HSN ' + esc(p.hsn) : '') +
                (p.imei1 ? ' · IMEI: ' + esc(p.imei1) : '') +
                (p.serialNumber ? ' · SN: ' + esc(p.serialNumber) : '') +
                '</div>' +
                (Array.isArray(r.reasons) && r.reasons.length
                  ? '<div style="font-size:12px;margin-top:4px;color:' +
                    (r.status === 'invalid' ? 'var(--red)' : r.status === 'update' ? '#0b66b8' : '#92400e') +
                    '">' +
                    esc(r.reasons.join(' · ')) +
                    '</div>'
                  : '') +
                '</div>'
              );
            })
            .join('')
        : '<div class="empty">No rows in this filter.</div>') +
      (filteredRows.length > 200
        ? '<div class="muted" style="padding:8px;text-align:center;font-size:12px">Showing first 200 rows of ' +
          filteredRows.length +
          '</div>'
        : '') +
      '</div>' +
      (needsConfirm
        ? '<div style="background:#fff7ed;border:1px solid #fed7aa;color:#9a3412;border-radius:10px;padding:10px;margin-top:12px;font-size:13px">' +
          '<label style="display:flex;align-items:flex-start;gap:8px;margin:0;color:#9a3412;font-weight:600">' +
          '<input type="checkbox" id="impConfirmOverwrite" style="width:auto;margin-top:2px"' +
          (s.confirmOverwrite ? ' checked' : '') +
          '>' +
          '<span>Explicit Confirmation Required: I confirm overwriting existing sale/purchase prices, MRP, or stock quantities for ' +
          Number(c.overwriteCount || 0) +
          ' matched item(s).</span>' +
          '</label></div>'
        : '') +
      '<div class="btn-row" style="margin-bottom:0">' +
      '<button type="button" class="primary" id="impCommitBtn"' +
      (canCommit ? '' : ' disabled') +
      '>' +
      (s.step === 'importing'
        ? 'Importing…'
        : 'Confirm & Import (' + actionable + ' item(s))') +
      '</button>' +
      '</div></div>';
  }

  return '<div class="form-page">' + uploadCard + mapCard + previewCard + '</div>';
}

async function parseSelectedFile(file, overrideSheet = '') {
  const targetFile = file || importState.fileObj || null;
  if (targetFile && targetFile.size > 8 * 1024 * 1024) {
    importState.error = 'Import file exceeds the 8 MB limit.';
    importState.progressText = '';
    render();
    return;
  }
  importState.error = '';
  importState.progressText = 'Reading spreadsheet headers and detecting Vyapar columns…';
  render();
  try {
    let parsed;
    if (targetFile && typeof FormData === 'function') {
      const fd = new FormData();
      fd.append('file', targetFile, targetFile.name);
      if (overrideSheet) fd.append('sheetName', overrideSheet);
      parsed = await api('/api/products/import/parse', {
        method: 'POST',
        body: fd,
      });
    } else {
      const base64 = targetFile
        ? arrayBufferToBase64(await targetFile.arrayBuffer())
        : importState.fileBase64;
      const fName = targetFile ? targetFile.name : importState.fileName;
      parsed = await api('/api/products/import/parse', {
        method: 'POST',
        body: JSON.stringify({
          fileName: fName,
          fileBase64: base64,
          sheetName: overrideSheet,
        }),
      });
      importState.fileBase64 = base64;
    }
    importState.step = 'map';
    importState.fileName = parsed.fileName;
    if (targetFile) importState.fileObj = targetFile;
    importState.sheetNames = parsed.sheetNames || [];
    importState.selectedSheet = parsed.selectedSheet || '';
    importState.headerRowIndex = parsed.headerRowIndex || 1;
    importState.headers = parsed.headers || [];
    importState.fields = parsed.fields || [];
    importState.mapping = { ...(parsed.detectedMapping || {}) };
    importState.totalRows = parsed.totalRows || 0;
    importState.sampleRows = parsed.sampleRows || [];
    importState.rows = parsed.rows || [];
    importState.preview = null;
    importState.confirmOverwrite = false;
    importState.result = null;
    importState.progressText = '';
    render();
  } catch (err) {
    importState.progressText = '';
    importState.error = err.message || 'Could not parse the uploaded file.';
    render();
  }
}

async function runImportPreview() {
  importState.error = '';
  importState.progressText = 'Validating items, barcodes, GST rates, and IMEI numbers…';
  render();
  try {
    const preview = await api('/api/products/import/preview', {
      method: 'POST',
      body: JSON.stringify({
        rows: importState.rows,
        mapping: importState.mapping,
        mode: importState.mode,
      }),
    });
    importState.preview = preview;
    importState.step = 'preview';
    importState.confirmOverwrite = false;
    importState.previewFilter = 'all';
    importState.progressText = '';
    render();
  } catch (err) {
    importState.progressText = '';
    importState.error = err.message || 'Preview validation failed.';
    render();
  }
}

async function runImportCommit() {
  if (importState.step === 'importing') return;
  importState.error = '';
  importState.step = 'importing';
  importState.progressText =
    'Importing inventory atomically into PostgreSQL… Please wait without closing.';
  render();
  try {
    const res = await api('/api/products/import/commit', {
      method: 'POST',
      body: JSON.stringify({
        fileName: importState.fileName,
        rows: importState.rows,
        mapping: importState.mapping,
        mode: importState.mode,
        confirmOverwrite: Boolean(importState.confirmOverwrite),
      }),
    });
    if (res?.state && typeof applyStatePayload === 'function') {
      applyStatePayload(res.state);
    } else if (typeof refreshState === 'function') {
      await refreshState();
    }
    importState.result = res;
    importState.step = 'done';
    importState.progressText = '';
    render();
  } catch (err) {
    importState.step = 'preview';
    importState.progressText = '';
    importState.error = err.message || 'Import failed. No changes were saved.';
    render();
  }
}

function bindImportItemsEvents() {
  const tmplBtn = document.getElementById('impTemplateBtn');
  if (tmplBtn) {
    tmplBtn.onclick = () => {
      downloadImportTemplate().catch((err) => {
        importState.error = err.message;
        render();
      });
    };
  }

  const fileInp = document.getElementById('impFileInput');
  if (fileInp) {
    fileInp.onchange = async (e) => {
      const f = e.target.files?.[0];
      if (f) await parseSelectedFile(f, '');
    };
  }

  const sheetSel = document.getElementById('impSheetSelect');
  if (sheetSel) {
    sheetSel.onchange = async (e) => {
      await parseSelectedFile(null, e.target.value);
    };
  }

  document.querySelectorAll('[data-map-col]').forEach((sel) => {
    sel.onchange = (e) => {
      const col = sel.dataset.mapCol;
      const target = e.target.value;
      // Enforce 1-to-1 target mapping on client side too
      if (target) {
        for (const [k, v] of Object.entries(importState.mapping)) {
          if (k !== col && v === target) delete importState.mapping[k];
        }
        importState.mapping[col] = target;
      } else {
        delete importState.mapping[col];
      }
      importState.preview = null;
      if (importState.step === 'preview') importState.step = 'map';
      render();
    };
  });

  document.querySelectorAll('input[name="impMode"]').forEach((rad) => {
    rad.onchange = (e) => {
      importState.mode = e.target.value === 'update' ? 'update' : 'skip';
      importState.confirmOverwrite = false;
      importState.preview = null;
      if (importState.step === 'preview') importState.step = 'map';
      render();
    };
  });

  const resetBtn = document.getElementById('impResetBtn');
  if (resetBtn) {
    resetBtn.onclick = () => {
      resetImportState();
      render();
    };
  }

  const prevBtn = document.getElementById('impPreviewBtn');
  if (prevBtn) {
    prevBtn.onclick = () => runImportPreview();
  }

  document.querySelectorAll('[data-imp-filter]').forEach((btnEl) => {
    btnEl.onclick = () => {
      importState.previewFilter = btnEl.dataset.impFilter || 'all';
      render();
    };
  });

  const ovChk = document.getElementById('impConfirmOverwrite');
  if (ovChk) {
    ovChk.onchange = (e) => {
      importState.confirmOverwrite = Boolean(e.target.checked);
      const commitBtn = document.getElementById('impCommitBtn');
      if (commitBtn) {
        const pv = importState.preview || {};
        const c = pv.counts || {};
        const actionable =
          Number(c.valid || 0) + (pv.mode === 'update' ? Number(c.update || 0) : 0);
        commitBtn.disabled =
          actionable <= 0 || (Boolean(pv.requiresOverwriteConfirmation) && !importState.confirmOverwrite);
      }
    };
  }

  const commitBtn = document.getElementById('impCommitBtn');
  if (commitBtn) {
    commitBtn.onclick = () => runImportCommit();
  }

  const doneViewBtn = document.getElementById('impDoneViewItems');
  if (doneViewBtn) {
    doneViewBtn.onclick = () => {
      resetImportState();
      page('Items');
    };
  }

  const doneResetBtn = document.getElementById('impDoneReset');
  if (doneResetBtn) {
    doneResetBtn.onclick = () => {
      resetImportState();
      render();
    };
  }
}
