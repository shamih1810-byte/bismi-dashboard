// Free open-source camera & keyboard-wedge Barcode / IMEI Scanner + Label Printer

let lastBarcodeScan = { code: '', time: 0 };

async function lookupBarcodeInStore(rawCode) {
  const code = String(rawCode || '').trim();
  if (!code) return { found: false, product: null, serializedUnit: null };
  try {
    return await api('/api/barcode/lookup?code=' + encodeURIComponent(code));
  } catch {
    const low = code.toLowerCase();
    const ser = (state.serializedUnits || []).find((u) =>
      [u.imei1, u.imei2, u.serialNumber].some((x) => String(x || '').toLowerCase() === low)
    );
    if (ser) {
      const prod = state.products.find((p) => p.id === ser.productId) || null;
      return { found: true, matchedBy: 'serialized', serializedUnit: ser, product: prod };
    }
    const prod = state.products.find(
      (p) =>
        String(p.code || '').toLowerCase() === low ||
        (Array.isArray(p.extraBarcodes) &&
          p.extraBarcodes.some((b) => String(b || '').toLowerCase() === low))
    );
    return prod
      ? { found: true, matchedBy: 'code', product: prod, serializedUnit: null }
      : { found: false, product: null, serializedUnit: null };
  }
}

function addScannedItemToDraftBill(bill, lookup, rawCode, { isPurchase = false, allowRepeatIncrement = false } = {}) {
  const prod = lookup?.product;
  const ser = lookup?.serializedUnit;

  if (prod?.archived) {
    throw new Error(`${prod.name} is archived. Restore it from Items -> Filter -> Archived Items before adding to a bill.`);
  }

  if (ser) {
    if (!isPurchase && ser.status !== 'Available') {
      throw new Error(
        `IMEI / Serial (${ser.imei1 || ser.serialNumber}) is already ${ser.status} and cannot be sold again unless returned.`
      );
    }
    const unitCode = ser.imei1 || ser.serialNumber || rawCode;
    // Prevent duplicate IMEI/serial inside current bill
    for (const it of bill.items) {
      const existingSerials = (it.serialNumbers || []).map((s) => s.toLowerCase());
      if (existingSerials.includes(unitCode.toLowerCase())) {
        throw new Error(`Duplicate IMEI / Serial number (${unitCode}) is already in this bill.`);
      }
    }
    const targetProd = prod || {
      id: ser.productId || '',
      name: ser.productName || 'Serialized Unit',
      hsn: '',
      unit: 'Piece',
      sale: 0,
      cost: Number(ser.unitCost || 0),
      qty: 1,
      taxRate: 0,
      basis: 'Without tax',
      code: '',
    };
    if (!isPurchase && prod && Number(prod.qty || 0) <= 0) {
      alert(`Warning: ${prod.name} has ${qtyFmt(prod.qty)} available stock.`);
    }
    const rate = isPurchase ? Number(targetProd.cost || 0) : Number(targetProd.sale || 0);
    const existingLine = bill.items.find(
      (it) => it.productId && targetProd.id && it.productId === targetProd.id
    );
    if (existingLine) {
      existingLine.serialNumbers = [...(existingLine.serialNumbers || []), unitCode];
      existingLine.serializedUnits = [...(existingLine.serializedUnits || []), ser];
      existingLine.qty = Math.max(Number(existingLine.qty || 1) + 1, existingLine.serialNumbers.length);
      const m = calcLineMetrics(existingLine, isDraftGstAllowed(bill.type));
      existingLine.taxAmount = m.taxAmount;
      existingLine.total = m.total;
      return { action: 'appended-serial', item: existingLine, serial: unitCode };
    }

    const line = {
      productId: targetProd.id || '',
      name: targetProd.name,
      hsn: targetProd.hsn || '',
      qty: 1,
      unit: targetProd.unit || 'Piece',
      rate,
      taxMode: targetProd.basis === 'With tax' ? 'With Tax' : 'Without Tax',
      taxRate: Number(targetProd.taxRate ?? 0),
      discount: 0,
      description: targetProd.desc || '',
      serialNumbers: [unitCode],
      serializedUnits: [ser],
      batch: '',
      mrp: Number(targetProd.mrp || 0),
      quality: targetProd.quality || '',
      barcode: targetProd.code || rawCode,
    };
    const m = calcLineMetrics(line, isDraftGstAllowed(bill.type));
    line.taxAmount = m.taxAmount;
    line.total = m.total;
    bill.items.push(line);
    return { action: 'added-serial', item: line, serial: unitCode };
  }

  if (!prod) return null;

  if (!isPurchase && Number(prod.qty || 0) <= 0) {
    alert(`Low / Zero Stock Warning: ${prod.name} has ${qtyFmt(prod.qty)} available in stock.`);
  }

  const existing = bill.items.find((it) => it.productId === prod.id);
  if (existing && allowRepeatIncrement) {
    if (!isPurchase && Number(existing.qty) + 1 > Number(prod.qty || 0) && Number(prod.qty || 0) >= 0) {
      alert(`Stock Notice: Requested qty (${Number(existing.qty) + 1}) exceeds available stock (${qtyFmt(prod.qty)}).`);
    }
    existing.qty = Number(existing.qty || 1) + 1;
    const m = calcLineMetrics(existing, isDraftGstAllowed(bill.type));
    existing.taxAmount = m.taxAmount;
    existing.total = m.total;
    return { action: 'incremented', item: existing };
  }

  const line = {
    productId: prod.id,
    name: prod.name,
    hsn: prod.hsn || '',
    qty: 1,
    unit: prod.unit || 'Piece',
    rate: isPurchase ? Number(prod.cost || 0) : Number(prod.sale || 0),
    taxMode: prod.basis === 'With tax' ? 'With Tax' : 'Without Tax',
    taxRate: Number(prod.taxRate ?? 0),
    discount: 0,
    description: prod.desc || '',
    serialNumbers: prod.serial ? [prod.serial] : [],
    batch: prod.batch || '',
    mrp: Number(prod.mrp || 0),
    quality: prod.quality || '',
    barcode: prod.code || rawCode,
  };
  const m = calcLineMetrics(line, isDraftGstAllowed(bill.type));
  line.taxAmount = m.taxAmount;
  line.total = m.total;
  bill.items.push(line);
  return { action: 'added', item: line };
}

