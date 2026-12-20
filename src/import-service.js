import crypto from 'node:crypto';
import * as XLSX from '@e965/xlsx';
import writeXlsxFile from 'write-excel-file/node';
import { HttpError } from './store-service.js';

export const MAX_IMPORT_BYTES = 8 * 1024 * 1024; // 8 MB
export const MAX_IMPORT_ROWS = 5000;

export const IMPORT_FIELDS = [
  { key: 'name', label: 'Item Name *', required: true },
  { key: 'category', label: 'Category', required: false },
  { key: 'code', label: 'Item Code / SKU', required: false },
  { key: 'barcode', label: 'Barcode', required: false },
  { key: 'sale', label: 'Sale Price', required: false },
  { key: 'cost', label: 'Purchase Price', required: false },
  { key: 'qty', label: 'Stock Quantity', required: false },
  { key: 'unit', label: 'Unit', required: false },
  { key: 'gstRate', label: 'GST Rate (%)', required: false },
  { key: 'taxMode', label: 'Tax Mode (With/Without Tax)', required: false },
  { key: 'hsn', label: 'HSN / SAC Code', required: false },
  { key: 'mrp', label: 'MRP', required: false },
  { key: 'kind', label: 'Item Type (Product/Service)', required: false },
  { key: 'brand', label: 'Brand', required: false },
  { key: 'model', label: 'Model', required: false },
  { key: 'variant', label: 'Variant', required: false },
  { key: 'imei1', label: 'IMEI 1', required: false },
  { key: 'imei2', label: 'IMEI 2', required: false },
  { key: 'serialNumber', label: 'Serial Number', required: false },
  { key: 'description', label: 'Description', required: false },
  { key: 'lowStockThreshold', label: 'Min Stock Alert', required: false },
];

const VALID_FIELD_KEYS = new Set(IMPORT_FIELDS.map((f) => f.key));

const HEADER_ALIASES = {
  name: [
    'item name',
    'product name',
    'name',
    'item',
    'particulars',
    'item title',
    'goods description',
  ],
  category: ['category', 'item category', 'product category', 'category name', 'item group', 'group'],
  code: ['item code', 'code', 'sku', 'product code', 'item sku'],
  barcode: ['barcode', 'bar code', 'ean', 'ean 13', 'ean13', 'upc', 'scan code'],
  sale: [
    'sale price',
    'selling price',
    'sales price',
    'sale rate',
    'selling rate',
    'sale price w o tax',
    'sale price with tax',
    'sale',
    'rate',
  ],
  cost: [
    'purchase price',
    'cost price',
    'buy price',
    'purchase rate',
    'purchase price w o tax',
    'purchase price with tax',
    'at price',
    'cost',
    'landing cost',
  ],
  qty: [
    'opening stock qty',
    'opening stock',
    'opening qty',
    'current stock qty',
    'current stock',
    'current qty',
    'available stock',
    'available qty',
    'stock quantity',
    'stock qty',
    'closing quantity',
    'closing qty',
    'closing stock',
    'in stock',
    'quantity',
    'qty',
    'stock',
  ],
  unit: ['unit', 'base unit', 'primary unit', 'uom', 'measuring unit'],
  gstRate: [
    'gst rate',
    'gst',
    'gst percent',
    'gst percentage',
    'tax rate',
    'tax',
    'tax percent',
    'tax percentage',
    'igst rate',
    'tax slab',
  ],
  taxMode: [
    'inclusive of tax',
    'tax inclusive',
    'sale price tax type',
    'tax mode',
    'tax type',
    'tax preference',
    'sale tax type',
    'with tax',
  ],
  hsn: ['hsn', 'hsn code', 'hsn sac', 'hsn sac code', 'sac', 'sac code'],
  mrp: ['mrp', 'max retail price', 'maximum retail price'],
  kind: ['item type', 'product type', 'kind', 'type'],
  brand: ['brand', 'manufacturer', 'make'],
  model: ['model', 'model name', 'model no'],
  variant: ['variant', 'color', 'ram rom', 'storage'],
  imei1: ['imei 1', 'imei1', 'imei', 'imei number', 'imei no'],
  imei2: ['imei 2', 'imei2'],
  serialNumber: ['serial number', 'serial no', 'serial', 'sn'],
  description: ['description', 'desc', 'item description', 'details', 'notes'],
  lowStockThreshold: [
    'min stock',
    'min stock qty',
    'minimum stock qty',
    'minimum stock',
    'low stock',
    'low stock threshold',
  ],
};

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function normalizeHeaderText(val) {
  return String(val ?? '')
    .toLowerCase()
    .replace(/[*:#%()]/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function cellToString(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) {
    return Number.isNaN(v.getTime()) ? '' : v.toISOString().slice(0, 10);
  }
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return '';
    return String(v);
  }
  return String(v).trim();
}

