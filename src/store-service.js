import crypto from 'node:crypto';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const VALID_ENTRY_TYPES = new Set(['Sale', 'Purchase', 'Expense', 'Take Payment', 'Pay Party']);
const VALID_CHANNELS = new Set(['Cash', 'Bank', 'Credit']);
const ID_PATTERN = /^[\w-]+$/;

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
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

function mapProduct(row) {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    category: row.category,
    desc: row.description,
    sale: Number(row.sale),
    cost: Number(row.cost),
    qty: Number(row.qty),
    kind: row.kind,
    unit: row.unit,
    hsn: row.hsn,
    batch: row.batch,
    serial: row.serial,
    basis: row.basis,
    photo: row.photo,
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
  if (row.entry_id) {
    item.entry = row.entry_id;
  }
  return item;
}

function computeReports({ products, parties, entries, accounts }) {
  const totals = {
    Sale: 0,
    Purchase: 0,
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
  const [settingsRes, accountsRes, productsRes, partiesRes, entriesRes, logsRes] =
    await Promise.all([
      db.query(
        'SELECT shop_name, email, phone, reports_tutorial_dismissed FROM store_settings WHERE id = 1'
      ),
      db.query('SELECT id, balance FROM accounts'),
      db.query('SELECT * FROM products ORDER BY sort_order ASC, created_at ASC'),
      db.query('SELECT * FROM parties ORDER BY sort_order ASC, created_at ASC'),
      db.query('SELECT * FROM entries ORDER BY seq ASC'),
      db.query('SELECT * FROM stock_logs ORDER BY seq ASC'),
    ]);

  const settings = settingsRes.rows[0] || {};
  const shop = settings.shop_name || 'Bismillah Mobiles';
  const email = settings.email || '';
  const phone = settings.phone || '';
  const reportsTutorialDismissed = Boolean(settings.reports_tutorial_dismissed);
  const accounts = { Cash: 0, Bank: 0 };
  for (const row of accountsRes.rows) {
    accounts[row.id] = Number(row.balance);
  }
  const products = productsRes.rows.map(mapProduct);
  const parties = partiesRes.rows.map((r) => mapParty(r, true));
  const entries = entriesRes.rows.map((r) => mapEntry(r, true));
  const log = logsRes.rows.map(mapLog);

  return {
    shop,
    email,
    phone,
    reportsTutorialDismissed,
    products,
    log,
    parties,
    entries,
    accounts,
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
    shop: settingsRes.rows[0]?.shop_name || 'Bismillah Mobiles',
    products: productsRes.rows.map(mapProduct),
    log: logsRes.rows.map(mapLog),
    parties: partiesRes.rows.map((r) => mapParty(r, false)),
    entries: entriesRes.rows.map((r) => mapEntry(r, false)),
  };
}

export async function updateSettings(db, input = {}) {
  const curRes = await db.query(
    'SELECT shop_name, email, phone, reports_tutorial_dismissed FROM store_settings WHERE id = 1'
  );
  const cur = curRes.rows[0] || {
    shop_name: 'Bismillah Mobiles',
    email: '',
    phone: '',
    reports_tutorial_dismissed: false,
  };

  const shop =
    input.shop !== undefined ? String(input.shop ?? '').trim() : cur.shop_name || 'Bismillah Mobiles';
  if (!shop) throw new HttpError(400, 'Enter the company name.');
  if (shop.length > 120) throw new HttpError(400, 'Company name is too long.');

  const email = input.email !== undefined ? String(input.email ?? '').trim() : cur.email || '';
  if (email.length > 160) throw new HttpError(400, 'Email is too long.');

  const phone = input.phone !== undefined ? String(input.phone ?? '').trim() : cur.phone || '';
  if (phone.length > 40) throw new HttpError(400, 'Phone number is too long.');

  const dismissed =
    input.reportsTutorialDismissed !== undefined
      ? Boolean(input.reportsTutorialDismissed)
      : Boolean(cur.reports_tutorial_dismissed);

  await db.query(
    `INSERT INTO store_settings (id, shop_name, email, phone, reports_tutorial_dismissed, updated_at)
     VALUES (1, $1, $2, $3, $4, NOW())
     ON CONFLICT (id) DO UPDATE SET
       shop_name = EXCLUDED.shop_name,
       email = EXCLUDED.email,
       phone = EXCLUDED.phone,
       reports_tutorial_dismissed = EXCLUDED.reports_tutorial_dismissed,
       updated_at = NOW()`,
    [shop, email, phone, dismissed]
  );
  return getStoreState(db);
}

export async function updateShopName(db, shopName) {
  return updateSettings(db, { shop: shopName });
}

export async function createOrUpdateProduct(db, input, existingId = null) {
  const name = String(input.name ?? '').trim();
  const code = String(input.code ?? '').trim();
  const category = String(input.category ?? '').trim();
  const desc = String(input.desc ?? '').trim();
  const kind = input.kind === 'Service' ? 'Service' : 'Product';
  const unit = String(input.unit ?? 'Piece').trim() || 'Piece';
  const hsn = String(input.hsn ?? '').trim();
  const batch = String(input.batch ?? '').trim();
  const serial = String(input.serial ?? '').trim();
  const basis = input.basis === 'With tax' ? 'With tax' : 'Without tax';
  const photo = String(input.photo ?? '');

  const sale = Number(input.sale ?? 0);
  const cost = Number(input.cost ?? 0);

  if (!name) throw new HttpError(400, 'Enter the item name.');
  if (name.length > 150) throw new HttpError(400, 'Item name must be 150 characters or fewer.');
  if (!Number.isFinite(sale) || sale < 0) throw new HttpError(400, 'Enter a valid sale price.');
  if (!Number.isFinite(cost) || cost < 0) throw new HttpError(400, 'Enter a valid purchase price.');
  if (!isValidPhoto(photo)) {
    throw new HttpError(400, 'Photo must be a valid JPEG, PNG, WEBP, or GIF under 700 KB.');
  }

  return db.withTransaction(async (tx) => {
    if (code) {
      const dup = await tx.query(
        'SELECT id FROM products WHERE code = $1 AND ($2::text IS NULL OR id <> $2)',
        [code, existingId]
      );
      if (dup.rows.length > 0) {
        throw new HttpError(409, 'This barcode is already in use.');
      }
    }

    if (existingId) {
      const cur = await tx.query('SELECT * FROM products WHERE id = $1 FOR UPDATE', [existingId]);
      if (!cur.rows.length) throw new HttpError(404, 'Item not found.');

      const res = await tx.query(
        `UPDATE products
         SET name = $2, code = $3, category = $4, description = $5,
             sale = $6, cost = $7, kind = $8, unit = $9, hsn = $10,
             batch = $11, serial = $12, basis = $13, photo = $14, updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [
          existingId,
          name,
          code,
          category,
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
        ]
      );
      return mapProduct(res.rows[0]);
    }

    const qty = Number(input.qty ?? 0);
    if (!Number.isInteger(qty) || qty < 0) {
      throw new HttpError(400, 'Opening stock must be a whole number 0 or greater.');
    }

    const id = input.id && ID_PATTERN.test(input.id) ? input.id : crypto.randomUUID();
    const res = await tx.query(
      `INSERT INTO products
       (id, name, code, category, description, sale, cost, qty, kind, unit, hsn, batch, serial, basis, photo)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       RETURNING *`,
      [
        id,
        name,
        code,
        category,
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
      ]
    );

    if (qty > 0) {
      await tx.query(
        `INSERT INTO stock_logs (product_id, product_name, type, change, log_date)
         VALUES ($1, $2, 'Opening stock', $3, $4)`,
        [id, name, qty, Date.now()]
      );
    }

    return mapProduct(res.rows[0]);
  });
}

export async function adjustProductStock(db, productId, input) {
  const type = input.type;
  const qty = Number(input.qty);
  if (type !== 'Purchase' && type !== 'Sale') {
    throw new HttpError(400, 'Stock adjustment type must be Purchase or Sale.');
  }
  if (!Number.isInteger(qty) || qty < 1) {
    throw new HttpError(400, 'Quantity must be a positive whole number.');
  }
  const change = type === 'Sale' ? -qty : qty;

  return db.withTransaction(async (tx) => {
    const res = await tx.query('SELECT * FROM products WHERE id = $1 FOR UPDATE', [productId]);
    if (!res.rows.length) throw new HttpError(404, 'Item not found.');
    const product = res.rows[0];
    if (Number(product.qty) + change < 0) {
      throw new HttpError(400, 'Quantity exceeds available stock.');
    }

    const updated = await tx.query(
      'UPDATE products SET qty = qty + $1, updated_at = NOW() WHERE id = $2 RETURNING *',
      [change, productId]
    );
    await tx.query(
      `INSERT INTO stock_logs (product_id, product_name, type, change, log_date)
       VALUES ($1, $2, $3, $4, $5)`,
      [productId, product.name, type, change, Date.now()]
    );
    return mapProduct(updated.rows[0]);
  });
}

export async function createOrUpdateParty(db, input, existingId = null) {
  const name = String(input.name ?? '').trim();
  const phone = String(input.phone ?? '').trim();
  const open = round2(input.open ?? 0);

  if (!name) throw new HttpError(400, 'Enter a party name.');
  if (!Number.isFinite(open)) throw new HttpError(400, 'Enter a valid opening balance.');

  return db.withTransaction(async (tx) => {
    if (existingId) {
      const cur = await tx.query('SELECT * FROM parties WHERE id = $1 FOR UPDATE', [existingId]);
      if (!cur.rows.length) throw new HttpError(404, 'Party not found.');
      const existing = cur.rows[0];
      const deltaOpen = round2(open - Number(existing.open_balance));

      const res = await tx.query(
        `UPDATE parties
         SET name = $2, phone = $3, open_balance = $4, balance = balance + $5, updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [existingId, name, phone, open, deltaOpen]
      );
      return mapParty(res.rows[0], true);
    }

    const id = input.id && ID_PATTERN.test(input.id) ? input.id : crypto.randomUUID();
    const date = String(input.date || todayIso());
    const res = await tx.query(
      `INSERT INTO parties (id, name, phone, open_balance, balance, date)
       VALUES ($1, $2, $3, $4, $4, $5)
       RETURNING *`,
      [id, name, phone, open, date]
    );
    return mapParty(res.rows[0], true);
  });
}

export async function recordTransaction(db, input) {
  const type = String(input.type ?? '');
  if (!VALID_ENTRY_TYPES.has(type)) {
    throw new HttpError(400, 'Invalid transaction type.');
  }

  const trade = type === 'Sale' || type === 'Purchase';
  const expense = type === 'Expense';
  const payment = !expense && !trade;

  const channel = String(input.channel ?? '');
  if (!VALID_CHANNELS.has(channel)) {
    throw new HttpError(400, 'Invalid account channel.');
  }
  const credit = channel === 'Credit';
  if (credit && !trade) {
    throw new HttpError(400, 'Only Sale and Purchase can be on credit.');
  }

  const date = String(input.date || todayIso());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new HttpError(400, 'Date must be in YYYY-MM-DD format.');
  }

  const partyId = expense ? '' : String(input.party ?? '').trim();
  if (credit && !partyId) {
    throw new HttpError(400, 'Select a party for a credit transaction.');
  }
  if (payment && !partyId) {
    throw new HttpError(400, 'Select a party for this payment.');
  }

  const rawNote = String(input.note ?? '').trim();
  if (expense && !rawNote) {
    throw new HttpError(400, 'Enter an expense category or description.');
  }

  let qty = null;
  let rate = null;
  let amount = 0;

  if (trade) {
    qty = Number(input.qty);
    rate = Number(input.rate);
    if (!input.item) throw new HttpError(400, 'Select an item.');
    if (!Number.isInteger(qty) || qty < 1) {
      throw new HttpError(400, 'Quantity must be a positive whole number.');
    }
    if (!Number.isFinite(rate) || rate < 0) {
      throw new HttpError(400, 'Unit price must be 0 or greater.');
    }
    amount = round2(qty * rate);
  } else {
    amount = round2(input.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new HttpError(400, 'Amount must be greater than 0.');
    }
  }

  const direction = type === 'Sale' || type === 'Take Payment' ? 1 : -1;
  const due = credit ? round2(direction * amount) : payment ? round2(-direction * amount) : 0;
  const cash = credit ? 0 : round2(direction * amount);

  return db.withTransaction(async (tx) => {
    let product = null;
    let stockChange = 0;

    if (trade) {
      const prodRes = await tx.query('SELECT * FROM products WHERE id = $1 FOR UPDATE', [
        input.item,
      ]);
      if (!prodRes.rows.length) {
        throw new HttpError(404, 'Selected item was not found.');
      }
      product = prodRes.rows[0];
      stockChange = type === 'Sale' ? -qty : qty;
      if (Number(product.qty) + stockChange < 0) {
        throw new HttpError(400, 'Quantity exceeds available stock.');
      }
      await tx.query(
        'UPDATE products SET qty = qty + $1, updated_at = NOW() WHERE id = $2',
        [stockChange, product.id]
      );
    }

    if (partyId) {
      const partyRes = await tx.query('SELECT id FROM parties WHERE id = $1 FOR UPDATE', [partyId]);
      if (!partyRes.rows.length) {
        throw new HttpError(404, 'Selected party was not found.');
      }
      if (due !== 0) {
        await tx.query(
          'UPDATE parties SET balance = balance + $1, updated_at = NOW() WHERE id = $2',
          [due, partyId]
        );
      }
    }

    if (cash !== 0) {
      await tx.query(
        `INSERT INTO accounts (id, balance, updated_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (id) DO UPDATE SET balance = accounts.balance + EXCLUDED.balance, updated_at = NOW()`,
        [channel, cash]
      );
    }

    const entryId = crypto.randomUUID();
    const note = [trade ? `${product.name} × ${qty}` : '', rawNote].filter(Boolean).join(' · ');
    const unitCost =
      type === 'Sale' && product && Number(product.cost) > 0 ? round2(product.cost) : null;

    const entryRes = await tx.query(
      `INSERT INTO entries
       (id, type, date, party_id, product_id, qty, unit_rate, unit_cost, amount, note, channel, due, cash)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       RETURNING *`,
      [
        entryId,
        type,
        date,
        partyId || null,
        product ? product.id : null,
        qty,
        rate !== null ? round2(rate) : null,
        unitCost,
        amount,
        note,
        channel,
        due,
        cash,
      ]
    );

    if (trade) {
      const logTimestamp = new Date(`${date}T12:00:00`).getTime();
      await tx.query(
        `INSERT INTO stock_logs (product_id, product_name, type, change, log_date, entry_id)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [product.id, product.name, type, stockChange, logTimestamp, entryId]
      );
    }

    return mapEntry(entryRes.rows[0], true);
  });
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
        p.qty >= 0 &&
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
    await tx.query('DELETE FROM entries');
    await tx.query('DELETE FROM parties');
    await tx.query('DELETE FROM products');
    await tx.query("UPDATE accounts SET balance = 0, updated_at = NOW() WHERE id IN ('Cash', 'Bank')");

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
        `INSERT INTO parties (id, name, phone, open_balance, balance, date)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          p.id,
          p.name.trim(),
          p.phone.trim(),
          round2(p.open),
          partyBalances.get(p.id) ?? round2(p.open),
          String(p.date || todayIso()),
        ]
      );
    }

    const entryIds = new Set();
    for (const e of clean.entries) {
      entryIds.add(e.id);
      await tx.query(
        `INSERT INTO entries (id, type, date, party_id, amount, note, channel, due, cash)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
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
