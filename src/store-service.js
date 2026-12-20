import crypto from 'node:crypto';
import {
  WARRANTY_TYPES,
  WARRANTY_UNITS,
  applySerializedAndWarrantiesOnTx,
  reverseSerializedAndWarrantiesOnTx,
  logAudit,
  mapWarranty,
  mapSerializedUnit,
  findSerializedUnitByCode,
  todayIstIso,
} from './warranty-service.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const VALID_ENTRY_TYPES = new Set([
  'Sale',
  'Sale Order',
  'Credit Note',
  'Purchase',
  'Purchase Order',
  'Debit Note',
  'Expense',
  'Take Payment',
  'Pay Party',
]);
const TRADE_TYPES = new Set([
  'Sale',
  'Sale Order',
  'Credit Note',
  'Purchase',
  'Purchase Order',
  'Debit Note',
]);
const VALID_CHANNELS = new Set([
  'Cash',
  'Bank',
  'Credit',
  'UPI',
  'Card',
  'Cheque',
  'Multiple',
  'Partial',
]);
const ID_PATTERN = /^[\w-]+$/;
const DEFAULT_SHOP_NAME = 'BISMILLAH MOBILES';
const DEFAULT_SHOP_PHONE = '+91 9486475357';
const DEFAULT_WEBSITE_URL = 'https://bismillahmobiles.in/';
const DEFAULT_THANK_YOU = 'Thank you for shopping with Bismillah Mobiles!';
const DEFAULT_EXPENSE_CATEGORIES = [
  'Rent',
  'Electricity',
  'Salary',
  'Transport',
  'Internet',
  'Maintenance',
  'Miscellaneous',
];

function ean13CheckDigit(digits12) {
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const d = Number(digits12[i]);
    sum += i % 2 === 0 ? d : d * 3;
  }
  return String((10 - (sum % 10)) % 10);
}

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

function nowTimeIndia() {
  try {
    return new Date().toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return new Date().toTimeString().slice(0, 5);
  }
}

function normalizeStateName(val) {
  return String(val || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function normalizeInvoicePrefix(raw) {
  const clean = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9/-]/g, '')
    .slice(0, 12);
  return clean || 'INV';
}

function buildGstSummary(items) {
  const buckets = new Map();
  for (const it of items) {
    const rate = round2(Number(it.taxRate || 0));
    const key = String(rate);
    const cur = buckets.get(key) || {
      taxRate: rate,
      taxableAmount: 0,
      cgstRate: round2(Number(it.cgstRate || 0)),
      cgstAmount: 0,
      sgstRate: round2(Number(it.sgstRate || 0)),
      sgstAmount: 0,
      igstRate: round2(Number(it.igstRate || 0)),
      igstAmount: 0,
      totalTax: 0,
    };
    cur.taxableAmount = round2(cur.taxableAmount + Number(it.taxableAmount || 0));
    cur.cgstAmount = round2(cur.cgstAmount + Number(it.cgstAmount || 0));
    cur.sgstAmount = round2(cur.sgstAmount + Number(it.sgstAmount || 0));
    cur.igstAmount = round2(cur.igstAmount + Number(it.igstAmount || 0));
    cur.totalTax = round2(cur.totalTax + Number(it.taxAmount || 0));
    if (Number(it.cgstRate || 0) > 0) cur.cgstRate = round2(Number(it.cgstRate));
    if (Number(it.sgstRate || 0) > 0) cur.sgstRate = round2(Number(it.sgstRate));
    if (Number(it.igstRate || 0) > 0) cur.igstRate = round2(Number(it.igstRate));
    buckets.set(key, cur);
  }
  return [...buckets.values()].sort((a, b) => a.taxRate - b.taxRate);
}

function todayIso() {
  return new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}

function isValidPhoto(photo) {
  if (!photo) return true;
  if (typeof photo !== 'string') return false;
  if (photo.length > 1_100_000) return false;
  return /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(photo);
}

function normalizeAttachments(list) {
  if (!Array.isArray(list)) return [];
  if (list.length > 5) {
    throw new HttpError(400, 'Maximum 5 attachments allowed per transaction.');
  }
  return list.map((a) => {
    if (!a || typeof a !== 'object') throw new HttpError(400, 'Invalid attachment.');
    const name = String(a.name || 'file').slice(0, 120);
    const type = String(a.type || 'application/octet-stream').slice(0, 80);
    const data = String(a.data || '');
    if (data.length > 1_500_000) {
      throw new HttpError(400, `Attachment "${name}" exceeds 1 MB limit.`);
    }
    if (data && !/^data:[a-z0-9/+.-]+;base64,[A-Za-z0-9+/=]+$/i.test(data)) {
      throw new HttpError(400, `Attachment "${name}" has an invalid format.`);
    }
    return { name, type, size: Number(a.size || 0), data };
  });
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

function mapProduct(row) {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    extraBarcodes: parseJsonField(row.extra_barcodes, []),
    category: row.category,
    brand: row.brand || '',
    model: row.model || '',
    variant: row.variant || '',
    desc: row.description,
    sale: Number(row.sale),
    cost: Number(row.cost),
    qty: Number(row.qty),
    lowStockThreshold: Number(row.low_stock_threshold ?? 3),
    kind: row.kind,
    unit: row.unit,
    hsn: row.hsn,
    batch: row.batch,
    serial: row.serial,
    basis: row.basis,
    photo: row.photo,
    taxRate: Number(row.tax_rate ?? 0),
    mrp: Number(row.mrp ?? 0),
    quality: row.quality || '',
    warrantyApplicable: Boolean(row.warranty_applicable),
    warrantyType: row.warranty_type || 'Manufacturer',
    warrantyDuration: Number(row.warranty_duration ?? 0),
    warrantyUnit: row.warranty_unit || 'Months',
    warrantyProvider: row.warranty_provider || '',
    warrantyTerms: row.warranty_terms || '',
    warrantyExclusions: row.warranty_exclusions || '',
    archived: Boolean(row.archived),
    archivedAt: row.archived_at || null,
    customFields: parseJsonField(row.custom_fields, {}),
  };
}

function mapParty(row, includeBalance = true) {
  const base = {
    id: row.id,
    name: row.name,
    phone: row.phone,
    open: Number(row.open_balance),
    date: row.date,
  };
  if (includeBalance) {
    base.balance = Number(row.balance);
    base.group = row.party_group || 'General';
    base.email = row.email || '';
    base.address = row.address || '';
    base.gstin = row.gstin || '';
    base.state = row.state || '';
  }
  return base;
}

function mapEntry(row, includeDetails = false) {
  const entry = {
    id: row.id,
    type: row.type,
    date: row.date,
    party: row.party_id || '',
    amount: Number(row.amount),
    note: row.note,
    channel: row.channel,
    due: Number(row.due),
    cash: Number(row.cash),
  };
  if (includeDetails) {
    entry.productId = row.product_id || '';
    entry.qty = row.qty !== null && row.qty !== undefined ? Number(row.qty) : null;
    entry.unitRate =
      row.unit_rate !== null && row.unit_rate !== undefined ? Number(row.unit_rate) : null;
    entry.unitCost =
      row.unit_cost !== null && row.unit_cost !== undefined ? Number(row.unit_cost) : null;
    entry.invoiceNo = row.invoice_no || '';
    entry.paymentType = row.payment_type || row.channel || 'Cash';
    entry.receivedAmount = Number(row.received_amount ?? (row.channel === 'Credit' ? 0 : row.amount));
    entry.balanceDue = Number(row.balance_due ?? (row.channel === 'Credit' ? row.amount : 0));
    entry.discountTotal = Number(row.discount_total ?? 0);
    entry.taxTotal = Number(row.tax_total ?? 0);
    entry.subtotal = Number(row.subtotal ?? row.amount);
    entry.totalQty = Number(row.total_qty ?? row.qty ?? 0);
    entry.stateOfSupply = row.state_of_supply || '';
    entry.terms = row.terms || '';
    entry.payments = parseJsonField(row.payments_json, []);
    entry.items = parseJsonField(row.items_json, []);
    entry.attachments = parseJsonField(row.attachments_json, []);
    entry.cashDelta = Number(row.cash_delta ?? 0);
    entry.bankDelta = Number(row.bank_delta ?? 0);
    entry.customerPhone = row.customer_phone || '';
    entry.entryTime = row.entry_time || '';
    entry.customerAddress = row.customer_address || '';
    entry.customerGstin = row.customer_gstin || '';
    entry.gstRegistered =
      row.gst_registered_snapshot === null || row.gst_registered_snapshot === undefined
        ? null
        : Boolean(row.gst_registered_snapshot);
    entry.taxableTotal = Number(row.taxable_total ?? 0);
    entry.cgstTotal = Number(row.cgst_total ?? 0);
    entry.sgstTotal = Number(row.sgst_total ?? 0);
    entry.igstTotal = Number(row.igst_total ?? 0);
    entry.roundOff = Number(row.round_off ?? 0);
    entry.gstSummary = parseJsonField(row.gst_summary_json, []);
    entry.expenseCategory = row.expense_category || '';
  }
  return entry;
}

function mapLog(row) {
  const item = {
    id: row.product_id,
    name: row.product_name,
    type: row.type,
    change: Number(row.change),
    date: Number(row.log_date),
  };
  if (row.entry_id) item.entry = row.entry_id;
  if (row.reason) item.reason = row.reason;
  if (row.unit_price !== undefined && row.unit_price !== null) {
    item.unitPrice = Number(row.unit_price);
  }
  if (row.total_amount !== undefined && row.total_amount !== null) {
    item.totalAmount = Number(row.total_amount);
  }
  return item;
}

function computeReports({ products, parties, entries, accounts }) {
  const totals = {
    Sale: 0,
    'Sale Order': 0,
    'Credit Note': 0,
    Purchase: 0,
    'Purchase Order': 0,
    'Debit Note': 0,
    Expense: 0,
    'Take Payment': 0,
    'Pay Party': 0,
  };
  for (const e of entries) {
    if (Object.hasOwn(totals, e.type)) {
      totals[e.type] = round2(totals[e.type] + e.amount);
    }
  }
  const inventoryValue = round2(products.reduce((s, p) => s + p.qty * p.cost, 0));
  const youWillGet = round2(parties.reduce((s, p) => s + Math.max(0, p.balance), 0));
  const youWillGive = round2(parties.reduce((s, p) => s + Math.max(0, -p.balance), 0));

  return {
    totals,
    inventoryValue,
    youWillGet,
    youWillGive,
    cashBalance: round2(accounts.Cash ?? 0),
    bankBalance: round2(accounts.Bank ?? 0),
    expenses: entries.filter((e) => e.type === 'Expense'),
  };
}