function parseJsonField(val, fallback) {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val);
    } catch {
      return fallback;
    }
  }
  return val;
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function detectColumnMapping(headers) {
  const mapping = {};
  const usedFields = new Set();
  const normalized = headers.map((h) => normalizeHeaderText(h));

  // Pass 1: exact alias matches
  for (let i = 0; i < headers.length; i++) {
    const norm = normalized[i];
    if (!norm) continue;
    for (const field of IMPORT_FIELDS) {
      if (usedFields.has(field.key)) continue;
      const aliases = HEADER_ALIASES[field.key] || [];
      if (aliases.includes(norm)) {
        mapping[headers[i]] = field.key;
        usedFields.add(field.key);
        break;
      }
    }
  }

  // Pass 2: partial/contains alias matches (e.g. "Sale Price(with tax)" or "Tax Rate (%)")
  for (let i = 0; i < headers.length; i++) {
    const rawHeader = headers[i];
    if (mapping[rawHeader]) continue;
    const norm = normalized[i];
    if (!norm) continue;
    for (const field of IMPORT_FIELDS) {
      if (usedFields.has(field.key)) continue;
      const aliases = HEADER_ALIASES[field.key] || [];
      const matched = aliases.some(
        (a) =>
          a.length >= 5 &&
          (norm === a || norm.startsWith(a + ' ') || norm.endsWith(' ' + a) || norm.includes(a))
      );
      if (matched) {
        mapping[rawHeader] = field.key;
        usedFields.add(field.key);
        break;
      }
    }
  }

  return mapping;
}

function detectHeaderRowIndex(rawRows) {
  const scanLimit = Math.min(25, rawRows.length);
  let bestIdx = 0;
  let bestScore = -1;

  for (let r = 0; r < scanLimit; r++) {
    const row = Array.isArray(rawRows[r]) ? rawRows[r] : [];
    const nonEmpty = row.map(cellToString).filter(Boolean);
    if (!nonEmpty.length) continue;
    const detected = detectColumnMapping(nonEmpty);
    const vals = Object.values(detected);
    if (!vals.length) continue;
    // Prefer real multi-column table header rows with an Item Name column over merged title banners
    const score = vals.length * 10 + (vals.includes('name') ? 5 : 0);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = r;
    }
  }

  if (bestScore > 0) return bestIdx;
  const firstNonEmpty = rawRows.findIndex((r) => Array.isArray(r) && r.some((c) => cellToString(c) !== ''));
  return firstNonEmpty >= 0 ? firstNonEmpty : 0;
}

function sheetCellToString(cell) {
  if (!cell || cell.t === 'z') return '';
  if (cell.t === 's' || cell.t === 'str') {
    return String(cell.v ?? '').trim();
  }
  if (cell.t === 'n') {
    if (typeof cell.w === 'string' && /^0\d+$/.test(cell.w.trim())) {
      return cell.w.trim();
    }
    if (Number.isFinite(cell.v)) {
      return String(cell.v);
    }
  }
  if (cell.t === 'b') return cell.v ? 'TRUE' : 'FALSE';
  if (cell.t === 'd') {
    return cell.v instanceof Date && !Number.isNaN(cell.v.getTime())
      ? cell.v.toISOString().slice(0, 10)
      : String(cell.w ?? cell.v ?? '').trim();
  }
  return String(cell.w ?? cell.v ?? '').trim();
}

function extractSheetGrid(sheet) {
  if (!sheet || !sheet['!ref']) return [];
  let range;
  try {
    range = XLSX.utils.decode_range(sheet['!ref']);
  } catch {
    return XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: '' });
  }
  const maxRows = Math.min(range.e.r + 1, MAX_IMPORT_ROWS + 35);
  const maxCols = Math.min(range.e.c + 1, 100);
  const rows = [];
  for (let r = range.s.r; r < maxRows; r++) {
    const arr = [];
    for (let c = range.s.c; c < maxCols; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      arr.push(sheetCellToString(sheet[addr]));
    }
    rows.push(arr);
  }
  return rows;
}

export function validateUploadFormat(buf, cleanName, mimeType = '') {
  const extMatch = cleanName.match(/\.(xlsx|xls|csv)$/i);
  if (!extMatch) {
    throw new HttpError(400, 'Only .xlsx, .xls, and .csv files are supported.');
  }
  const ext = extMatch[1].toLowerCase();
  const mime = String(mimeType || '').trim().toLowerCase().split(';')[0];

  const allowedMimes = new Set([
    '',
    'application/octet-stream',
    'application/vnd.ms-excel',
    'application/msexcel',
    'application/x-msexcel',
    'application/x-dos_ms_excel',
    'application/xls',
    'application/excel',
    'application/x-excel',
    'application/x-ole-storage',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/zip',
    'text/csv',
    'application/csv',
    'application/x-csv',
    'text/plain',
    'text/html',
    'application/xml',
    'text/xml',
  ]);
  if (!allowedMimes.has(mime)) {
    throw new HttpError(
      400,
      `Unsupported file MIME type "${mime}". Please upload a valid .xlsx, .xls, or .csv file.`
    );
  }

  // Reject disguised binary files (e.g. PDF, PNG, JPEG, ZIP for .xls)
  const head4 = buf.subarray(0, 4);
  const headAscii = head4.toString('ascii');
  if (
    headAscii === '%PDF' ||
    (head4[0] === 0x89 && head4[1] === 0x50) || // PNG
    (head4[0] === 0xff && head4[1] === 0xd8) || // JPEG
    headAscii.startsWith('GIF8')
  ) {
    throw new HttpError(
      400,
      `The file "${cleanName}" is not a valid spreadsheet. Please export directly from Vyapar as Excel (.xls/.xlsx) or CSV.`
    );
  }
  if (ext === 'xlsx' && headAscii.slice(0, 2) !== 'PK') {
    throw new HttpError(
      400,
      `The file "${cleanName}" is not a valid .xlsx workbook. If it is a CSV or legacy .xls file, save it with the matching extension.`
    );
  }
}