function openScannerModal(opts = {}) {
  const mode = opts.mode || 'lookup'; // 'lookup' | 'sale' | 'purchase' | 'fill' | 'imei'
  const hasNativeDetector = typeof window !== 'undefined' && 'BarcodeDetector' in window;
  const hasZXing = typeof window !== 'undefined' && Boolean(window.ZXing?.BrowserMultiFormatReader);
  const canCamera =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    (hasNativeDetector || hasZXing);

  const title =
    mode === 'imei'
      ? 'Scan IMEI / Serial Number'
      : mode === 'fill'
      ? 'Scan Item Barcode'
      : 'Barcode & IMEI Scanner';

  openForm(
    title,
    '<p class="muted" style="margin-top:0;font-size:13px">' +
      (canCamera
        ? 'Tap <b>Start Camera</b> (rear camera default), use a USB/Bluetooth scanner, or enter the code manually.'
        : 'Camera scanning is unavailable in this browser. Use a USB/Bluetooth scanner or enter the barcode manually.') +
      '</p>' +
      (canCamera
        ? '<div class="btn-row" style="margin:6px 0">' +
          '<button type="button" class="primary" id="scStartCamBtn">Start Camera</button>' +
          '<button type="button" id="scSwitchCamBtn" hidden>Switch Camera</button>' +
          '<button type="button" id="scTorchBtn" hidden>Flashlight</button>' +
          '</div>' +
          '<div id="scVideoWrap" class="scan-box" hidden>' +
          '<video id="camPreview" class="cam-preview" playsinline muted></video>' +
          '<div class="scan-reticle"></div><div class="scan-laser"></div>' +
          '</div>' +
          '<div id="scStatusBanner" class="muted" style="font-size:12.5px;margin-bottom:6px"></div>'
        : '') +
      '<label>Barcode / IMEI / Serial Number' +
      '<input id="manualBarcodeInput" name="barcode" value="' +
      esc(opts.initialValue || '') +
      '" autocomplete="off" autofocus></label>' +
      '<div id="scResultBox" class="surface" style="margin-top:8px"></div>',
    async (d) => {
      const codeVal = String(d.barcode || '').trim();
      if (!codeVal) throw new Error('Enter or scan a barcode.');
      if (typeof opts.onManualSubmit === 'function') {
        await opts.onManualSubmit(codeVal);
        return;
      }
      if (mode === 'fill' || mode === 'imei') {
        if (typeof opts.onCode === 'function') opts.onCode(codeVal);
        return;
      }
      const lookup = await lookupBarcodeInStore(codeVal);
      if (typeof opts.onResult === 'function') {
        await opts.onResult(codeVal, lookup, true);
      } else if (lookup.found && lookup.product) {
        selected = lookup.product.id;
        go('detail');
      } else {
        throw new Error('No product matched barcode "' + codeVal + '".');
      }
    },
    {
      saveLabel: mode === 'sale' || mode === 'purchase' ? 'Add to Bill' : mode === 'imei' ? 'Use Code' : 'Lookup',
      btnClass: 'primary',
      trackUnsaved: false,
      onBack: typeof opts.onCancel === 'function' ? () => opts.onCancel() : null,
    }
  );

  const manualInput = document.getElementById('manualBarcodeInput');
  const resultBox = document.getElementById('scResultBox');
  let camStream = null;
  let zxReader = null;
  let torchOn = false;
  let activeDeviceIdx = 0;
  let videoDevices = [];
  let scanLoopActive = false;

  const stopCamera = () => {
    scanLoopActive = false;
    torchOn = false;
    if (typeof window !== 'undefined' && window.activeScannerStop === stopCamera) {
      window.activeScannerStop = null;
    }
    if (zxReader) {
      try {
        zxReader.reset();
      } catch {}
      zxReader = null;
    }
    if (camStream) {
      try {
        camStream.getTracks().forEach((t) => t.stop());
      } catch {}
      camStream = null;
    }
    const v = document.getElementById('camPreview');
    if (v) v.srcObject = null;
    const wrap = document.getElementById('scVideoWrap');
    if (wrap) wrap.hidden = true;
  };
  if (typeof window !== 'undefined') window.activeScannerStop = stopCamera;
  if (modal && typeof modal.addEventListener === 'function') {
    modal.addEventListener('close', stopCamera, { once: true });
  }

  const finishScannerAndRun = async (fn) => {
    stopCamera();
    const seqBefore = typeof modalOpenSeq === 'number' ? modalOpenSeq : 0;
    await fn();
    if (typeof modalOpenSeq === 'number' && modalOpenSeq === seqBefore && typeof closeModalNow === 'function') {
      closeModalNow();
    } else if (typeof modalOpenSeq !== 'number' && modal?.open && typeof modal.close === 'function') {
      modal.close();
    }
  };

  const renderUnknownOffer = (codeStr) => {
    if (!resultBox) return;
    resultBox.innerHTML =
      '<div style="padding:10px">' +
      '<div class="muted">No product found matching <b>' +
      esc(codeStr) +
      '</b>.</div>' +
      (typeof opts.onCreateProduct === 'function' || typeof edit === 'function'
        ? '<button type="button" id="scCreateNewProdBtn" class="primary" style="margin-top:8px">+ Create New Product with Barcode</button>'
        : '') +
      '</div>';
    const cBtn = document.getElementById('scCreateNewProdBtn');
    if (cBtn) {
      cBtn.onclick = () => {
        finishScannerAndRun(() => {
          if (typeof opts.onCreateProduct === 'function') {
            opts.onCreateProduct(codeStr);
          } else {
            edit({ code: codeStr });
          }
        });
      };
    }
  };

  const renderLookupMatches = () => {
    if (!resultBox || !manualInput) return;
    const q = manualInput.value.trim().toLowerCase();
    if (!q) {
      resultBox.innerHTML =
        '<div class="muted" style="padding:10px">Scan or type barcode, item code, or IMEI to match saved products.</div>';
      return;
    }
    if (mode === 'fill' || mode === 'imei') {
      resultBox.innerHTML = '';
      return;
    }
    const hits = state.products.filter((p) => !p.archived && matchesItemQuery(p, q)).slice(0, 5);
    const serHits = (state.serializedUnits || [])
      .filter((u) => [u.imei1, u.imei2, u.serialNumber].some((x) => String(x || '').toLowerCase().includes(q)))
      .slice(0, 3);

    if (!hits.length && !serHits.length) {
      renderUnknownOffer(manualInput.value.trim());
      return;
    }
    resultBox.innerHTML =
      serHits
        .map(
          (u) =>
            '<button type="button" class="list-row line" data-sc-ser="' +
            esc(u.imei1 || u.serialNumber) +
            '"><span><b>' +
            esc(u.productName || 'Serialized Unit') +
            '</b><br><small class="muted">IMEI/SL: ' +
            esc(u.imei1 || u.serialNumber) +
            ' · ' +
            esc(u.status) +
            '</small></span><span class="status-pill ' +
            (u.status === 'Available' ? 'st-available' : 'st-expired') +
            '">' +
            esc(u.status) +
            '</span></button>'
        )
        .join('') +
      hits
        .map(
          (p) =>
            '<button type="button" class="list-row line" data-sc-prod="' +
            esc(p.id) +
            '"><span><b>' +
            esc(p.name) +
            '</b><br><small class="muted">' +
            esc(p.code || 'No barcode') +
            ' · Stock: ' +
            qtyFmt(p.qty) +
            '</small></span><b>' +
            money(p.sale) +
            '</b></button>'
        )
        .join('');

    document.querySelectorAll('[data-sc-prod]').forEach((b) => {
      b.onclick = async () => {
        const prod = state.products.find((x) => x.id === b.dataset.scProd);
        await finishScannerAndRun(async () => {
          if (typeof opts.onResult === 'function') {
            await opts.onResult(
              prod?.code || manualInput.value.trim(),
              { found: true, product: prod, serializedUnit: null },
              true
            );
          } else if (prod) {
            selected = prod.id;
            go('detail');
          }
        });
      };
    });
    document.querySelectorAll('[data-sc-ser]').forEach((b) => {
      b.onclick = async () => {
        const codeStr = b.dataset.scSer;
        const lookup = await lookupBarcodeInStore(codeStr);
        await finishScannerAndRun(async () => {
          if (typeof opts.onResult === 'function') {
            await opts.onResult(codeStr, lookup, true);
          }
        });
      };
    });
  };

  const handleDetectedCode = async (rawCode) => {
    const codeStr = String(rawCode || '').trim();
    if (!codeStr) return;
    const now = Date.now();
    if (lastBarcodeScan.code === codeStr && now - lastBarcodeScan.time < 1500) {
      return; // Prevent accidental duplicate burst scan
    }
    lastBarcodeScan = { code: codeStr, time: now };
    if (manualInput) manualInput.value = codeStr;
    const stBanner = document.getElementById('scStatusBanner');
    if (stBanner) stBanner.textContent = 'Scanned: ' + codeStr;

    if (mode === 'fill' || mode === 'imei') {
      await finishScannerAndRun(() => {
        if (typeof opts.onCode === 'function') opts.onCode(codeStr);
      });
      return;
    }

    const lookup = await lookupBarcodeInStore(codeStr);
    if (!lookup.found) {
      renderLookupMatches();
      stopCamera();
      return;
    }
    await finishScannerAndRun(async () => {
      if (typeof opts.onResult === 'function') {
        await opts.onResult(codeStr, lookup, true);
      } else if (lookup.product) {
        selected = lookup.product.id;
        go('detail');
      }
    });
  };

  if (manualInput) {
    manualInput.oninput = renderLookupMatches;
    // Support USB / Bluetooth keyboard-wedge barcode scanners (fast input + Enter key)
    manualInput.onkeydown = (e) => {
      if (e.key === 'Enter' && manualInput.value.trim()) {
        e.preventDefault();
        if (typeof form.requestSubmit === 'function') form.requestSubmit();
      }
    };
  }
  renderLookupMatches();

  const startBtn = document.getElementById('scStartCamBtn');
  const switchBtn = document.getElementById('scSwitchCamBtn');
  const torchBtn = document.getElementById('scTorchBtn');

  const startCameraStream = async (preferredDeviceId = null) => {
    stopCamera();
    const wrap = document.getElementById('scVideoWrap');
    const video = document.getElementById('camPreview');
    const stBanner = document.getElementById('scStatusBanner');
    if (!wrap || !video) return;

    try {
      const constraints = preferredDeviceId
        ? { video: { deviceId: { exact: preferredDeviceId } } }
        : { video: { facingMode: { ideal: 'environment' } } };
      camStream = await navigator.mediaDevices.getUserMedia(constraints);
      video.srcObject = camStream;
      wrap.hidden = false;
      await video.play();
      scanLoopActive = true;
      if (stBanner) stBanner.textContent = 'Scanning active — align barcode or QR inside frame.';

      // Check torch capability
      const track = camStream.getVideoTracks()[0];
      const caps = typeof track?.getCapabilities === 'function' ? track.getCapabilities() : {};
      if (torchBtn) {
        torchBtn.hidden = !caps?.torch;
        torchBtn.textContent = 'Flashlight';
        torchBtn.onclick = async () => {
          try {
            torchOn = !torchOn;
            await track.applyConstraints({ advanced: [{ torch: torchOn }] });
            torchBtn.textContent = torchOn ? 'Flashlight: ON' : 'Flashlight';
          } catch {}
        };
      }

      // Check multiple cameras for switching
      if (navigator.mediaDevices?.enumerateDevices) {
        const devs = await navigator.mediaDevices.enumerateDevices();
        videoDevices = devs.filter((d) => d.kind === 'videoinput');
        if (switchBtn) switchBtn.hidden = videoDevices.length <= 1;
      }

      if (hasNativeDetector) {
        let detector;
        try {
          detector = new window.BarcodeDetector({
            formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code', 'itf', 'codabar'],
          });
        } catch {
          detector = new window.BarcodeDetector();
        }
        const tick = async () => {
          if (!scanLoopActive || !modal.open || !camStream) return;
          try {
            const codes = await detector.detect(video);
            if (codes.length && codes[0].rawValue) {
              await handleDetectedCode(codes[0].rawValue);
              return;
            }
          } catch {}
          if (scanLoopActive) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      } else if (hasZXing) {
        zxReader = new window.ZXing.BrowserMultiFormatReader();
        const selectedId = preferredDeviceId || undefined;
        zxReader.decodeFromVideoDevice(selectedId, video, (result) => {
          if (result && result.text && scanLoopActive) {
            handleDetectedCode(result.text);
          }
        });
      } else {
        if (stBanner) stBanner.textContent = 'Live camera preview active; type or use keyboard scanner.';
      }
    } catch {
      stopCamera();
      if (stBanner) stBanner.textContent = 'Camera permission denied or unavailable. Enter barcode manually below.';
    }
  };

  if (startBtn) startBtn.onclick = () => startCameraStream();
  if (switchBtn) {
    switchBtn.onclick = () => {
      if (!videoDevices.length) return;
      activeDeviceIdx = (activeDeviceIdx + 1) % videoDevices.length;
      startCameraStream(videoDevices[activeDeviceIdx].deviceId);
    };
  }
}

function openPrintBarcodeLabelModal(prod) {
  const code = String(prod.code || '').trim();
  if (!code) {
    alert('Generate or enter a barcode on this product first before printing labels.');
    return;
  }
  const hasJsBarcode = typeof window !== 'undefined' && typeof window.JsBarcode === 'function';
  openForm(
    'Printable Barcode Label',
    '<div id="labelCardPreview" style="border:1px dashed #94a3b8;border-radius:10px;padding:14px;text-align:center;background:#fff">' +
      '<div style="font-weight:800;font-size:13px">' +
      esc(state.shop) +
      '</div>' +
      '<div style="font-weight:600;font-size:14px;margin:2px 0 6px">' +
      esc(prod.name) +
      '</div>' +
      '<svg id="barcodeLabelSvg" style="max-width:100%;height:70px"></svg>' +
      '<div style="font-weight:700;font-size:15px;margin-top:4px">' +
      money(prod.sale) +
      (prod.mrp && Number(prod.mrp) > Number(prod.sale)
        ? ' <small class="muted" style="text-decoration:line-through">' + money(prod.mrp) + '</small>'
        : '') +
      '</div></div>' +
      '<label style="margin-top:10px">Number of Labels<input id="labelQtyInput" type="number" min="1" max="40" value="1"></label>',
    () => {
      const copies = Math.max(1, Math.min(40, parseInt(document.getElementById('labelQtyInput')?.value || '1', 10) || 1));
      const svgHtml = document.getElementById('barcodeLabelSvg')?.outerHTML || `<div><b>${esc(code)}</b></div>`;
      const printArea = document.getElementById('printArea');
      if (printArea) {
        printArea.innerHTML =
          '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px">' +
          Array.from({ length: copies })
            .map(
              () =>
                '<div style="border:1px dashed #94a3b8;padding:10px;text-align:center;break-inside:avoid">' +
                '<div style="font-weight:700;font-size:11px">' +
                esc(state.shop) +
                '</div>' +
                '<div style="font-weight:600;font-size:12px">' +
                esc(prod.name) +
                '</div>' +
                svgHtml +
                '<div style="font-weight:700;font-size:12px">' +
                money(prod.sale) +
                '</div></div>'
            )
            .join('') +
          '</div>';
      }
      if (typeof window.print === 'function') window.print();
    },
    { saveLabel: 'Print Label(s)', btnClass: 'primary' }
  );

  const svgEl = document.getElementById('barcodeLabelSvg');
  if (svgEl) {
    if (hasJsBarcode) {
      try {
        const format = /^\d{13}$/.test(code) ? 'EAN13' : /^\d{8}$/.test(code) ? 'EAN8' : 'CODE128';
        window.JsBarcode(svgEl, code, { format, width: 2, height: 50, displayValue: true, fontSize: 13 });
      } catch {
        window.JsBarcode(svgEl, code, { format: 'CODE128', width: 2, height: 50, displayValue: true, fontSize: 13 });
      }
    } else {
      svgEl.innerHTML = `<text x="50%" y="35" text-anchor="middle" font-size="14">${esc(code)}</text>`;
    }
  }
}