export async function getStoreState(db) {
  const [settingsRes, accountsRes, productsRes, partiesRes, entriesRes, logsRes, serRes, warRes, claimRes] =
    await Promise.all([
      db.query(
        `SELECT shop_name, shop_logo, email, phone, reports_tutorial_dismissed, next_invoice_seq, next_bill_seq,
                default_state, item_field_config, shop_address, website_url, gst_registered, gstin,
                invoice_prefix, invoice_terms, warranty_info, signature_text, invoice_thank_you,
                expense_categories
         FROM store_settings WHERE id = 1`
      ),
      db.query('SELECT id, balance FROM accounts'),
      db.query('SELECT * FROM products ORDER BY sort_order ASC, created_at ASC'),
      db.query('SELECT * FROM parties ORDER BY sort_order ASC, created_at ASC'),
      db.query('SELECT * FROM entries ORDER BY seq ASC'),
      db.query('SELECT * FROM stock_logs ORDER BY seq ASC'),
      db.query('SELECT * FROM serialized_units ORDER BY created_at DESC'),
      db.query('SELECT * FROM warranties ORDER BY created_at DESC'),
      db.query('SELECT status FROM warranty_claims'),
    ]);

  const settings = settingsRes.rows[0] || {};
  const shop = settings.shop_name || DEFAULT_SHOP_NAME;
  const shopLogo = settings.shop_logo || '';
  const email = settings.email || '';
  const phone = settingsRes.rows.length ? settings.phone || '' : DEFAULT_SHOP_PHONE;
  const reportsTutorialDismissed = Boolean(settings.reports_tutorial_dismissed);
  const nextInvoiceSeq = Number(settings.next_invoice_seq || 1);
  const nextBillSeq = Number(settings.next_bill_seq || 1);
  const defaultState = settings.default_state || '';
  const shopAddress = settings.shop_address || '';
  const websiteUrl = settingsRes.rows.length ? settings.website_url || '' : DEFAULT_WEBSITE_URL;
  const gstRegistered = Boolean(settings.gst_registered);
  const gstin = settings.gstin || '';
  const invoicePrefix = normalizeInvoicePrefix(settings.invoice_prefix);
  const invoiceTerms = settings.invoice_terms || '';
  const warrantyInfo = settings.warranty_info || '';
  const signatureText = settings.signature_text || 'Authorised Signatory';
  const invoiceThankYou = settings.invoice_thank_you || DEFAULT_THANK_YOU;
  const expenseCategories = parseJsonField(settings.expense_categories, DEFAULT_EXPENSE_CATEGORIES);
  const itemFieldConfig = parseJsonField(settings.item_field_config, {
    batch: true,
    serial: true,
    mrp: true,
    quality: true,
  });

  const accounts = { Cash: 0, Bank: 0 };
  for (const row of accountsRes.rows) {
    accounts[row.id] = Number(row.balance);
  }
  const products = productsRes.rows.map(mapProduct);
  const parties = partiesRes.rows.map((r) => mapParty(r, true));
  const entries = entriesRes.rows.map((r) => mapEntry(r, true));
  const log = logsRes.rows.map(mapLog);
  const serializedUnits = serRes.rows.map(mapSerializedUnit);
  const todayIsoVal = todayIstIso();
  const warranties = warRes.rows.map((r) => mapWarranty(r, todayIsoVal));
  const openClaimsCount = claimRes.rows.filter(
    (c) => !['Completed', 'Rejected'].includes(c.status)
  ).length;

  return {
    shop,
    shopLogo,
    email,
    phone,
    reportsTutorialDismissed,
    nextInvoiceSeq,
    nextBillSeq,
    defaultState,
    shopAddress,
    websiteUrl,
    gstRegistered,
    gstin,
    invoicePrefix,
    invoiceTerms,
    warrantyInfo,
    signatureText,
    invoiceThankYou,
    expenseCategories,
    itemFieldConfig,
    products,
    log,
    parties,
    entries,
    accounts,
    serializedUnits,
    warranties,
    openClaimsCount,
    reports: computeReports({ products, parties, entries, accounts }),
  };
}

export async function exportBackup(db) {
  const [settingsRes, productsRes, partiesRes, entriesRes, logsRes] = await Promise.all([
    db.query('SELECT shop_name FROM store_settings WHERE id = 1'),
    db.query('SELECT * FROM products ORDER BY sort_order ASC, created_at ASC'),
    db.query('SELECT * FROM parties ORDER BY sort_order ASC, created_at ASC'),
    db.query('SELECT * FROM entries ORDER BY seq ASC'),
    db.query('SELECT * FROM stock_logs ORDER BY seq ASC'),
  ]);

  return {
    shop: settingsRes.rows[0]?.shop_name || DEFAULT_SHOP_NAME,
    products: productsRes.rows.map((r) => {
      const p = mapProduct(r);
      delete p.taxRate;
      delete p.extraBarcodes;
      delete p.brand;
      delete p.model;
      delete p.variant;
      delete p.lowStockThreshold;
      delete p.warrantyApplicable;
      delete p.warrantyType;
      delete p.warrantyDuration;
      delete p.warrantyUnit;
      delete p.warrantyProvider;
      delete p.warrantyTerms;
      delete p.warrantyExclusions;
      delete p.archived;
      delete p.archivedAt;
      delete p.mrp;
      delete p.quality;
      delete p.customFields;
      return p;
    }),
    log: logsRes.rows.map(mapLog),
    parties: partiesRes.rows.map((r) => mapParty(r, false)),
    entries: entriesRes.rows.map((r) => mapEntry(r, false)),
  };
}

export async function updateSettings(db, input = {}) {
  const curRes = await db.query(
    `SELECT shop_name, shop_logo, email, phone, reports_tutorial_dismissed, default_state, item_field_config,
            shop_address, website_url, gst_registered, gstin, invoice_prefix, invoice_terms,
            warranty_info, signature_text, invoice_thank_you, expense_categories
     FROM store_settings WHERE id = 1`
  );
  const cur = curRes.rows[0] || {
    shop_name: DEFAULT_SHOP_NAME,
    shop_logo: '',
    email: '',
    phone: DEFAULT_SHOP_PHONE,
    reports_tutorial_dismissed: false,
    default_state: '',
    shop_address: '',
    website_url: DEFAULT_WEBSITE_URL,
    gst_registered: false,
    gstin: '',
    invoice_prefix: 'INV',
    invoice_terms: '',
    warranty_info: '',
    signature_text: 'Authorised Signatory',
    invoice_thank_you: DEFAULT_THANK_YOU,
    expense_categories: DEFAULT_EXPENSE_CATEGORIES,
    item_field_config: { batch: true, serial: true, mrp: true, quality: true },
  };

  const shop =
    input.shop !== undefined ? String(input.shop ?? '').trim() : cur.shop_name || DEFAULT_SHOP_NAME;
  if (!shop) throw new HttpError(400, 'Enter the company name.');
  if (shop.length > 120) throw new HttpError(400, 'Company name is too long.');

  const shopLogo = input.shopLogo !== undefined ? String(input.shopLogo ?? '') : cur.shop_logo || '';
  if (!isValidPhoto(shopLogo)) {
    throw new HttpError(400, 'Shop logo must be a valid JPEG, PNG, WEBP, or GIF under 700 KB.');
  }

  const email = input.email !== undefined ? String(input.email ?? '').trim() : cur.email || '';
  if (email.length > 160) throw new HttpError(400, 'Email is too long.');

  const phone = input.phone !== undefined ? String(input.phone ?? '').trim() : cur.phone || '';
  if (phone.length > 40) throw new HttpError(400, 'Phone number is too long.');

  const dismissed =
    input.reportsTutorialDismissed !== undefined
      ? Boolean(input.reportsTutorialDismissed)
      : Boolean(cur.reports_tutorial_dismissed);

  const defaultState =
    input.defaultState !== undefined
      ? String(input.defaultState ?? '').trim()
      : cur.default_state || '';

  const shopAddress =
    input.shopAddress !== undefined
      ? String(input.shopAddress ?? '').trim()
      : cur.shop_address || '';

  const websiteUrl =
    input.websiteUrl !== undefined
      ? String(input.websiteUrl ?? '').trim()
      : cur.website_url || '';

  const gstin =
    input.gstin !== undefined
      ? String(input.gstin ?? '').trim().toUpperCase()
      : String(cur.gstin || '').trim().toUpperCase();
  if (gstin.length > 20) throw new HttpError(400, 'GSTIN must be 20 characters or fewer.');

  const gstRegistered =
    input.gstRegistered !== undefined
      ? Boolean(input.gstRegistered)
      : Boolean(cur.gst_registered);
  if (gstRegistered && !gstin) {
    throw new HttpError(400, 'Enter a valid GSTIN before enabling GST Registered status.');
  }

  const invoicePrefix =
    input.invoicePrefix !== undefined
      ? normalizeInvoicePrefix(input.invoicePrefix)
      : normalizeInvoicePrefix(cur.invoice_prefix);

  const invoiceTerms =
    input.invoiceTerms !== undefined
      ? String(input.invoiceTerms ?? '').trim()
      : cur.invoice_terms || '';

  const warrantyInfo =
    input.warrantyInfo !== undefined
      ? String(input.warrantyInfo ?? '').trim()
      : cur.warranty_info || '';

  const signatureText =
    input.signatureText !== undefined
      ? String(input.signatureText ?? '').trim() || 'Authorised Signatory'
      : cur.signature_text || 'Authorised Signatory';

  const invoiceThankYou =
    input.invoiceThankYou !== undefined
      ? String(input.invoiceThankYou ?? '').trim() || DEFAULT_THANK_YOU
      : cur.invoice_thank_you || DEFAULT_THANK_YOU;

  const itemFieldConfig =
    input.itemFieldConfig !== undefined && typeof input.itemFieldConfig === 'object'
      ? input.itemFieldConfig
      : parseJsonField(cur.item_field_config, {
          batch: true,
          serial: true,
          mrp: true,
          quality: true,
        });

  const expenseCategories = Array.isArray(input.expenseCategories)
    ? [...new Set(input.expenseCategories.map((c) => String(c || '').trim()).filter(Boolean))].slice(0, 30)
    : parseJsonField(cur.expense_categories, DEFAULT_EXPENSE_CATEGORIES);

  await db.query(
    `INSERT INTO store_settings
       (id, shop_name, shop_logo, email, phone, reports_tutorial_dismissed, default_state, item_field_config,
        shop_address, website_url, gst_registered, gstin, invoice_prefix, invoice_terms,
        warranty_info, signature_text, invoice_thank_you, expense_categories, updated_at)
     VALUES (1, $1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::jsonb, NOW())
     ON CONFLICT (id) DO UPDATE SET
       shop_name = EXCLUDED.shop_name,
       shop_logo = EXCLUDED.shop_logo,
       email = EXCLUDED.email,
       phone = EXCLUDED.phone,
       reports_tutorial_dismissed = EXCLUDED.reports_tutorial_dismissed,
       default_state = EXCLUDED.default_state,
       item_field_config = EXCLUDED.item_field_config,
       shop_address = EXCLUDED.shop_address,
       website_url = EXCLUDED.website_url,
       gst_registered = EXCLUDED.gst_registered,
       gstin = EXCLUDED.gstin,
       invoice_prefix = EXCLUDED.invoice_prefix,
       invoice_terms = EXCLUDED.invoice_terms,
       warranty_info = EXCLUDED.warranty_info,
       signature_text = EXCLUDED.signature_text,
       invoice_thank_you = EXCLUDED.invoice_thank_you,
       expense_categories = EXCLUDED.expense_categories,
       updated_at = NOW()`,
    [
      shop,
      shopLogo,
      email,
      phone,
      dismissed,
      defaultState,
      JSON.stringify(itemFieldConfig),
      shopAddress,
      websiteUrl,
      gstRegistered,
      gstin,
      invoicePrefix,
      invoiceTerms,
      warrantyInfo,
      signatureText,
      invoiceThankYou,
      JSON.stringify(expenseCategories.length ? expenseCategories : DEFAULT_EXPENSE_CATEGORIES),
    ]
  );
  return getStoreState(db);
}