export function decodeBase64File(fileBase64) {
  const raw = String(fileBase64 || '').trim();
  if (!raw) throw new HttpError(400, 'Upload an Excel (.xlsx, .xls) or CSV file.');
  const clean = raw.includes(';base64,') ? raw.slice(raw.indexOf(';base64,') + 8) : raw;
  const buf = Buffer.from(clean, 'base64');
  if (!buf.length) throw new HttpError(400, 'The uploaded file is empty.');
  if (buf.length > MAX_IMPORT_BYTES) {
    throw new HttpError(400, 'Import file exceeds the 8 MB limit.');
  }
  return buf;
}

export function parseSpreadsheetUpload({ fileName, fileBase64, fileBuffer, mimeType = '', sheetName = '' }) {
  const cleanName = String(fileName || '').trim();
  if (!cleanName || !/\.(xlsx|xls|csv)$/i.test(cleanName)) {
    throw new HttpError(400, 'Only .xlsx, .xls, and .csv files are supported.');
  }

  let buf;
  if (Buffer.isBuffer(fileBuffer)) {
    buf = fileBuffer;
  } else if (fileBuffer instanceof Uint8Array) {
    buf = Buffer.from(fileBuffer);
  } else {
    buf = decodeBase64File(fileBase64);
  }
  if (!buf.length) {
    throw new HttpError(400, 'The uploaded file is empty.');
  }
  if (buf.length > MAX_IMPORT_BYTES) {
    throw new HttpError(400, 'Import file exceeds the 8 MB limit.');
  }

  validateUploadFormat(buf, cleanName, mimeType);

  let workbook;
  try {
    workbook = XLSX.read(buf, { type: 'buffer', cellDates: false, raw: true });
  } catch (err) {
    throw new HttpError(
      400,
      `Could not read "${cleanName}": ${err?.message || 'Unsupported or corrupted Excel format'}`
    );
  }

  const sheetNames = Array.isArray(workbook?.SheetNames) ? workbook.SheetNames : [];
  if (!sheetNames.length) {
    throw new HttpError(400, 'The uploaded workbook contains no worksheets.');
  }

  const gridsBySheet = new Map();
  for (const sn of sheetNames) {
    gridsBySheet.set(sn, extractSheetGrid(workbook.Sheets[sn]));
  }

  const selectedSheet =
    sheetName && sheetNames.includes(sheetName)
      ? sheetName
      : sheetNames.find((sn) =>
          (gridsBySheet.get(sn) || []).some((r) => Array.isArray(r) && r.some((c) => cellToString(c) !== ''))
        ) || sheetNames[0];

  const rawRows = gridsBySheet.get(selectedSheet) || [];
  if (!rawRows.length) {
    throw new HttpError(400, `Worksheet "${selectedSheet}" is empty.`);
  }
  if (rawRows.length > MAX_IMPORT_ROWS + 30) {
    throw new HttpError(400, `Maximum ${MAX_IMPORT_ROWS} rows can be imported at one time.`);
  }

  const headerRowIndex = detectHeaderRowIndex(rawRows);
  const rawHeaderRow = Array.isArray(rawRows[headerRowIndex]) ? rawRows[headerRowIndex] : [];
  const usedHeaderNames = new Map();
  const headers = [];

  for (let c = 0; c < rawHeaderRow.length; c++) {
    const base = cellToString(rawHeaderRow[c]) || `Column ${c + 1}`;
    if (DANGEROUS_KEYS.has(base)) continue;
    const count = (usedHeaderNames.get(base) || 0) + 1;
    usedHeaderNames.set(base, count);
    headers.push(count > 1 ? `${base} (${count})` : base);
  }

  if (!headers.length) {
    throw new HttpError(400, 'Could not find column headers in the uploaded file.');
  }

  const detectedMapping = detectColumnMapping(headers);
  const nameCol = Object.keys(detectedMapping).find((k) => detectedMapping[k] === 'name');
  const codeCol = Object.keys(detectedMapping).find((k) => detectedMapping[k] === 'code');
  const barCol = Object.keys(detectedMapping).find((k) => detectedMapping[k] === 'barcode');
  const catCol = Object.keys(detectedMapping).find((k) => detectedMapping[k] === 'category');
  const hsnCol = Object.keys(detectedMapping).find((k) => detectedMapping[k] === 'hsn');

  const rows = [];
  for (let r = headerRowIndex + 1; r < rawRows.length; r++) {
    const arr = Array.isArray(rawRows[r]) ? rawRows[r] : [];
    const obj = Object.create(null);
    let hasValue = false;
    for (let c = 0; c < headers.length; c++) {
      const val = cellToString(arr[c]);
      if (val !== '') hasValue = true;
      obj[headers[c]] = val;
    }
    if (!hasValue) continue;

    // Auto-skip trailing summary rows exported by Vyapar (e.g., "Total" / "Grand Total" with no item code/barcode/category/HSN)
    const rawName = nameCol ? String(obj[nameCol] || '').trim().toLowerCase() : '';
    if (
      (rawName === 'total' || rawName === 'grand total') &&
      !(codeCol && obj[codeCol]) &&
      !(barCol && obj[barCol]) &&
      !(catCol && obj[catCol]) &&
      !(hsnCol && obj[hsnCol])
    ) {
      continue;
    }

    rows.push({
      rowNumber: r + 1, // 1-based spreadsheet row number
      raw: { ...obj },
    });
    if (rows.length > MAX_IMPORT_ROWS) {
      throw new HttpError(400, `Maximum ${MAX_IMPORT_ROWS} item rows supported per upload.`);
    }
  }

  if (!rows.length) {
    throw new HttpError(400, 'No item data rows were found below the column headers.');
  }

  return {
    fileName: cleanName,
    sheetNames,
    selectedSheet,
    headerRowIndex: headerRowIndex + 1,
    headers,
    detectedMapping,
    fields: IMPORT_FIELDS,
    totalRows: rows.length,
    sampleRows: rows.slice(0, 5),
    rows,
  };
}

function parseMoneyInput(val, label) {
  if (val === undefined || val === null || String(val).trim() === '') {
    return { present: false, value: 0, error: '' };
  }
  const cleaned = String(val)
    .replace(/[₹,\s]/g, '')
    .replace(/^rs\.?/i, '');
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return { present: true, value: 0, error: `Invalid ${label}: "${val}"` };
  if (n < 0) return { present: true, value: 0, error: `${label} cannot be negative` };
  return { present: true, value: round2(n), error: '' };
}

function parseIntInput(val, label, { allowZero = true, allowNegative = false } = {}) {
  if (val === undefined || val === null || String(val).trim() === '') {
    return { present: false, value: 0, error: '' };
  }
  const cleaned = String(val).replace(/[,\s]/g, '');
  const n = Number(cleaned);
  if (!Number.isFinite(n) || !Number.isInteger(n)) {
    return { present: true, value: 0, error: `${label} must be a whole number (got "${val}")` };
  }
  if ((!allowNegative && n < 0) || (!allowZero && n === 0)) {
    return { present: true, value: 0, error: `${label} cannot be negative` };
  }
  return { present: true, value: n, error: '' };
}

function parseGstRateInput(val) {
  if (val === undefined || val === null || String(val).trim() === '') {
    return { present: false, value: 0, error: '' };
  }
  const s = String(val).trim();
  if (/^(none|nil|exempt|exempted|na|n\/a|-)$/i.test(s)) {
    return { present: true, value: 0, error: '' };
  }
  const match = s.match(/(\d+(?:\.\d+)?)/);
  if (!match) {
    return { present: true, value: 0, error: `Invalid GST rate: "${s}"` };
  }
  const num = Number(match[1]);
  if (!Number.isFinite(num) || num < 0 || num > 100) {
    return { present: true, value: 0, error: `GST rate must be between 0 and 100` };
  }
  return { present: true, value: round2(num), error: '' };
}

function parseTaxModeInput(val) {
  if (val === undefined || val === null || String(val).trim() === '') {
    return { present: false, value: 'Without tax' };
  }
  const s = String(val).trim().toLowerCase();
  if (
    s.includes('with') ||
    s.includes('inclusive') ||
    s === 'yes' ||
    s === 'y' ||
    s === 'true' ||
    s === '1'
  ) {
    return { present: true, value: 'With tax' };
  }
  return { present: true, value: 'Without tax' };
}

function extractMappedValues(rowObj, mapping) {
  const mapped = {};
  const mappedFieldSet = new Set();
  for (const [col, target] of Object.entries(mapping || {})) {
    if (!target || !VALID_FIELD_KEYS.has(target) || DANGEROUS_KEYS.has(col)) continue;
    mappedFieldSet.add(target);
    const cellVal = cellToString(rowObj[col]);
    if (mapped[target] === undefined || (mapped[target] === '' && cellVal !== '')) {
      mapped[target] = cellVal;
    }
  }
  return { mapped, mappedFieldSet };
}

function sanitizeMapping(mapping) {
  const clean = {};
  const usedTargets = new Set();
  if (!mapping || typeof mapping !== 'object') return clean;
  for (const [col, target] of Object.entries(mapping)) {
    if (!col || DANGEROUS_KEYS.has(col) || !VALID_FIELD_KEYS.has(target)) continue;
    if (usedTargets.has(target)) continue;
    usedTargets.add(target);
    clean[col] = target;
  }
  return clean;
}