export async function updateShopName(db, shopName) {
  return updateSettings(db, { shop: shopName });
}

export async function generateUniqueBarcode(db) {
  const existing = await db.query('SELECT code, extra_barcodes FROM products');
  const used = new Set();
  for (const r of existing.rows) {
    if (r.code) used.add(String(r.code).trim().toLowerCase());
    for (const eb of parseJsonField(r.extra_barcodes, [])) {
      used.add(String(eb).trim().toLowerCase());
    }
  }
  for (let attempt = 0; attempt < 25; attempt++) {
    const rand9 = String(Math.floor(100000000 + Math.random() * 900000000));
    const base12 = `200${rand9}`;
    const candidate = `${base12}${ean13CheckDigit(base12)}`;
    if (!used.has(candidate)) return candidate;
  }
  const fallback12 = `200${String(Date.now()).slice(-9)}`;
  return `${fallback12}${ean13CheckDigit(fallback12)}`;
}

export async function lookupBarcode(db, rawCode) {
  const code = String(rawCode || '').trim();
  if (!code) throw new HttpError(400, 'Enter a barcode or IMEI/serial code.');
  const lower = code.toLowerCase();

  // 1. Check serialized_units (IMEI 1, IMEI 2, Serial Number)
  const serRow = await findSerializedUnitByCode(db, code);
  if (serRow) {
    const prodRes = serRow.product_id
      ? await db.query('SELECT * FROM products WHERE id = $1', [serRow.product_id])
      : { rows: [] };
    return {
      found: true,
      matchedBy: 'serialized',
      serializedUnit: mapSerializedUnit(serRow),
      product: prodRes.rows[0] ? mapProduct(prodRes.rows[0]) : null,
    };
  }

  // 2. Check product primary code and extra_barcodes (skip archived items unless lookup)
  const prodRes = await db.query('SELECT * FROM products ORDER BY archived ASC');
  for (const row of prodRes.rows) {
    if (String(row.code || '').trim().toLowerCase() === lower) {
      return { found: true, matchedBy: 'code', product: mapProduct(row), serializedUnit: null };
    }
    const extras = parseJsonField(row.extra_barcodes, []);
    if (extras.some((b) => String(b || '').trim().toLowerCase() === lower)) {
      return { found: true, matchedBy: 'extra_barcode', product: mapProduct(row), serializedUnit: null };
    }
  }

  return { found: false, matchedBy: null, product: null, serializedUnit: null };
}

export async function createOrUpdateProduct(db, input, existingId = null) {
  const name = String(input.name ?? '').trim();
  const code = String(input.code ?? '').trim();
  const extraBarcodesRaw = Array.isArray(input.extraBarcodes)
    ? input.extraBarcodes
    : typeof input.extraBarcodes === 'string'
    ? input.extraBarcodes.split(/[\n,]+/)
    : [];
  const extraBarcodes = [
    ...new Set(
      extraBarcodesRaw
        .map((b) => String(b || '').trim())
        .filter((b) => b && b.toLowerCase() !== code.toLowerCase())
    ),
  ].slice(0, 20);
  const category = String(input.category ?? '').trim();
  const brand = String(input.brand ?? '').trim();
  const model = String(input.model ?? '').trim();
  const variant = String(input.variant ?? '').trim();
  const desc = String(input.desc ?? '').trim();
  const kind = input.kind === 'Service' ? 'Service' : 'Product';
  const unit = String(input.unit ?? 'Piece').trim() || 'Piece';
  const hsn = String(input.hsn ?? '').trim();
  const batch = String(input.batch ?? '').trim();
  const serial = String(input.serial ?? '').trim();
  const basis = input.basis === 'With tax' ? 'With tax' : 'Without tax';
  const taxRate = Number(input.taxRate ?? 0);
  const photo = String(input.photo ?? '');
  const mrp = Number(input.mrp ?? 0);
  const quality = String(input.quality ?? '').trim();
  const lowStockThreshold = Math.max(0, Math.trunc(Number(input.lowStockThreshold ?? 3)));
  const warrantyApplicable = Boolean(input.warrantyApplicable);
  const warrantyType = WARRANTY_TYPES.includes(input.warrantyType)
    ? input.warrantyType
    : 'Manufacturer';
  const warrantyDuration = Math.max(0, Math.trunc(Number(input.warrantyDuration ?? 0)));
  const warrantyUnit = WARRANTY_UNITS.includes(input.warrantyUnit) ? input.warrantyUnit : 'Months';
  const warrantyProvider = String(input.warrantyProvider ?? '').trim();
  const warrantyTerms = String(input.warrantyTerms ?? '').trim();
  const warrantyExclusions = String(input.warrantyExclusions ?? '').trim();
  const customFields =
    input.customFields && typeof input.customFields === 'object' ? input.customFields : {};

  const sale = Number(input.sale ?? 0);
  const cost = Number(input.cost ?? 0);

  if (!name) throw new HttpError(400, 'Enter the item name.');
  if (name.length > 150) throw new HttpError(400, 'Item name must be 150 characters or fewer.');
  if (!Number.isFinite(sale) || sale < 0) throw new HttpError(400, 'Enter a valid sale price.');
  if (!Number.isFinite(cost) || cost < 0) throw new HttpError(400, 'Enter a valid purchase price.');
  if (!Number.isFinite(mrp) || mrp < 0) throw new HttpError(400, 'Enter a valid MRP.');
  if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
    throw new HttpError(400, 'Tax rate must be between 0 and 100.');
  }
  if (!isValidPhoto(photo)) {
    throw new HttpError(400, 'Photo must be a valid JPEG, PNG, WEBP, or GIF under 700 KB.');
  }

  return db.withTransaction(async (tx) => {
    const allCodesToCheck = [code, ...extraBarcodes].filter(Boolean).map((c) => c.toLowerCase());
    if (allCodesToCheck.length > 0) {
      const otherProds = await tx.query(
        'SELECT id, name, code, extra_barcodes FROM products WHERE ($1::text IS NULL OR id <> $1)',
        [existingId]
      );
      for (const op of otherProds.rows) {
        const opCodes = [op.code, ...parseJsonField(op.extra_barcodes, [])]
          .filter(Boolean)
          .map((c) => String(c).trim().toLowerCase());
        const hit = allCodesToCheck.find((c) => opCodes.includes(c));
        if (hit) {
          throw new HttpError(409, `This barcode is already in use by ${op.name}.`);
        }
      }
    }

    if (existingId) {
      const cur = await tx.query('SELECT * FROM products WHERE id = $1 FOR UPDATE', [existingId]);
      if (!cur.rows.length) throw new HttpError(404, 'Item not found.');

      const res = await tx.query(
        `UPDATE products
         SET name = $2, code = $3, extra_barcodes = $4::jsonb, category = $5,
             brand = $6, model = $7, variant = $8, description = $9,
             sale = $10, cost = $11, kind = $12, unit = $13, hsn = $14,
             batch = $15, serial = $16, basis = $17, photo = $18,
             mrp = $19, quality = $20, custom_fields = $21::jsonb, tax_rate = $22,
             low_stock_threshold = $23, warranty_applicable = $24, warranty_type = $25,
             warranty_duration = $26, warranty_unit = $27, warranty_provider = $28,
             warranty_terms = $29, warranty_exclusions = $30, updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [
          existingId,
          name,
          code,
          JSON.stringify(extraBarcodes),
          category,
          brand,
          model,
          variant,
          desc,
          round2(sale),
          round2(cost),
          kind,
          unit,
          hsn,
          batch,
          serial,
          basis,
          photo,
          round2(mrp),
          quality,
          JSON.stringify(customFields),
          round2(taxRate),
          lowStockThreshold,
          warrantyApplicable,
          warrantyType,
          warrantyDuration,
          warrantyUnit,
          warrantyProvider,
          warrantyTerms,
          warrantyExclusions,
        ]
      );
      return mapProduct(res.rows[0]);
    }

    const qty = Number(input.qty ?? 0);
    if (!Number.isInteger(qty)) {
      throw new HttpError(400, 'Opening stock must be a whole number.');
    }

    const id = input.id && ID_PATTERN.test(input.id) ? input.id : crypto.randomUUID();
    const res = await tx.query(
      `INSERT INTO products
       (id, name, code, extra_barcodes, category, brand, model, variant, description, sale, cost, qty,
        kind, unit, hsn, batch, serial, basis, photo, mrp, quality, custom_fields, tax_rate,
        low_stock_threshold, warranty_applicable, warranty_type, warranty_duration, warranty_unit,
        warranty_provider, warranty_terms, warranty_exclusions)
       VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22::jsonb,$23,$24,$25,$26,$27,$28,$29,$30,$31)
       RETURNING *`,
      [
        id,
        name,
        code,
        JSON.stringify(extraBarcodes),
        category,
        brand,
        model,
        variant,
        desc,
        round2(sale),
        round2(cost),
        qty,
        kind,
        unit,
        hsn,
        batch,
        serial,
        basis,
        photo,
        round2(mrp),
        quality,
        JSON.stringify(customFields),
        round2(taxRate),
        lowStockThreshold,
        warrantyApplicable,
        warrantyType,
        warrantyDuration,
        warrantyUnit,
        warrantyProvider,
        warrantyTerms,
        warrantyExclusions,
      ]
    );

    if (qty !== 0) {
      await tx.query(
        `INSERT INTO stock_logs (product_id, product_name, type, change, log_date, unit_price, total_amount, reason)
         VALUES ($1, $2, 'Opening stock', $3, $4, $5, $6, 'Opening stock')`,
        [id, name, qty, Date.now(), round2(cost), round2(Math.abs(qty) * cost)]
      );
    }

    return mapProduct(res.rows[0]);
  });
}

export async function getProductDependencies(tx, productId, prodRow) {
  const [eiRes, eRes, slRes, serRes, wRes, clRes] = await Promise.all([
    tx.query('SELECT COUNT(*)::int AS cnt FROM entry_items WHERE product_id = $1', [productId]),
    tx.query('SELECT COUNT(*)::int AS cnt FROM entries WHERE product_id = $1', [productId]),
    tx.query('SELECT COUNT(*)::int AS cnt FROM stock_logs WHERE product_id = $1', [productId]),
    tx.query('SELECT COUNT(*)::int AS cnt FROM serialized_units WHERE product_id = $1', [productId]),
    tx.query('SELECT COUNT(*)::int AS cnt FROM warranties WHERE product_id = $1', [productId]),
    tx.query('SELECT COUNT(*)::int AS cnt FROM warranty_claims WHERE product_id = $1', [productId]),
  ]);

  const counts = {
    remainingStock: Number(prodRow.qty || 0),
    entryItems: Number(eiRes.rows[0]?.cnt || 0),
    entries: Number(eRes.rows[0]?.cnt || 0),
    stockLogs: Number(slRes.rows[0]?.cnt || 0),
    serializedUnits: Number(serRes.rows[0]?.cnt || 0),
    warranties: Number(wRes.rows[0]?.cnt || 0),
    claims: Number(clRes.rows[0]?.cnt || 0),
  };
  const hasStock = counts.remainingStock !== 0;
  const hasDependencies =
    hasStock ||
    counts.entryItems > 0 ||
    counts.entries > 0 ||
    counts.stockLogs > 0 ||
    counts.serializedUnits > 0 ||
    counts.warranties > 0 ||
    counts.claims > 0;
  return { hasStock, hasDependencies, counts };
}

export async function deleteOrArchiveProduct(db, productId) {
  return db.withTransaction(async (tx) => {
    const cur = await tx.query('SELECT * FROM products WHERE id = $1 FOR UPDATE', [productId]);
    if (!cur.rows.length) {
      throw new HttpError(404, 'Item not found.');
    }
    const prod = cur.rows[0];
    const deps = await getProductDependencies(tx, productId, prod);

    if (!deps.hasDependencies) {
      await tx.query('DELETE FROM products WHERE id = $1', [productId]);
      await logAudit(tx, {
        entityType: 'product',
        entityId: productId,
        action: 'delete',
        details: { name: prod.name, code: prod.code || '', mode: 'permanent' },
      });
      return {
        action: 'deleted',
        productId,
        product: null,
        dependencies: deps.counts,
        message: `"${prod.name}" was permanently deleted.`,
      };
    }

    const upd = await tx.query(
      `UPDATE products
       SET archived = TRUE, archived_at = COALESCE(archived_at, NOW()), updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [productId]
    );
    await logAudit(tx, {
      entityType: 'product',
      entityId: productId,
      action: 'archive',
      details: { name: prod.name, code: prod.code || '', mode: 'archived', dependencies: deps.counts },
    });
    return {
      action: 'archived',
      productId,
      product: mapProduct(upd.rows[0]),
      dependencies: deps.counts,
      message: `"${prod.name}" was archived because it has existing stock or transaction/warranty history. All historical records remain preserved.`,
    };
  });
}