export async function analyzeInventoryImport(db, { rows, mapping, mode = 'skip' }) {
  if (!Array.isArray(rows) || !rows.length) {
    throw new HttpError(400, 'No rows provided for import preview.');
  }
  if (rows.length > MAX_IMPORT_ROWS) {
    throw new HttpError(400, `Maximum ${MAX_IMPORT_ROWS} rows can be imported at once.`);
  }

  const cleanMode = mode === 'update' ? 'update' : 'skip';
  const cleanMapping = sanitizeMapping(mapping);
  if (!Object.values(cleanMapping).includes('name')) {
    throw new HttpError(400, 'Map at least the "Item Name" column before previewing.');
  }

  const [prodRes, serRes] = await Promise.all([
    db.query('SELECT * FROM products ORDER BY sort_order ASC'),
    db.query('SELECT id, product_id, imei1, imei2, serial_number FROM serialized_units'),
  ]);

  const byCode = new Map();
  const byName = new Map();
  for (const p of prodRes.rows) {
    const codes = [p.code, ...parseJsonField(p.extra_barcodes, [])]
      .map((c) => String(c || '').trim().toLowerCase())
      .filter(Boolean);
    for (const c of codes) {
      if (!byCode.has(c)) byCode.set(c, p);
    }
    const nm = String(p.name || '').trim().toLowerCase();
    if (nm && !byName.has(nm)) byName.set(nm, p);
  }

  const dbSerials = new Map();
  for (const s of serRes.rows) {
    for (const val of [s.imei1, s.imei2, s.serial_number]) {
      const k = String(val || '').trim().toLowerCase();
      if (k) dbSerials.set(k, s);
    }
  }

  const seenFileBarcodes = new Map();
  const seenFileSerials = new Map();
  const seenFileNames = new Map();

  const evaluated = [];
  const counts = {
    total: rows.length,
    valid: 0,
    update: 0,
    duplicate: 0,
    invalid: 0,
    overwriteCount: 0,
  };

  for (let i = 0; i < rows.length; i++) {
    const entry = rows[i];
    const rowNumber = Number(entry?.rowNumber || i + 2);
    const rawObj = entry?.raw && typeof entry.raw === 'object' ? entry.raw : entry;
    const { mapped, mappedFieldSet } = extractMappedValues(rawObj, cleanMapping);

    const reasons = [];
    const name = String(mapped.name || '').trim();
    if (!name) {
      reasons.push('Missing Item Name');
    } else if (name.length > 150) {
      reasons.push('Item Name exceeds 150 characters');
    }

    const rawItemCode = String(mapped.code || '').trim();
    const rawBarcode = String(mapped.barcode || '').trim();
    const primaryCode = rawBarcode || rawItemCode;
    const extraBarcodes =
      rawBarcode && rawItemCode && rawBarcode.toLowerCase() !== rawItemCode.toLowerCase()
        ? [rawItemCode]
        : [];
    const rowCodes = [primaryCode, ...extraBarcodes].filter(Boolean);

    const saleParsed = parseMoneyInput(mapped.sale, 'Sale Price');
    const costParsed = parseMoneyInput(mapped.cost, 'Purchase Price');
    const mrpParsed = parseMoneyInput(mapped.mrp, 'MRP');
    const qtyParsed = parseIntInput(mapped.qty, 'Stock Quantity', { allowNegative: true });
    const minStockParsed = parseIntInput(mapped.lowStockThreshold, 'Min Stock Alert');
    const gstParsed = parseGstRateInput(mapped.gstRate);
    const taxModeParsed = parseTaxModeInput(mapped.taxMode);

    for (const pErr of [saleParsed.error, costParsed.error, mrpParsed.error, qtyParsed.error, minStockParsed.error, gstParsed.error]) {
      if (pErr) reasons.push(pErr);
    }

    const imei1 = String(mapped.imei1 || '').trim();
    const imei2 = String(mapped.imei2 || '').trim();
    const serialNumber = String(mapped.serialNumber || '').trim();
    const rowSerials = [imei1, imei2, serialNumber].filter(Boolean);
    if (imei1 && imei2 && imei1.toLowerCase() === imei2.toLowerCase()) {
      reasons.push('IMEI 1 and IMEI 2 cannot be identical');
    }

    // Within-file duplicate checks
    for (const c of rowCodes) {
      const low = c.toLowerCase();
      if (seenFileBarcodes.has(low)) {
        reasons.push(`Duplicate barcode/code "${c}" (already seen at row ${seenFileBarcodes.get(low)})`);
      } else {
        seenFileBarcodes.set(low, rowNumber);
      }
    }

    for (const s of rowSerials) {
      const low = s.toLowerCase();
      if (seenFileSerials.has(low)) {
        reasons.push(`Duplicate IMEI/Serial "${s}" (already seen at row ${seenFileSerials.get(low)})`);
      } else {
        seenFileSerials.set(low, rowNumber);
      }
    }

    // Existing DB serial/IMEI collision check
    for (const s of rowSerials) {
      const low = s.toLowerCase();
      if (dbSerials.has(low)) {
        reasons.push(`IMEI/Serial "${s}" already exists in inventory`);
      }
    }

    // Match against existing DB product
    let matchedProd = null;
    let codeConflictProd = null;
    for (const c of rowCodes) {
      const hit = byCode.get(c.toLowerCase());
      if (hit) {
        if (!matchedProd) matchedProd = hit;
        else if (matchedProd.id !== hit.id) codeConflictProd = hit;
      }
    }
    const nameMatchProd = name ? byName.get(name.toLowerCase()) : null;
    if (!matchedProd && nameMatchProd) {
      matchedProd = nameMatchProd;
    } else if (matchedProd && nameMatchProd && matchedProd.id !== nameMatchProd.id && cleanMode === 'update') {
      codeConflictProd = nameMatchProd;
    }

    if (codeConflictProd) {
      reasons.push(`Barcode/Code conflict between "${matchedProd.name}" and "${codeConflictProd.name}"`);
    }

    // Within-file name duplicate check (when not uniquely disambiguated by barcode)
    if (name && !rowCodes.length) {
      const lowName = name.toLowerCase();
      if (seenFileNames.has(lowName)) {
        reasons.push(`Duplicate Item Name "${name}" without distinct barcode (row ${seenFileNames.get(lowName)})`);
      } else {
        seenFileNames.set(lowName, rowNumber);
      }
    } else if (name) {
      const lowName = name.toLowerCase();
      if (!seenFileNames.has(lowName)) seenFileNames.set(lowName, rowNumber);
    }

    const kindVal = String(mapped.kind || '').trim().toLowerCase() === 'service' ? 'Service' : 'Product';
    const parsedItem = {
      name,
      category: String(mapped.category || '').trim(),
      code: primaryCode,
      extraBarcodes,
      sale: saleParsed.value,
      cost: costParsed.value,
      qty: qtyParsed.value,
      unit: String(mapped.unit || '').trim() || 'Piece',
      gstRate: gstParsed.value,
      basis: taxModeParsed.value,
      hsn: String(mapped.hsn || '').trim(),
      mrp: mrpParsed.value,
      kind: kindVal,
      brand: String(mapped.brand || '').trim(),
      model: String(mapped.model || '').trim(),
      variant: String(mapped.variant || '').trim(),
      imei1,
      imei2,
      serialNumber,
      description: String(mapped.description || '').trim(),
      lowStockThreshold: minStockParsed.present ? minStockParsed.value : 3,
      hasExplicitSale: saleParsed.present,
      hasExplicitCost: costParsed.present,
      hasExplicitMrp: mrpParsed.present,
      hasExplicitQty: qtyParsed.present,
      mappedFields: [...mappedFieldSet],
    };

    let status = 'valid';
    let willOverwritePricesOrStock = false;

    if (reasons.length > 0) {
      status = 'invalid';
      counts.invalid += 1;
    } else if (matchedProd) {
      if (cleanMode === 'skip') {
        status = 'duplicate';
        counts.duplicate += 1;
        reasons.push(`Matches existing product "${matchedProd.name}" (will skip)`);
      } else {
        status = 'update';
        counts.update += 1;
        const changes = [];
        if (saleParsed.present && round2(matchedProd.sale) !== parsedItem.sale) {
          changes.push(`Sale price ${round2(matchedProd.sale)} -> ${parsedItem.sale}`);
        }
        if (costParsed.present && round2(matchedProd.cost) !== parsedItem.cost) {
          changes.push(`Purchase price ${round2(matchedProd.cost)} -> ${parsedItem.cost}`);
        }
        if (mrpParsed.present && round2(matchedProd.mrp || 0) !== parsedItem.mrp) {
          changes.push(`MRP ${round2(matchedProd.mrp || 0)} -> ${parsedItem.mrp}`);
        }
        if (qtyParsed.present && Number(matchedProd.qty || 0) !== parsedItem.qty) {
          changes.push(`Stock ${Number(matchedProd.qty || 0)} -> ${parsedItem.qty}`);
        }
        if (changes.length > 0) {
          willOverwritePricesOrStock = true;
          counts.overwriteCount += 1;
          reasons.push(`Will overwrite existing ${changes.join(', ')}`);
        } else {
          reasons.push(`Matches existing product "${matchedProd.name}" (metadata update)`);
        }
        if (matchedProd.archived) {
          reasons.push('Note: Existing item is currently archived');
        }
      }
    } else {
      status = 'valid';
      counts.valid += 1;
    }

    evaluated.push({
      rowNumber,
      status,
      reasons,
      willOverwritePricesOrStock,
      existingProduct: matchedProd
        ? {
            id: matchedProd.id,
            name: matchedProd.name,
            code: matchedProd.code || '',
            sale: Number(matchedProd.sale),
            cost: Number(matchedProd.cost),
            qty: Number(matchedProd.qty),
            archived: Boolean(matchedProd.archived),
          }
        : null,
      parsed: parsedItem,
    });
  }

  return {
    mode: cleanMode,
    mapping: cleanMapping,
    counts,
    requiresOverwriteConfirmation: cleanMode === 'update' && counts.overwriteCount > 0,
    rows: evaluated,
  };
}

export async function executeInventoryImport(
  db,
  { rows, mapping, mode = 'skip', confirmOverwrite = false, fileName = 'inventory-import', actor = 'owner' }
) {
  const analysis = await analyzeInventoryImport(db, { rows, mapping, mode });

  if (analysis.requiresOverwriteConfirmation && confirmOverwrite !== true) {
    throw new HttpError(
      400,
      'Explicit confirmation is required before overwriting existing prices or stock quantities.'
    );
  }

  const actionableCount = analysis.counts.valid + (analysis.mode === 'update' ? analysis.counts.update : 0);
  if (actionableCount === 0) {
    throw new HttpError(400, 'No valid or updatable items found to import.');
  }

  return db.withTransaction(async (tx) => {
    const batchId = `imp-${crypto.randomUUID().slice(0, 8)}`;
    const today = new Date().toISOString().slice(0, 10);
    const importedIds = [];
    const updatedIds = [];
    const summary = {
      total: analysis.counts.total,
      imported: 0,
      updated: 0,
      skipped: analysis.counts.duplicate,
      invalid: analysis.counts.invalid,
      serialsAdded: 0,
    };

    for (const row of analysis.rows) {
      if (row.status === 'invalid' || row.status === 'duplicate') continue;
      const p = row.parsed;
      const mappedSet = new Set(p.mappedFields || []);

      if (row.status === 'valid') {
        const id = `pr-${crypto.randomUUID().slice(0, 8)}`;
        await tx.query(
          `INSERT INTO products
             (id, name, code, extra_barcodes, category, brand, model, variant, description,
              sale, cost, qty, kind, unit, hsn, mrp, basis, tax_rate, low_stock_threshold)
           VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9,
                   $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)`,
          [
            id,
            p.name,
            p.code,
            JSON.stringify(p.extraBarcodes || []),
            p.category,
            p.brand,
            p.model,
            p.variant,
            p.description,
            round2(p.sale),
            round2(p.cost),
            p.qty,
            p.kind,
            p.unit,
            p.hsn,
            round2(p.mrp),
            p.basis,
            round2(p.gstRate),
            p.lowStockThreshold,
          ]
        );

        if (p.qty !== 0) {
          await tx.query(
            `INSERT INTO stock_logs (product_id, product_name, type, change, log_date, unit_price, total_amount, reason)
             VALUES ($1, $2, 'Opening stock', $3, $4, $5, $6, $7)`,
            [
              id,
              p.name,
              p.qty,
              Date.now(),
              round2(p.cost),
              round2(Math.abs(p.qty) * p.cost),
              `Bulk import (${fileName})`,
            ]
          );
        }

        if (p.imei1 || p.serialNumber) {
          const serId = `ser-${crypto.randomUUID().slice(0, 8)}`;
          await tx.query(
            `INSERT INTO serialized_units
               (id, product_id, product_name, brand, model, variant, imei1, imei2, serial_number,
                status, purchase_date, unit_cost, notes)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'Available', $10, $11, $12)`,
            [
              serId,
              id,
              p.name,
              p.brand,
              p.model,
              p.variant,
              p.imei1,
              p.imei2,
              p.serialNumber,
              today,
              round2(p.cost),
              `Imported (${fileName})`,
            ]
          );
          summary.serialsAdded += 1;
        }

        summary.imported += 1;
        importedIds.push(id);
        continue;
      }

      if (row.status === 'update' && row.existingProduct) {
        const curRes = await tx.query('SELECT * FROM products WHERE id = $1 FOR UPDATE', [
          row.existingProduct.id,
        ]);
        const cur = curRes.rows[0];
        if (!cur) throw new HttpError(404, `Existing product "${row.existingProduct.name}" disappeared.`);

        const nextCode = mappedSet.has('barcode') || mappedSet.has('code') ? p.code || cur.code : cur.code;
        const curExtras = parseJsonField(cur.extra_barcodes, []);
        const nextExtras =
          p.extraBarcodes && p.extraBarcodes.length
            ? [...new Set([...curExtras, ...p.extraBarcodes].filter((x) => x.toLowerCase() !== String(nextCode || '').toLowerCase()))]
            : curExtras;
        const nextCategory = mappedSet.has('category') ? p.category : cur.category;
        const nextBrand = mappedSet.has('brand') ? p.brand : cur.brand;
        const nextModel = mappedSet.has('model') ? p.model : cur.model;
        const nextVariant = mappedSet.has('variant') ? p.variant : cur.variant;
        const nextDesc = mappedSet.has('description') ? p.description : cur.description;
        const nextSale = p.hasExplicitSale ? round2(p.sale) : Number(cur.sale);
        const nextCost = p.hasExplicitCost ? round2(p.cost) : Number(cur.cost);
        const nextMrp = p.hasExplicitMrp ? round2(p.mrp) : Number(cur.mrp || 0);
        const nextQty = p.hasExplicitQty ? p.qty : Number(cur.qty);
        const nextUnit = mappedSet.has('unit') && p.unit ? p.unit : cur.unit;
        const nextHsn = mappedSet.has('hsn') ? p.hsn : cur.hsn;
        const nextBasis = mappedSet.has('taxMode') ? p.basis : cur.basis;
        const nextTaxRate = mappedSet.has('gstRate') ? round2(p.gstRate) : Number(cur.tax_rate || 0);
        const nextLowStock = mappedSet.has('lowStockThreshold') ? p.lowStockThreshold : Number(cur.low_stock_threshold ?? 3);

        await tx.query(
          `UPDATE products
           SET name = $2, code = $3, extra_barcodes = $4::jsonb, category = $5,
               brand = $6, model = $7, variant = $8, description = $9,
               sale = $10, cost = $11, qty = $12, unit = $13, hsn = $14,
               mrp = $15, basis = $16, tax_rate = $17, low_stock_threshold = $18,
               updated_at = NOW()
           WHERE id = $1`,
          [
            cur.id,
            p.name,
            nextCode,
            JSON.stringify(nextExtras),
            nextCategory,
            nextBrand,
            nextModel,
            nextVariant,
            nextDesc,
            nextSale,
            nextCost,
            nextQty,
            nextUnit,
            nextHsn,
            nextMrp,
            nextBasis,
            nextTaxRate,
            nextLowStock,
          ]
        );

        const qtyDelta = nextQty - Number(cur.qty || 0);
        if (p.hasExplicitQty && qtyDelta !== 0) {
          await tx.query(
            `INSERT INTO stock_logs (product_id, product_name, type, change, log_date, unit_price, total_amount, reason)
             VALUES ($1, $2, 'Stock import update', $3, $4, $5, $6, $7)`,
            [
              cur.id,
              p.name,
              qtyDelta,
              Date.now(),
              nextCost,
              round2(Math.abs(qtyDelta) * nextCost),
              `Bulk import update (${fileName})`,
            ]
          );
        }

        if (p.imei1 || p.serialNumber) {
          const serId = `ser-${crypto.randomUUID().slice(0, 8)}`;
          await tx.query(
            `INSERT INTO serialized_units
               (id, product_id, product_name, brand, model, variant, imei1, imei2, serial_number,
                status, purchase_date, unit_cost, notes)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'Available', $10, $11, $12)`,
            [
              serId,
              cur.id,
              p.name,
              nextBrand,
              nextModel,
              nextVariant,
              p.imei1,
              p.imei2,
              p.serialNumber,
              today,
              nextCost,
              `Imported (${fileName})`,
            ]
          );
          summary.serialsAdded += 1;
        }

        summary.updated += 1;
        updatedIds.push(cur.id);
      }
    }

    await tx.query(
      `INSERT INTO audit_logs (entity_type, entity_id, action, actor, details_json)
       VALUES ('inventory_import', $1, 'bulk_import', $2, $3::jsonb)`,
      [
        batchId,
        actor,
        JSON.stringify({
          fileName,
          mode: analysis.mode,
          confirmOverwrite: Boolean(confirmOverwrite),
          summary,
          importedIds,
          updatedIds,
        }),
      ]
    );

    return {
      batchId,
      summary,
      importedIds,
      updatedIds,
    };
  });
}