export async function restoreProduct(db, productId) {
  return db.withTransaction(async (tx) => {
    const cur = await tx.query('SELECT * FROM products WHERE id = $1 FOR UPDATE', [productId]);
    if (!cur.rows.length) {
      throw new HttpError(404, 'Item not found.');
    }
    const upd = await tx.query(
      `UPDATE products
       SET archived = FALSE, archived_at = NULL, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [productId]
    );
    const restored = mapProduct(upd.rows[0]);
    await logAudit(tx, {
      entityType: 'product',
      entityId: productId,
      action: 'restore',
      details: { name: restored.name, code: restored.code || '' },
    });
    return {
      action: 'restored',
      productId,
      product: restored,
      message: `"${restored.name}" has been restored to active inventory.`,
    };
  });
}

export async function adjustProductStock(db, productId, input) {
  const rawType = String(input.type || '');
  const qty = Number(input.qty);
  if (!['Purchase', 'Sale', 'Increase', 'Decrease'].includes(rawType)) {
    throw new HttpError(400, 'Stock adjustment type must be Increase, Decrease, Purchase, or Sale.');
  }
  if (!Number.isInteger(qty) || qty < 1) {
    throw new HttpError(400, 'Quantity must be a positive whole number.');
  }
  const isDecrease = rawType === 'Sale' || rawType === 'Decrease';
  const change = isDecrease ? -qty : qty;
  const labelType =
    rawType === 'Increase'
      ? 'Stock Increase'
      : rawType === 'Decrease'
      ? 'Stock Decrease'
      : rawType;
  const reason = String(input.reason ?? '').trim();
  const dateStr = String(input.date || '');
  const logDate = /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
    ? new Date(`${dateStr}T12:00:00`).getTime()
    : Date.now();

  return db.withTransaction(async (tx) => {
    const res = await tx.query('SELECT * FROM products WHERE id = $1 FOR UPDATE', [productId]);
    if (!res.rows.length) throw new HttpError(404, 'Item not found.');
    const product = res.rows[0];
    if (Boolean(product.archived)) {
      throw new HttpError(400, 'Restore this archived item before adjusting stock.');
    }

    if (rawType === 'Sale' && !input.allowNegative && Number(product.qty) + change < 0) {
      throw new HttpError(400, 'Quantity exceeds available stock.');
    }

    const updated = await tx.query(
      'UPDATE products SET qty = qty + $1, updated_at = NOW() WHERE id = $2 RETURNING *',
      [change, productId]
    );
    const unitPrice = round2(isDecrease ? product.sale : product.cost);
    const totalAmount = round2(qty * unitPrice);
    await tx.query(
      `INSERT INTO stock_logs (product_id, product_name, type, change, log_date, reason, unit_price, total_amount)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [productId, product.name, labelType, change, logDate, reason, unitPrice, totalAmount]
    );
    return mapProduct(updated.rows[0]);
  });
}

export async function createOrUpdateParty(db, input, existingId = null) {
  const name = String(input.name ?? '').trim();
  const phone = String(input.phone ?? '').trim();
  const open = round2(input.open ?? 0);
  const group = String(input.group ?? 'General').trim() || 'General';
  const email = String(input.email ?? '').trim();
  const address = String(input.address ?? '').trim();
  const gstin = String(input.gstin ?? '').trim().toUpperCase();
  const state = String(input.state ?? '').trim();

  if (!name) throw new HttpError(400, 'Enter a party name.');
  if (!Number.isFinite(open)) throw new HttpError(400, 'Enter a valid opening balance.');
  if (gstin.length > 20) throw new HttpError(400, 'GSTIN must be 20 characters or fewer.');

  return db.withTransaction(async (tx) => {
    if (existingId) {
      const cur = await tx.query('SELECT * FROM parties WHERE id = $1 FOR UPDATE', [existingId]);
      if (!cur.rows.length) throw new HttpError(404, 'Party not found.');
      const existing = cur.rows[0];
      const deltaOpen = round2(open - Number(existing.open_balance));

      const res = await tx.query(
        `UPDATE parties
         SET name = $2, phone = $3, open_balance = $4, balance = balance + $5,
             party_group = $6, email = $7, address = $8, gstin = $9, state = $10, updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [existingId, name, phone, open, deltaOpen, group, email, address, gstin, state]
      );
      return mapParty(res.rows[0], true);
    }

    const id = input.id && ID_PATTERN.test(input.id) ? input.id : crypto.randomUUID();
    const date = String(input.date || todayIso());
    const res = await tx.query(
      `INSERT INTO parties (id, name, phone, open_balance, balance, date, party_group, email, address, gstin, state)
       VALUES ($1, $2, $3, $4, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [id, name, phone, open, date, group, email, address, gstin, state]
    );
    return mapParty(res.rows[0], true);
  });
}

function getStockDirection(type) {
  if (type === 'Sale' || type === 'Debit Note') return -1;
  if (type === 'Purchase' || type === 'Credit Note') return 1;
  return 0;
}

function getCashSign(type) {
  if (type === 'Sale' || type === 'Sale Order' || type === 'Take Payment' || type === 'Debit Note') {
    return 1;
  }
  return -1;
}

function normalizeLineItems(input, isTrade) {
  if (Array.isArray(input.items) && input.items.length > 0) {
    return input.items.map((raw) => {
      const qty = Number(raw.qty);
      const rate = Number(raw.rate);
      if (!Number.isInteger(qty) || qty < 1) {
        throw new HttpError(400, 'Each item quantity must be a positive whole number.');
      }
      if (!Number.isFinite(rate) || rate < 0) {
        throw new HttpError(400, 'Each item rate must be 0 or greater.');
      }
      const taxMode = raw.taxMode === 'With Tax' ? 'With Tax' : 'Without Tax';
      const hasExplicitTaxRate =
        raw.taxRate !== undefined && raw.taxRate !== null && raw.taxRate !== '';
      const taxRate = hasExplicitTaxRate ? Number(raw.taxRate) : 0;
      const discount = Number(raw.discount ?? 0);
      if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
        throw new HttpError(400, 'Tax rate must be between 0 and 100.');
      }
      if (!Number.isFinite(discount) || discount < 0) {
        throw new HttpError(400, 'Item discount cannot be negative.');
      }

      const serialNumbers = Array.isArray(raw.serialNumbers)
        ? raw.serialNumbers.map((s) => String(s).trim()).filter(Boolean)
        : typeof raw.serialNumbers === 'string'
        ? raw.serialNumbers
            .split(/[\n,]+/)
            .map((s) => s.trim())
            .filter(Boolean)
        : [];

      return {
        productId: String(raw.productId || raw.id || '').trim(),
        name: String(raw.name || '').trim(),
        hsn: String(raw.hsn || '').trim(),
        qty,
        unit: String(raw.unit || 'Piece').trim() || 'Piece',
        rate: round2(rate),
        taxMode,
        hasExplicitTaxRate,
        taxRate: round2(taxRate),
        discount: round2(discount),
        description: String(raw.description || '').trim(),
        serialNumbers,
        serializedUnits: Array.isArray(raw.serializedUnits) ? raw.serializedUnits : undefined,
        batch: String(raw.batch || '').trim(),
        mrp: round2(Number(raw.mrp || 0)),
        quality: String(raw.quality || '').trim(),
        barcode: String(raw.barcode || '').trim(),
      };
    });
  }

  if (isTrade) {
    const qty = Number(input.qty);
    const rate = Number(input.rate);
    if (!input.item) throw new HttpError(400, 'Select an item.');
    if (!Number.isInteger(qty) || qty < 1) {
      throw new HttpError(400, 'Quantity must be a positive whole number.');
    }
    if (!Number.isFinite(rate) || rate < 0) {
      throw new HttpError(400, 'Unit price must be 0 or greater.');
    }
    return [
      {
        productId: String(input.item),
        name: '',
        hsn: '',
        qty,
        unit: 'Piece',
        rate: round2(rate),
        taxMode: 'Without Tax',
        hasExplicitTaxRate: false,
        taxRate: 0,
        discount: 0,
        description: '',
        serialNumbers: [],
        batch: '',
        mrp: 0,
        quality: '',
        barcode: '',
      },
    ];
  }

  return [];
}

function normalizePayments(input, amount, isTrade) {
  if (Array.isArray(input.payments) && input.payments.length > 0) {
    const clean = input.payments
      .map((p) => {
        const amt = round2(Number(p.amount ?? 0));
        if (!Number.isFinite(amt) || amt < 0) {
          throw new HttpError(400, 'Payment amount cannot be negative.');
        }
        const method = String(p.method || 'Cash').trim() || 'Cash';
        const account = method === 'Cash' ? 'Cash' : 'Bank';
        return {
          method,
          account,
          amount: amt,
          reference: String(p.reference || '').trim(),
        };
      })
      .filter((p) => p.amount > 0);
    const paidAmt = round2(clean.reduce((s, p) => s + p.amount, 0));
    if (paidAmt > amount + 0.01) {
      throw new HttpError(400, 'Paid/received amount cannot exceed the total bill amount.');
    }
    return { payments: clean, paidAmt };
  }

  if (input.receivedAmount !== undefined || input.paidAmount !== undefined) {
    const paidAmt = round2(Number(input.receivedAmount ?? input.paidAmount ?? 0));
    if (!Number.isFinite(paidAmt) || paidAmt < 0) {
      throw new HttpError(400, 'Paid/received amount cannot be negative.');
    }
    if (paidAmt > amount + 0.01) {
      throw new HttpError(400, 'Paid/received amount cannot exceed the total bill amount.');
    }
    if (paidAmt === 0) return { payments: [], paidAmt: 0 };
    const method =
      String(input.paymentMethod || (input.channel && input.channel !== 'Credit' ? input.channel : 'Cash')).trim() ||
      'Cash';
    const account = method === 'Cash' ? 'Cash' : 'Bank';
    return {
      payments: [{ method, account, amount: paidAmt, reference: '' }],
      paidAmt,
    };
  }

  const channel = String(input.channel ?? 'Cash');
  if (channel === 'Credit') {
    return { payments: [], paidAmt: 0 };
  }
  const account = channel === 'Cash' ? 'Cash' : 'Bank';
  return {
    payments: isTrade || amount > 0 ? [{ method: channel, account, amount, reference: '' }] : [],
    paidAmt: amount,
  };
}

async function reverseEntryEffects(tx, oldEntry) {
  await reverseSerializedAndWarrantiesOnTx(tx, oldEntry, HttpError);
  const oldItemsRes = await tx.query('SELECT * FROM entry_items WHERE entry_id = $1', [oldEntry.id]);
  const oldItems = oldItemsRes.rows;
  const oldStockDir = getStockDirection(oldEntry.type);

  if (oldStockDir !== 0) {
    const byProd = new Map();
    if (oldItems.length > 0) {
      for (const it of oldItems) {
        if (!it.product_id) continue;
        byProd.set(it.product_id, (byProd.get(it.product_id) || 0) + Number(it.qty || 0));
      }
    } else if (oldEntry.product_id && oldEntry.qty) {
      byProd.set(oldEntry.product_id, Number(oldEntry.qty));
    }

    for (const [prodId, q] of byProd.entries()) {
      const reverseDelta = -oldStockDir * q;
      await tx.query('UPDATE products SET qty = qty + $1, updated_at = NOW() WHERE id = $2', [
        reverseDelta,
        prodId,
      ]);
    }
  }

  await tx.query('DELETE FROM stock_logs WHERE entry_id = $1', [oldEntry.id]);

  if (oldEntry.party_id && Number(oldEntry.due || 0) !== 0) {
    await tx.query('UPDATE parties SET balance = balance - $1, updated_at = NOW() WHERE id = $2', [
      Number(oldEntry.due),
      oldEntry.party_id,
    ]);
  }

  let oldCashDelta = Number(oldEntry.cash_delta || 0);
  let oldBankDelta = Number(oldEntry.bank_delta || 0);
  if (oldCashDelta === 0 && oldBankDelta === 0 && Number(oldEntry.cash || 0) !== 0) {
    if (oldEntry.channel === 'Cash') oldCashDelta = Number(oldEntry.cash);
    else if (oldEntry.channel === 'Bank') oldBankDelta = Number(oldEntry.cash);
  }

  if (oldCashDelta !== 0) {
    await tx.query('UPDATE accounts SET balance = balance - $1, updated_at = NOW() WHERE id = $2', [
      oldCashDelta,
      'Cash',
    ]);
  }
  if (oldBankDelta !== 0) {
    await tx.query('UPDATE accounts SET balance = balance - $1, updated_at = NOW() WHERE id = $2', [
      oldBankDelta,
      'Bank',
    ]);
  }
}

async function applyTransactionInsideTx(tx, input, targetId = null, existingInvoiceNo = '') {
  const type = String(input.type ?? '');
  if (!VALID_ENTRY_TYPES.has(type)) {
    throw new HttpError(400, 'Invalid transaction type.');
  }

  const isTrade = TRADE_TYPES.has(type);
  const isOrder = type === 'Sale Order' || type === 'Purchase Order';
  const expense = type === 'Expense';
  const payment = type === 'Take Payment' || type === 'Pay Party';

  const date = String(input.date || todayIso());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new HttpError(400, 'Date must be in YYYY-MM-DD format.');
  }

  const partyId = expense ? '' : String(input.party ?? '').trim();
  if (payment && !partyId) {
    throw new HttpError(400, 'Select a party for this payment.');
  }

  const rawNote = String(input.note ?? '').trim();
  if (expense && !rawNote) {
    throw new HttpError(400, 'Enter an expense category or description.');
  }

  const items = normalizeLineItems(input, isTrade);

  const settingsRes = await tx.query(
    `SELECT gst_registered, gstin, default_state, invoice_prefix
     FROM store_settings WHERE id = 1`
  );
  const storeCfg = settingsRes.rows[0] || {};
  const isSellerGstRegistered = Boolean(
    storeCfg.gst_registered && String(storeCfg.gstin || '').trim()
  );
  const isSaleFamily = ['Sale', 'Sale Order', 'Credit Note'].includes(type);
  const allowGst = isTrade && (isSaleFamily ? isSellerGstRegistered : true);

  let partyRow = null;
  if (partyId) {
    const partyRes = await tx.query(
      'SELECT id, phone, address, gstin, state FROM parties WHERE id = $1 FOR UPDATE',
      [partyId]
    );
    if (!partyRes.rows.length) {
      throw new HttpError(404, 'Selected party was not found.');
    }
    partyRow = partyRes.rows[0];
  }

  const stockDir = getStockDirection(type);
  const productMap = new Map();
  if (isTrade) {
    const qtyByProd = new Map();
    for (const it of items) {
      if (it.productId) {
        qtyByProd.set(it.productId, (qtyByProd.get(it.productId) || 0) + it.qty);
      }
    }
    for (const [prodId, neededQty] of qtyByProd.entries()) {
      const prodRes = await tx.query('SELECT * FROM products WHERE id = $1 FOR UPDATE', [prodId]);
      if (!prodRes.rows.length) {
        throw new HttpError(404, 'Selected item was not found.');
      }
      const prod = prodRes.rows[0];
      if (
        !targetId &&
        Boolean(prod.archived) &&
        ['Sale', 'Sale Order', 'Purchase', 'Purchase Order'].includes(type)
      ) {
        throw new HttpError(
          400,
          `Item "${prod.name}" is archived. Restore it before using it in a new ${type}.`
        );
      }
      const delta = stockDir * neededQty;
      if (stockDir < 0 && !input.allowNegative && Number(prod.qty) + delta < 0) {
        throw new HttpError(400, `Quantity exceeds available stock for ${prod.name}.`);
      }
      productMap.set(prodId, prod);
    }

    if (stockDir !== 0) {
      for (const [prodId, neededQty] of qtyByProd.entries()) {
        await tx.query('UPDATE products SET qty = qty + $1, updated_at = NOW() WHERE id = $2', [
          stockDir * neededQty,
          prodId,
        ]);
      }
    }
  }

  const stateOfSupply = String(
    input.stateOfSupply || partyRow?.state || storeCfg.default_state || ''
  ).trim();
  const sellerStateNorm = normalizeStateName(storeCfg.default_state);
  const placeStateNorm = normalizeStateName(stateOfSupply || storeCfg.default_state);
  const isInterState = Boolean(sellerStateNorm && placeStateNorm && sellerStateNorm !== placeStateNorm);

  let subtotal = 0;
  let taxableTotal = 0;
  let cgstTotal = 0;
  let sgstTotal = 0;
  let igstTotal = 0;
  let taxTotal = 0;
  let itemDiscountTotal = 0;
  let totalQty = 0;
  let itemsNetTotal = 0;
  let discountTotal = 0;
  let roundOff = 0;
  let amount = 0;
  let enrichedItems = [];
  let gstSummary = [];

  if (isTrade) {
    enrichedItems = items.map((it) => {
      const prod = it.productId ? productMap.get(it.productId) : null;
      const itemName = it.name || prod?.name || 'Item';
      const hsn = it.hsn || prod?.hsn || '';
      const unitCost =
        type === 'Sale' && prod && Number(prod.cost) > 0 ? round2(prod.cost) : null;
      const effectiveRate = allowGst
        ? round2(it.hasExplicitTaxRate ? it.taxRate : Number(prod?.tax_rate ?? it.taxRate ?? 0))
        : 0;

      const lineGross = round2(it.qty * it.rate);
      const afterDisc = Math.max(0, round2(lineGross - it.discount));

      let taxableAmount = afterDisc;
      let taxAmount = 0;
      let lineTotal = afterDisc;
      if (effectiveRate > 0) {
        if (it.taxMode === 'With Tax') {
          taxableAmount = round2(afterDisc / (1 + effectiveRate / 100));
          taxAmount = round2(afterDisc - taxableAmount);
          lineTotal = afterDisc;
        } else {
          taxableAmount = afterDisc;
          taxAmount = round2((taxableAmount * effectiveRate) / 100);
          lineTotal = round2(taxableAmount + taxAmount);
        }
      }

      let cgstRate = 0;
      let cgstAmount = 0;
      let sgstRate = 0;
      let sgstAmount = 0;
      let igstRate = 0;
      let igstAmount = 0;
      if (taxAmount > 0 || effectiveRate > 0) {
        if (isInterState) {
          igstRate = effectiveRate;
          igstAmount = taxAmount;
        } else {
          cgstRate = round2(effectiveRate / 2);
          sgstRate = round2(effectiveRate / 2);
          cgstAmount = round2(taxAmount / 2);
          sgstAmount = round2(taxAmount - cgstAmount);
        }
      }

      subtotal = round2(subtotal + lineGross);
      taxableTotal = round2(taxableTotal + taxableAmount);
      cgstTotal = round2(cgstTotal + cgstAmount);
      sgstTotal = round2(sgstTotal + sgstAmount);
      igstTotal = round2(igstTotal + igstAmount);
      taxTotal = round2(taxTotal + taxAmount);
      itemDiscountTotal = round2(itemDiscountTotal + it.discount);
      totalQty += it.qty;
      itemsNetTotal = round2(itemsNetTotal + lineTotal);

      return {
        productId: it.productId,
        name: itemName,
        hsn,
        qty: it.qty,
        unit: it.unit,
        rate: it.rate,
        unitCost,
        taxMode: it.taxMode,
        taxRate: effectiveRate,
        taxableAmount,
        cgstRate,
        cgstAmount,
        sgstRate,
        sgstAmount,
        igstRate,
        igstAmount,
        taxAmount,
        discount: it.discount,
        total: lineTotal,
        description: it.description,
        serialNumbers: it.serialNumbers,
        serializedUnits: it.serializedUnits,
        batch: it.batch,
        mrp: it.mrp,
        quality: it.quality,
        barcode: it.barcode,
      };
    });

    const extraDiscount = round2(Number(input.discountTotal ?? 0));
    if (!Number.isFinite(extraDiscount) || extraDiscount < 0) {
      throw new HttpError(400, 'Discount cannot be negative.');
    }
    discountTotal = round2(itemDiscountTotal + extraDiscount);
    const rawAmount = Math.max(0, round2(itemsNetTotal - extraDiscount));
    if (input.roundOff !== undefined && input.roundOff !== null && input.roundOff !== '') {
      roundOff = round2(Number(input.roundOff));
      if (!Number.isFinite(roundOff) || Math.abs(roundOff) > 10) {
        throw new HttpError(400, 'Round-off must be between -10 and 10.');
      }
    } else if (input.autoRoundOff === true) {
      roundOff = round2(Math.round(rawAmount) - rawAmount);
    }
    amount = Math.max(0, round2(rawAmount + roundOff));
    gstSummary = allowGst ? buildGstSummary(enrichedItems) : [];
  } else {
    amount = round2(input.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new HttpError(400, 'Amount must be greater than 0.');
    }
    subtotal = amount;
    taxableTotal = amount;
  }

  const { payments, paidAmt } = normalizePayments(input, amount, isTrade);
  const balanceDue = isTrade && !isOrder ? round2(amount - paidAmt) : 0;

  if ((balanceDue > 0 || input.channel === 'Credit') && !partyId && isTrade) {
    throw new HttpError(400, 'Select a party for a credit or partial-payment transaction.');
  }

  let channel = String(input.channel ?? '');
  if (!VALID_CHANNELS.has(channel)) {
    if (paidAmt === 0) channel = 'Credit';
    else if (payments.length > 1) channel = 'Multiple';
    else if (balanceDue > 0) channel = 'Partial';
    else channel = payments[0]?.account || 'Cash';
  }
  if (channel === 'Credit' && !isTrade) {
    throw new HttpError(400, 'Only Sale, Purchase, Orders, and Notes can be on credit.');
  }

  const cashIn = round2(
    payments.filter((p) => p.account === 'Cash').reduce((s, p) => s + p.amount, 0)
  );
  const bankIn = round2(
    payments.filter((p) => p.account === 'Bank').reduce((s, p) => s + p.amount, 0)
  );
  const cashSign = getCashSign(type);
  const cashDelta = round2(cashSign * cashIn);
  const bankDelta = round2(cashSign * bankIn);
  const cash = round2(cashDelta + bankDelta);

  let due = 0;
  if (type === 'Sale') due = balanceDue;
  else if (type === 'Purchase') due = round2(-balanceDue);
  else if (type === 'Credit Note') due = round2(-balanceDue);
  else if (type === 'Debit Note') due = balanceDue;
  else if (type === 'Sale Order') due = round2(-paidAmt);
  else if (type === 'Purchase Order') due = paidAmt;
  else if (type === 'Take Payment') due = round2(-amount);
  else if (type === 'Pay Party') due = amount;

  const customerPhone =
    String(input.customerPhone ?? input.phone ?? '').trim() || partyRow?.phone || '';
  const customerAddress =
    String(input.customerAddress ?? '').trim() || partyRow?.address || '';
  const customerGstin =
    String(input.customerGstin ?? '').trim().toUpperCase() ||
    String(partyRow?.gstin || '').trim().toUpperCase();

  if (partyId && due !== 0) {
    await tx.query('UPDATE parties SET balance = balance + $1, updated_at = NOW() WHERE id = $2', [
      due,
      partyId,
    ]);
  }

  if (cashDelta !== 0) {
    await tx.query(
      `INSERT INTO accounts (id, balance, updated_at)
       VALUES ('Cash', $1, NOW())
       ON CONFLICT (id) DO UPDATE SET balance = accounts.balance + EXCLUDED.balance, updated_at = NOW()`,
      [cashDelta]
    );
  }
  if (bankDelta !== 0) {
    await tx.query(
      `INSERT INTO accounts (id, balance, updated_at)
       VALUES ('Bank', $1, NOW())
       ON CONFLICT (id) DO UPDATE SET balance = accounts.balance + EXCLUDED.balance, updated_at = NOW()`,
      [bankDelta]
    );
  }

  let invoiceNo = String(input.invoiceNo ?? existingInvoiceNo ?? '').trim();
  if (!invoiceNo && isTrade) {
    const col = isSaleFamily ? 'next_invoice_seq' : 'next_bill_seq';
    const configuredPrefix = normalizeInvoicePrefix(storeCfg.invoice_prefix);
    const prefix =
      type === 'Sale'
        ? configuredPrefix
        : type === 'Sale Order'
        ? 'SO'
        : type === 'Credit Note'
        ? 'CN'
        : type === 'Purchase'
        ? 'BILL'
        : type === 'Purchase Order'
        ? 'PO'
        : 'DN';
    const seqRes = await tx.query(
      `UPDATE store_settings SET ${col} = ${col} + 1, updated_at = NOW() WHERE id = 1 RETURNING ${col}`
    );
    const usedNum = Math.max(1, Number(seqRes.rows[0]?.[col] || 2) - 1);
    const sep = prefix.endsWith('/') || prefix.endsWith('-') ? '' : '-';
    invoiceNo = `${prefix}${sep}${String(usedNum).padStart(4, '0')}`;
  }

  const entryTime = String(input.entryTime || '').trim().slice(0, 20) || nowTimeIndia();
  const gstRegisteredSnapshot = isSaleFamily ? isSellerGstRegistered : taxTotal > 0;
  const expenseCategory = expense
    ? String(input.expenseCategory || '').trim() || rawNote || 'Miscellaneous'
    : '';

  const attachments = normalizeAttachments(input.attachments);
  const firstItem = enrichedItems[0] || null;
  const itemSummary = enrichedItems.map((it) => `${it.name} × ${it.qty}`).join(', ');
  const note = expense
    ? rawNote || expenseCategory
    : [isTrade ? itemSummary : '', rawNote].filter(Boolean).join(' · ');
  const paymentType =
    paidAmt === 0
      ? 'Credit'
      : payments.length > 1
      ? 'Multiple'
      : balanceDue > 0
      ? 'Partial'
      : payments[0]?.method || channel;
  const terms = String(input.terms ?? '').trim();
  const idempotencyKey = input.idempotencyKey ? String(input.idempotencyKey).trim() : null;

  let entryRow;
  if (targetId) {
    const updRes = await tx.query(
      `UPDATE entries SET
        type = $2, date = $3, party_id = $4, product_id = $5, qty = $6, unit_rate = $7,
        unit_cost = $8, amount = $9, note = $10, channel = $11, due = $12, cash = $13,
        invoice_no = $14, payment_type = $15, received_amount = $16, balance_due = $17,
        discount_total = $18, tax_total = $19, subtotal = $20, total_qty = $21,
        state_of_supply = $22, terms = $23, payments_json = $24::jsonb,
        items_json = $25::jsonb, attachments_json = $26::jsonb,
        cash_delta = $27, bank_delta = $28, customer_phone = $29,
        entry_time = $30, customer_address = $31, customer_gstin = $32,
        gst_registered_snapshot = $33, taxable_total = $34, cgst_total = $35,
        sgst_total = $36, igst_total = $37, round_off = $38, gst_summary_json = $39::jsonb,
        expense_category = $40
       WHERE id = $1
       RETURNING *`,
      [
        targetId,
        type,
        date,
        partyId || null,
        firstItem?.productId || null,
        firstItem ? firstItem.qty : null,
        firstItem ? firstItem.rate : null,
        firstItem?.unitCost ?? null,
        amount,
        note,
        channel,
        due,
        cash,
        invoiceNo,
        paymentType,
        paidAmt,
        balanceDue,
        discountTotal,
        taxTotal,
        subtotal,
        totalQty,
        stateOfSupply,
        terms,
        JSON.stringify(payments),
        JSON.stringify(enrichedItems),
        JSON.stringify(attachments),
        cashDelta,
        bankDelta,
        customerPhone,
        entryTime,
        customerAddress,
        customerGstin,
        gstRegisteredSnapshot,
        taxableTotal,
        cgstTotal,
        sgstTotal,
        igstTotal,
        roundOff,
        JSON.stringify(gstSummary),
        expenseCategory,
      ]
    );
    entryRow = updRes.rows[0];
  } else {
    const entryId = crypto.randomUUID();
    const insRes = await tx.query(
      `INSERT INTO entries
       (id, type, date, party_id, product_id, qty, unit_rate, unit_cost, amount, note, channel, due, cash,
        invoice_no, payment_type, received_amount, balance_due, discount_total, tax_total, subtotal, total_qty,
        state_of_supply, terms, payments_json, items_json, attachments_json, cash_delta, bank_delta, idempotency_key, customer_phone,
        entry_time, customer_address, customer_gstin, gst_registered_snapshot, taxable_total, cgst_total, sgst_total, igst_total, round_off, gst_summary_json, expense_category)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24::jsonb,$25::jsonb,$26::jsonb,$27,$28,$29,$30,
               $31,$32,$33,$34,$35,$36,$37,$38,$39,$40::jsonb,$41)
       RETURNING *`,
      [
        entryId,
        type,
        date,
        partyId || null,
        firstItem?.productId || null,
        firstItem ? firstItem.qty : null,
        firstItem ? firstItem.rate : null,
        firstItem?.unitCost ?? null,
        amount,
        note,
        channel,
        due,
        cash,
        invoiceNo,
        paymentType,
        paidAmt,
        balanceDue,
        discountTotal,
        taxTotal,
        subtotal,
        totalQty,
        stateOfSupply,
        terms,
        JSON.stringify(payments),
        JSON.stringify(enrichedItems),
        JSON.stringify(attachments),
        cashDelta,
        bankDelta,
        idempotencyKey,
        customerPhone,
        entryTime,
        customerAddress,
        customerGstin,
        gstRegisteredSnapshot,
        taxableTotal,
        cgstTotal,
        sgstTotal,
        igstTotal,
        roundOff,
        JSON.stringify(gstSummary),
        expenseCategory,
      ]
    );
    entryRow = insRes.rows[0];
  }

  const logTimestamp = new Date(`${date}T12:00:00`).getTime();
  for (const it of enrichedItems) {
    await tx.query(
      `INSERT INTO entry_items
       (entry_id, product_id, item_name, hsn, qty, unit, rate, unit_cost, tax_mode, tax_rate,
        taxable_amount, cgst_rate, cgst_amount, sgst_rate, sgst_amount, igst_rate, igst_amount,
        tax_amount, discount_amount, total, description, serial_numbers, batch, mrp, quality, barcode)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22::jsonb,$23,$24,$25,$26)`,
      [
        entryRow.id,
        it.productId || null,
        it.name,
        it.hsn,
        it.qty,
        it.unit,
        it.rate,
        it.unitCost,
        it.taxMode,
        it.taxRate,
        it.taxableAmount,
        it.cgstRate,
        it.cgstAmount,
        it.sgstRate,
        it.sgstAmount,
        it.igstRate,
        it.igstAmount,
        it.taxAmount,
        it.discount,
        it.total,
        it.description,
        JSON.stringify(it.serialNumbers || []),
        it.batch,
        it.mrp,
        it.quality,
        it.barcode,
      ]
    );

    if (stockDir !== 0 && it.productId) {
      await tx.query(
        `INSERT INTO stock_logs (product_id, product_name, type, change, log_date, entry_id, unit_price, total_amount)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          it.productId,
          it.name,
          type,
          stockDir * it.qty,
          logTimestamp,
          entryRow.id,
          it.rate,
          it.total,
        ]
      );
    }
  }

  if (isTrade) {
    await applySerializedAndWarrantiesOnTx(tx, {
      type,
      entryRow,
      enrichedItems,
      productMap,
      partyRow,
      customerPhone,
      date,
      invoiceNo,
      HttpErrorCtor: HttpError,
    });
  }

  if (expense || targetId) {
    await logAudit(tx, {
      entityType: 'entry',
      entityId: entryRow.id,
      action: targetId ? 'update' : 'create',
      details: { type, amount, date, expenseCategory, invoiceNo },
    });
  }

  return mapEntry(entryRow, true);
}

export async function recordTransaction(db, input) {
  return db.withTransaction(async (tx) => {
    if (input.idempotencyKey) {
      const existing = await tx.query('SELECT * FROM entries WHERE idempotency_key = $1', [
        String(input.idempotencyKey).trim(),
      ]);
      if (existing.rows.length > 0) {
        return mapEntry(existing.rows[0], true);
      }
    }
    return applyTransactionInsideTx(tx, input, null, '');
  });
}

export async function updateTransaction(db, entryId, input) {
  return db.withTransaction(async (tx) => {
    const oldRes = await tx.query('SELECT * FROM entries WHERE id = $1 FOR UPDATE', [entryId]);
    if (!oldRes.rows.length) {
      throw new HttpError(404, 'Transaction not found.');
    }
    const oldEntry = oldRes.rows[0];
    await reverseEntryEffects(tx, oldEntry);
    await tx.query('DELETE FROM entry_items WHERE entry_id = $1', [entryId]);
    return applyTransactionInsideTx(tx, input, entryId, oldEntry.invoice_no || '');
  });
}

export async function deleteTransaction(db, entryId) {
  return db.withTransaction(async (tx) => {
    const oldRes = await tx.query('SELECT * FROM entries WHERE id = $1 FOR UPDATE', [entryId]);
    if (!oldRes.rows.length) {
      throw new HttpError(404, 'Transaction not found.');
    }
    const oldEntry = oldRes.rows[0];
    await reverseEntryEffects(tx, oldEntry);
    await tx.query('DELETE FROM entries WHERE id = $1', [entryId]);
    await logAudit(tx, {
      entityType: 'entry',
      entityId: entryId,
      action: 'delete',
      details: {
        type: oldEntry.type,
        amount: Number(oldEntry.amount),
        date: oldEntry.date,
        invoiceNo: oldEntry.invoice_no || '',
        note: oldEntry.note || '',
      },
    });
    return { ok: true, id: entryId };
  });
}

export async function getInvoiceData(db, entryId) {
  const entryRes = await db.query('SELECT * FROM entries WHERE id = $1', [entryId]);
  if (!entryRes.rows.length) {
    throw new HttpError(404, 'Invoice not found.');
  }
  const entry = mapEntry(entryRes.rows[0], true);

  const [itemsRes, partyRes, settingsRes, warrantiesRes] = await Promise.all([
    db.query('SELECT * FROM entry_items WHERE entry_id = $1 ORDER BY seq ASC', [entryId]),
    entry.party
      ? db.query('SELECT * FROM parties WHERE id = $1', [entry.party])
      : Promise.resolve({ rows: [] }),
    db.query(
      `SELECT shop_name, shop_logo, email, phone, shop_address, website_url, gst_registered, gstin,
              default_state, invoice_prefix, invoice_terms, warranty_info, signature_text, invoice_thank_you
       FROM store_settings WHERE id = 1`
    ),
    db.query('SELECT * FROM warranties WHERE entry_id = $1 ORDER BY created_at ASC', [entryId]),
  ]);

  const party = partyRes.rows[0] ? mapParty(partyRes.rows[0], true) : null;
  const s = settingsRes.rows[0] || {};
  const shopSettings = {
    shop: s.shop_name || DEFAULT_SHOP_NAME,
    shopLogo: s.shop_logo || '',
    email: s.email || '',
    phone: settingsRes.rows.length ? s.phone || '' : DEFAULT_SHOP_PHONE,
    shopAddress: s.shop_address || '',
    websiteUrl: settingsRes.rows.length ? s.website_url || '' : DEFAULT_WEBSITE_URL,
    gstRegistered: Boolean(s.gst_registered && String(s.gstin || '').trim()),
    gstin: s.gstin || '',
    defaultState: s.default_state || '',
    invoicePrefix: normalizeInvoicePrefix(s.invoice_prefix),
    invoiceTerms: s.invoice_terms || '',
    warrantyInfo: s.warranty_info || '',
    signatureText: s.signature_text || 'Authorised Signatory',
    invoiceThankYou: s.invoice_thank_you || DEFAULT_THANK_YOU,
  };

  // Preserve historical tax eligibility & saved details from the transaction itself
  const sellerStateNorm = normalizeStateName(shopSettings.defaultState);
  const placeOfSupply = entry.stateOfSupply || party?.state || shopSettings.defaultState || '';
  const placeStateNorm = normalizeStateName(placeOfSupply);
  const isInterState = Boolean(
    sellerStateNorm && placeStateNorm && sellerStateNorm !== placeStateNorm
  );

  const rawItems = itemsRes.rows.length
    ? itemsRes.rows.map((r) => ({
        name: r.item_name,
        hsn: r.hsn || '',
        qty: Number(r.qty || 1),
        unit: r.unit || 'Piece',
        rate: Number(r.rate || 0),
        taxMode: r.tax_mode || 'Without Tax',
        taxRate: Number(r.tax_rate || 0),
        taxableAmount: Number(r.taxable_amount || 0),
        cgstRate: Number(r.cgst_rate || 0),
        cgstAmount: Number(r.cgst_amount || 0),
        sgstRate: Number(r.sgst_rate || 0),
        sgstAmount: Number(r.sgst_amount || 0),
        igstRate: Number(r.igst_rate || 0),
        igstAmount: Number(r.igst_amount || 0),
        taxAmount: Number(r.tax_amount || 0),
        discount: Number(r.discount_amount || 0),
        total: Number(r.total || 0),
        description: r.description || '',
        serialNumbers: parseJsonField(r.serial_numbers, []),
        batch: r.batch || '',
        mrp: Number(r.mrp || 0),
        quality: r.quality || '',
        barcode: r.barcode || '',
      }))
    : entry.items || [];

  const items = rawItems.map((it) => {
    const qty = Number(it.qty || 1);
    const rate = Number(it.rate || 0);
    const discount = Number(it.discount || 0);
    const taxAmount = Number(it.taxAmount || 0);
    const taxRate = Number(it.taxRate || 0);
    const total = Number(it.total || 0);
    let taxableAmount = Number(it.taxableAmount || 0);
    if (taxableAmount === 0 && (total > 0 || rate > 0)) {
      taxableAmount = round2(Math.max(0, total - taxAmount));
    }
    let cgstRate = Number(it.cgstRate || 0);
    let cgstAmount = Number(it.cgstAmount || 0);
    let sgstRate = Number(it.sgstRate || 0);
    let sgstAmount = Number(it.sgstAmount || 0);
    let igstRate = Number(it.igstRate || 0);
    let igstAmount = Number(it.igstAmount || 0);
    if (taxAmount > 0 && cgstAmount === 0 && sgstAmount === 0 && igstAmount === 0) {
      if (isInterState) {
        igstRate = taxRate;
        igstAmount = taxAmount;
      } else {
        cgstRate = round2(taxRate / 2);
        sgstRate = round2(taxRate / 2);
        cgstAmount = round2(taxAmount / 2);
        sgstAmount = round2(taxAmount - cgstAmount);
      }
    }
    return {
      ...it,
      taxableAmount,
      cgstRate,
      cgstAmount,
      sgstRate,
      sgstAmount,
      igstRate,
      igstAmount,
    };
  });

  if (!entry.customerPhone && party?.phone) {
    entry.customerPhone = party.phone;
  }
  if (!entry.customerAddress && party?.address) {
    entry.customerAddress = party.address;
  }
  if (!entry.customerGstin && party?.gstin) {
    entry.customerGstin = party.gstin;
  }
  entry.placeOfSupply = placeOfSupply;
  entry.isInterState = isInterState;

  if (entry.gstRegistered === null) {
    entry.gstRegistered = Boolean(entry.taxTotal > 0);
  }
  if (!entry.taxableTotal && items.length) {
    entry.taxableTotal = round2(items.reduce((s, it) => s + it.taxableAmount, 0));
  }
  if (!entry.cgstTotal && !entry.sgstTotal && !entry.igstTotal && items.length) {
    entry.cgstTotal = round2(items.reduce((s, it) => s + it.cgstAmount, 0));
    entry.sgstTotal = round2(items.reduce((s, it) => s + it.sgstAmount, 0));
    entry.igstTotal = round2(items.reduce((s, it) => s + it.igstAmount, 0));
  }
  if ((!Array.isArray(entry.gstSummary) || !entry.gstSummary.length) && entry.gstRegistered) {
    entry.gstSummary = buildGstSummary(items);
  }

  const warranties = warrantiesRes.rows.map((r) => mapWarranty(r));
  return { entry, items, party, shopSettings, warranties };
}

export function validateBackupPayload(d) {
  const hasStrings = (v, fields) =>
    Boolean(v) && typeof v === 'object' && fields.every((k) => typeof v[k] === 'string');
  const hasNumbers = (v, fields) => fields.every((k) => Number.isFinite(v[k]));

  if (!d || typeof d !== 'object') {
    throw new HttpError(400, 'Invalid backup file.');
  }

  const products = d.products;
  const log = d.log;
  const parties = d.parties ?? [];
  const entries = d.entries ?? [];
  const shop = d.shop ?? 'Bismillah Mobiles';

  if (
    !Array.isArray(products) ||
    !products.every(
      (p) =>
        hasStrings(p, ['id', 'name', 'category', 'code', 'desc']) &&
        ID_PATTERN.test(p.id) &&
        hasNumbers(p, ['cost', 'qty', 'sale']) &&
        p.cost >= 0 &&
        p.sale >= 0 &&
        Number.isInteger(p.qty) &&
        isValidPhoto(p.photo || '')
    ) ||
    !Array.isArray(log) ||
    !log.every(
      (t) =>
        hasStrings(t, ['id', 'name', 'type']) &&
        hasNumbers(t, ['change', 'date']) &&
        Number.isInteger(t.change)
    ) ||
    !Array.isArray(parties) ||
    !parties.every(
      (p) =>
        hasStrings(p, ['id', 'name', 'phone']) &&
        ID_PATTERN.test(p.id) &&
        hasNumbers(p, ['open'])
    ) ||
    !Array.isArray(entries) ||
    !entries.every(
      (e) =>
        hasStrings(e, ['type', 'note', 'date', 'channel']) &&
        VALID_ENTRY_TYPES.has(e.type) &&
        VALID_CHANNELS.has(e.channel) &&
        hasNumbers(e, ['amount', 'due', 'cash'])
    ) ||
    typeof shop !== 'string'
  ) {
    throw new HttpError(400, 'Invalid backup format.');
  }

  const productIds = new Set(products.map((p) => p.id));
  const partyIds = new Set(parties.map((p) => p.id));

  for (const t of log) {
    if (!productIds.has(t.id)) {
      throw new HttpError(400, `Stock log references unknown item ID: ${t.id}`);
    }
  }
  for (const e of entries) {
    if (e.party && !partyIds.has(e.party)) {
      throw new HttpError(400, `Entry references unknown party ID: ${e.party}`);
    }
  }

  return {
    shop: shop.trim() || 'Bismillah Mobiles',
    products,
    log,
    parties,
    entries: entries.map((e) => ({
      ...e,
      id: e.id && ID_PATTERN.test(e.id) ? e.id : crypto.randomUUID(),
    })),
  };
}

export async function restoreBackup(db, payload) {
  const clean = validateBackupPayload(payload);

  await db.withTransaction(async (tx) => {
    await tx.query('DELETE FROM stock_logs');
    await tx.query('DELETE FROM entry_items');
    await tx.query('DELETE FROM entries');
    await tx.query('DELETE FROM parties');
    await tx.query('DELETE FROM products');
    await tx.query(
      "UPDATE accounts SET balance = 0, updated_at = NOW() WHERE id IN ('Cash', 'Bank')"
    );

    await tx.query(
      `INSERT INTO store_settings (id, shop_name, updated_at)
       VALUES (1, $1, NOW())
       ON CONFLICT (id) DO UPDATE SET shop_name = EXCLUDED.shop_name, updated_at = NOW()`,
      [clean.shop]
    );

    for (const p of clean.products) {
      await tx.query(
        `INSERT INTO products
         (id, name, code, category, description, sale, cost, qty, kind, unit, hsn, batch, serial, basis, photo)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [
          p.id,
          p.name.trim(),
          p.code.trim(),
          p.category.trim(),
          p.desc.trim(),
          round2(p.sale),
          round2(p.cost),
          p.qty,
          p.kind === 'Service' ? 'Service' : 'Product',
          String(p.unit || 'Piece'),
          String(p.hsn || ''),
          String(p.batch || ''),
          String(p.serial || ''),
          p.basis === 'With tax' ? 'With tax' : 'Without tax',
          String(p.photo || ''),
        ]
      );
    }

    const partyBalances = new Map();
    for (const p of clean.parties) {
      partyBalances.set(p.id, round2(p.open));
    }
    const accountBalances = { Cash: 0, Bank: 0 };

    for (const e of clean.entries) {
      if (e.party && partyBalances.has(e.party)) {
        partyBalances.set(e.party, round2(partyBalances.get(e.party) + e.due));
      }
      if (e.channel === 'Cash' || e.channel === 'Bank') {
        accountBalances[e.channel] = round2(accountBalances[e.channel] + e.cash);
      }
    }

    for (const p of clean.parties) {
      await tx.query(
        `INSERT INTO parties (id, name, phone, open_balance, balance, date, party_group)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          p.id,
          p.name.trim(),
          p.phone.trim(),
          round2(p.open),
          partyBalances.get(p.id) ?? round2(p.open),
          String(p.date || todayIso()),
          String(p.group || 'General'),
        ]
      );
    }

    const entryIds = new Set();
    for (const e of clean.entries) {
      entryIds.add(e.id);
      const cDelta = e.channel === 'Cash' ? round2(e.cash) : 0;
      const bDelta = e.channel === 'Bank' ? round2(e.cash) : 0;
      await tx.query(
        `INSERT INTO entries (id, type, date, party_id, amount, note, channel, due, cash, cash_delta, bank_delta, received_amount, balance_due, subtotal)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [
          e.id,
          e.type,
          e.date,
          e.party || null,
          round2(e.amount),
          e.note,
          e.channel,
          round2(e.due),
          round2(e.cash),
          cDelta,
          bDelta,
          e.channel === 'Credit' ? 0 : round2(e.amount),
          e.channel === 'Credit' ? round2(e.amount) : 0,
          round2(e.amount),
        ]
      );
    }

    for (const t of clean.log) {
      const linkedEntry = t.entry && entryIds.has(t.entry) ? t.entry : null;
      await tx.query(
        `INSERT INTO stock_logs (product_id, product_name, type, change, log_date, entry_id)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [t.id, t.name, t.type, t.change, Math.trunc(t.date), linkedEntry]
      );
    }

    for (const channel of ['Cash', 'Bank']) {
      await tx.query(
        `INSERT INTO accounts (id, balance, updated_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (id) DO UPDATE SET balance = EXCLUDED.balance, updated_at = NOW()`,
        [channel, accountBalances[channel]]
      );
    }
  });

  return getStoreState(db);
}