export async function generateImportTemplateBuffer() {
  const headersRow = [
    { value: 'Item Name*', fontWeight: 'bold' },
    { value: 'Category', fontWeight: 'bold' },
    { value: 'Item Code', fontWeight: 'bold' },
    { value: 'Barcode', fontWeight: 'bold' },
    { value: 'Sale Price', fontWeight: 'bold' },
    { value: 'Purchase Price', fontWeight: 'bold' },
    { value: 'Opening Stock Qty', fontWeight: 'bold' },
    { value: 'Unit', fontWeight: 'bold' },
    { value: 'GST Rate (%)', fontWeight: 'bold' },
    { value: 'Tax Mode', fontWeight: 'bold' },
    { value: 'HSN Code', fontWeight: 'bold' },
    { value: 'MRP', fontWeight: 'bold' },
    { value: 'Brand', fontWeight: 'bold' },
    { value: 'Model', fontWeight: 'bold' },
    { value: 'Variant', fontWeight: 'bold' },
    { value: 'IMEI 1', fontWeight: 'bold' },
    { value: 'IMEI 2', fontWeight: 'bold' },
    { value: 'Serial Number', fontWeight: 'bold' },
    { value: 'Description', fontWeight: 'bold' },
    { value: 'Min Stock Alert', fontWeight: 'bold' },
  ];

  const guideData = [
    [{ value: 'Column Name', fontWeight: 'bold' }, { value: 'Required / Notes', fontWeight: 'bold' }],
    [{ value: 'Item Name*' }, { value: 'Required product name (max 150 chars).' }],
    [{ value: 'Category' }, { value: 'Optional product category (e.g. Mobiles, Chargers, Audio).' }],
    [{ value: 'Item Code / Barcode' }, { value: 'Optional SKU and barcode; duplicates are blocked automatically.' }],
    [{ value: 'Sale Price / Purchase Price / MRP' }, { value: 'Optional numeric prices (0 or positive).' }],
    [{ value: 'Opening Stock Qty' }, { value: 'Whole number stock quantity. Creates opening stock log without fake bills.' }],
    [{ value: 'GST Rate (%) / Tax Mode' }, { value: 'Numeric GST % (e.g. 0, 5, 12, 18, 28). Tax Mode: With Tax or Without Tax.' }],
    [{ value: 'IMEI 1 / IMEI 2 / Serial Number' }, { value: 'Optional serialized identifiers; duplicates are blocked automatically.' }],
  ];

  return writeXlsxFile([
    {
      sheet: 'Items',
      data: [headersRow],
      columns: headersRow.map(() => ({ width: 20 })),
    },
    {
      sheet: 'Instructions',
      data: guideData,
      columns: [{ width: 32 }, { width: 64 }],
    },
  ]).toBuffer();
}
