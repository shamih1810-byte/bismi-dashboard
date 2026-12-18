import crypto from 'node:crypto';

export const CLAIM_STATUSES = [
  'Pending',
  'Under Inspection',
  'Sent to Service Centre',
  'Repaired',
  'Replaced',
  'Rejected',
  'Completed',
];

export const WARRANTY_TYPES = ['Manufacturer', 'Shop', 'Extended Warranty'];
export const WARRANTY_UNITS = ['Days', 'Months', 'Years'];

export function todayIstIso() {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function calculateWarrantyExpiry(startDateIso, duration, unit = 'Months') {
  const dur = Math.max(0, Math.trunc(Number(duration || 0)));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(startDateIso || ''))) return '';
  if (dur === 0) return String(startDateIso);

  const [y, m, d] = startDateIso.split('-').map(Number);
  if (unit === 'Days') {
    const dt = new Date(Date.UTC(y, m - 1, d + dur));
    return dt.toISOString().slice(0, 10);
  }
  if (unit === 'Years') {
    const targetYear = y + dur;
    const maxDay = new Date(Date.UTC(targetYear, m, 0)).getUTCDate();
    const dt = new Date(Date.UTC(targetYear, m - 1, Math.min(d, maxDay)));
    return dt.toISOString().slice(0, 10);
  }
  // Months (default): clamp to last day of target month cleanly
  const totalMonths = (y * 12) + (m - 1) + dur;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = totalMonths % 12;
  const maxDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const dt = new Date(Date.UTC(targetYear, targetMonth, Math.min(d, maxDay)));
  return dt.toISOString().slice(0, 10);
}

function daysBetweenIso(fromIso, toIso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromIso) || !/^\d{4}-\d{2}-\d{2}$/.test(toIso)) return null;
  const [y1, m1, d1] = fromIso.split('-').map(Number);
  const [y2, m2, d2] = toIso.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

export function computeWarrantyLifecycle(w, referenceIso = todayIstIso()) {
  if (w.status === 'Voided') return 'Voided';
  if (!w.expiryDate) return 'Active';
  const remainingDays = daysBetweenIso(referenceIso, w.expiryDate);
  if (remainingDays === null) return w.status || 'Active';
  if (remainingDays < 0) return 'Expired';
  if (remainingDays <= 30) return 'Expiring Soon';
  return 'Active';
}

export function parseJsonSafe(val, fallback) {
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

export function mapSerializedUnit(row) {
  return {
    id: row.id,
    productId: row.product_id || '',
    productName: row.product_name || '',
    brand: row.brand || '',
    model: row.model || '',
    variant: row.variant || '',
    imei1: row.imei1 || '',
    imei2: row.imei2 || '',
    serialNumber: row.serial_number || '',
    status: row.status || 'Available',
    purchaseEntryId: row.purchase_entry_id || '',
    purchaseDate: row.purchase_date || '',
    supplierId: row.supplier_id || '',
    supplierName: row.supplier_name || '',
    unitCost: row.unit_cost !== null && row.unit_cost !== undefined ? Number(row.unit_cost) : null,
    saleEntryId: row.sale_entry_id || '',
    saleDate: row.sale_date || '',
    customerId: row.customer_id || '',
    customerName: row.customer_name || '',
    invoiceNo: row.invoice_no || '',
    notes: row.notes || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapWarranty(row, todayIso = todayIstIso()) {
  const mapped = {
    id: row.id,
    certificateNo: row.certificate_no || '',
    entryId: row.entry_id || '',
    invoiceNo: row.invoice_no || '',
    productId: row.product_id || '',
    productName: row.product_name || '',
    serializedUnitId: row.serialized_unit_id || '',
    imei1: row.imei1 || '',
    imei2: row.imei2 || '',
    serialNumber: row.serial_number || '',
    partyId: row.party_id || '',
    customerName: row.customer_name || '',
    customerPhone: row.customer_phone || '',
    warrantyType: row.warranty_type || 'Manufacturer',
    warrantyDuration: Number(row.warranty_duration || 0),
    warrantyUnit: row.warranty_unit || 'Months',
    warrantyProvider: row.warranty_provider || '',
    warrantyTerms: row.warranty_terms || '',
    warrantyExclusions: row.warranty_exclusions || '',
    startDate: row.start_date || '',
    expiryDate: row.expiry_date || '',
    status: row.status || 'Active',
    manualOverride: Boolean(row.manual_override),
    notes: row.notes || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  mapped.computedStatus = computeWarrantyLifecycle(mapped, todayIso);
  mapped.daysRemaining = mapped.expiryDate ? daysBetweenIso(todayIso, mapped.expiryDate) : null;
  return mapped;
}

export function mapWarrantyClaim(row) {
  return {
    id: row.id,
    claimNo: row.claim_no || '',
    warrantyId: row.warranty_id || '',
    entryId: row.entry_id || '',
    invoiceNo: row.invoice_no || '',
    partyId: row.party_id || '',
    customerName: row.customer_name || '',
    customerPhone: row.customer_phone || '',
    productId: row.product_id || '',
    productName: row.product_name || '',
    imei1: row.imei1 || '',
    serialNumber: row.serial_number || '',
    claimDate: row.claim_date || '',
    reportedIssue: row.reported_issue || '',
    serviceCentre: row.service_centre || '',
    expectedCompletionDate: row.expected_completion_date || '',
    repairNotes: row.repair_notes || '',
    replacementDetails: row.replacement_details || '',
    serviceCost: Number(row.service_cost || 0),
    status: row.status || 'Pending',
    history: parseJsonSafe(row.history_json, []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function logAudit(tx, { entityType, entityId, action, details = {}, actor = 'owner' }) {
  await tx.query(
    `INSERT INTO audit_logs (entity_type, entity_id, action, actor, details_json)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [entityType, String(entityId || ''), action, actor, JSON.stringify(details || {})]
  );
}

export function extractNormalizedItemUnits(it) {
  if (Array.isArray(it.serializedUnits) && it.serializedUnits.length > 0) {
    return it.serializedUnits
      .map((u) => ({
        id: u?.id ? String(u.id).trim() : '',
        imei1: String(u?.imei1 || '').trim(),
        imei2: String(u?.imei2 || '').trim(),
        serialNumber: String(u?.serialNumber || u?.serial || '').trim(),
        brand: String(u?.brand || '').trim(),
        model: String(u?.model || '').trim(),
        variant: String(u?.variant || '').trim(),
      }))
      .filter((u) => u.imei1 || u.serialNumber || u.imei2);
  }
  if (Array.isArray(it.serialNumbers) && it.serialNumbers.length > 0) {
    return it.serialNumbers
      .map((raw) => String(raw || '').trim())
      .filter(Boolean)
      .map((code) => {
        const looksImei = /^\d{14,17}$/.test(code);
        return {
          id: '',
          imei1: looksImei ? code : '',
          imei2: '',
          serialNumber: looksImei ? '' : code,
          brand: '',
          model: '',
          variant: '',
        };
      });
  }
  return [];
}

async function nextSeqCode(tx, col, prefix) {
  const res = await tx.query(
    `UPDATE store_settings SET ${col} = ${col} + 1, updated_at = NOW() WHERE id = 1 RETURNING ${col}`
  );
  const num = Math.max(1, Number(res.rows[0]?.[col] || 2) - 1);
  return `${prefix}-${String(num).padStart(4, '0')}`;
}

export async function findSerializedUnitByCode(tx, code) {
  const clean = String(code || '').trim();
  if (!clean) return null;
  const res = await tx.query(
    `SELECT * FROM serialized_units
     WHERE LOWER(imei1) = LOWER($1) OR LOWER(imei2) = LOWER($1) OR LOWER(serial_number) = LOWER($1)
     LIMIT 1`,
    [clean]
  );
  return res.rows[0] || null;
}

export async function reverseSerializedAndWarrantiesOnTx(tx, oldEntry, HttpErrorCtor) {
  if (!oldEntry) return;
  if (oldEntry.type === 'Purchase') {
    const soldRes = await tx.query(
      `SELECT imei1, serial_number FROM serialized_units
       WHERE purchase_entry_id = $1 AND status = 'Sold' LIMIT 1`,
      [oldEntry.id]
    );
    if (soldRes.rows.length > 0) {
      const code = soldRes.rows[0].imei1 || soldRes.rows[0].serial_number;
      throw new HttpErrorCtor(
        409,
        `Cannot edit or delete this purchase because serialized unit (${code}) is already sold.`
      );
    }
    await tx.query('DELETE FROM serialized_units WHERE purchase_entry_id = $1', [oldEntry.id]);
  }

  if (oldEntry.type === 'Sale') {
    await tx.query(
      `UPDATE serialized_units
       SET status = 'Available', sale_entry_id = NULL, sale_date = '',
           customer_id = NULL, customer_name = '', invoice_no = '', updated_at = NOW()
       WHERE sale_entry_id = $1`,
      [oldEntry.id]
    );

    const wRes = await tx.query('SELECT id FROM warranties WHERE entry_id = $1', [oldEntry.id]);
    for (const w of wRes.rows) {
      const claimRes = await tx.query(
        'SELECT id FROM warranty_claims WHERE warranty_id = $1 LIMIT 1',
        [w.id]
      );
      if (claimRes.rows.length > 0) {
        await tx.query(
          `UPDATE warranties SET status = 'Voided', updated_at = NOW() WHERE id = $1`,
          [w.id]
        );
      } else {
        await tx.query('DELETE FROM warranties WHERE id = $1', [w.id]);
      }
    }
  }
}

export async function applySerializedAndWarrantiesOnTx(
  tx,
  {
    type,
    entryRow,
    enrichedItems,
    productMap,
    partyRow,
    customerPhone,
    date,
    invoiceNo,
    HttpErrorCtor,
  }
) {
  const seenInBill = new Set();

  if (type === 'Purchase') {
    for (const it of enrichedItems) {
      const prod = it.productId ? productMap.get(it.productId) : null;
      const units = extractNormalizedItemUnits(it);
      for (const u of units) {
        for (const c of [u.imei1, u.imei2, u.serialNumber].filter(Boolean)) {
          const low = c.toLowerCase();
          if (seenInBill.has(low)) {
            throw new HttpErrorCtor(400, `Duplicate IMEI / Serial number in bill: ${c}`);
          }
          seenInBill.add(low);
          const existing = await findSerializedUnitByCode(tx, c);
          if (existing) {
            throw new HttpErrorCtor(
              409,
              `IMEI / Serial number (${c}) already exists (${existing.status}).`
            );
          }
        }
        await tx.query(
          `INSERT INTO serialized_units
           (id, product_id, product_name, brand, model, variant, imei1, imei2, serial_number, status,
            purchase_entry_id, purchase_date, supplier_id, supplier_name, unit_cost, notes)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'Available',$10,$11,$12,$13,$14,$15)`,
          [
            crypto.randomUUID(),
            it.productId || null,
            it.name || prod?.name || 'Item',
            u.brand || prod?.brand || '',
            u.model || prod?.model || '',
            u.variant || prod?.variant || '',
            u.imei1,
            u.imei2,
            u.serialNumber,
            entryRow.id,
            date,
            partyRow?.id || null,
            partyRow?.name || '',
            Number(it.rate || prod?.cost || 0),
            it.description || '',
          ]
        );
      }
    }
    return;
  }

  if (type === 'Sale') {
    for (const it of enrichedItems) {
      const prod = it.productId ? productMap.get(it.productId) : null;
      const units = extractNormalizedItemUnits(it);
      const linkedUnits = [];

      for (const u of units) {
        const primaryCode = u.imei1 || u.serialNumber || u.imei2;
        for (const c of [u.imei1, u.imei2, u.serialNumber].filter(Boolean)) {
          const low = c.toLowerCase();
          if (seenInBill.has(low)) {
            throw new HttpErrorCtor(400, `Duplicate IMEI / Serial number in sale: ${c}`);
          }
          seenInBill.add(low);
        }

        const existing = await findSerializedUnitByCode(tx, primaryCode);
        if (existing) {
          if (existing.status !== 'Available') {
            throw new HttpErrorCtor(
              409,
              `IMEI / Serial (${primaryCode}) is already ${existing.status} and cannot be sold twice unless returned.`
            );
          }
          if (it.productId && existing.product_id && existing.product_id !== it.productId) {
            throw new HttpErrorCtor(
              400,
              `IMEI / Serial (${primaryCode}) belongs to ${existing.product_name}, not ${it.name}.`
            );
          }
          const upd = await tx.query(
            `UPDATE serialized_units
             SET status = 'Sold', sale_entry_id = $2, sale_date = $3,
                 customer_id = $4, customer_name = $5, invoice_no = $6,
                 imei2 = COALESCE(NULLIF($7, ''), imei2), updated_at = NOW()
             WHERE id = $1
             RETURNING *`,
            [
              existing.id,
              entryRow.id,
              date,
              partyRow?.id || null,
              partyRow?.name || 'Walk-in Customer',
              invoiceNo,
              u.imei2 || '',
            ]
          );
          linkedUnits.push(upd.rows[0]);
        } else {
          // Ensure secondary imei2/serial also don't belong to an already-sold unit
          for (const extraC of [u.imei2, u.serialNumber].filter((x) => x && x !== primaryCode)) {
            const clash = await findSerializedUnitByCode(tx, extraC);
            if (clash && clash.status !== 'Available') {
              throw new HttpErrorCtor(
                409,
                `IMEI / Serial (${extraC}) is already ${clash.status} and cannot be sold twice.`
              );
            }
          }
          const newId = crypto.randomUUID();
          const ins = await tx.query(
            `INSERT INTO serialized_units
             (id, product_id, product_name, brand, model, variant, imei1, imei2, serial_number, status,
              sale_entry_id, sale_date, customer_id, customer_name, invoice_no, unit_cost)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'Sold',$10,$11,$12,$13,$14,$15)
             RETURNING *`,
            [
              newId,
              it.productId || null,
              it.name || prod?.name || 'Item',
              u.brand || prod?.brand || '',
              u.model || prod?.model || '',
              u.variant || prod?.variant || '',
              u.imei1,
              u.imei2,
              u.serialNumber,
              entryRow.id,
              date,
              partyRow?.id || null,
              partyRow?.name || 'Walk-in Customer',
              invoiceNo,
              prod?.cost ? Number(prod.cost) : null,
            ]
          );
          linkedUnits.push(ins.rows[0]);
        }
      }

      // Automatic Warranty Registration if product has warranty configured
      const warApplicable = Boolean(prod?.warranty_applicable);
      const warDuration = Math.max(0, Number(prod?.warranty_duration || 0));
      if (warApplicable && warDuration > 0) {
        const warUnit = prod.warranty_unit || 'Months';
        const expiryDate = calculateWarrantyExpiry(date, warDuration, warUnit);
        const targets = linkedUnits.length
          ? linkedUnits
          : [
              {
                id: null,
                imei1: '',
                imei2: '',
                serial_number: '',
              },
            ];

        for (const u of targets) {
          const certNo = await nextSeqCode(tx, 'next_warranty_seq', 'WRN');
          await tx.query(
            `INSERT INTO warranties
             (id, certificate_no, entry_id, invoice_no, product_id, product_name,
              serialized_unit_id, imei1, imei2, serial_number,
              party_id, customer_name, customer_phone,
              warranty_type, warranty_duration, warranty_unit, warranty_provider,
              warranty_terms, warranty_exclusions, start_date, expiry_date, status)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,'Active')`,
            [
              crypto.randomUUID(),
              certNo,
              entryRow.id,
              invoiceNo,
              it.productId || null,
              it.name || prod?.name || 'Item',
              u.id || null,
              u.imei1 || '',
              u.imei2 || '',
              u.serial_number || '',
              partyRow?.id || null,
              partyRow?.name || 'Walk-in Customer',
              customerPhone || '',
              prod.warranty_type || 'Manufacturer',
              warDuration,
              warUnit,
              prod.warranty_provider || '',
              prod.warranty_terms || '',
              prod.warranty_exclusions || '',
              date,
              expiryDate,
            ]
          );
        }
      }
    }
    return;
  }

  if (type === 'Credit Note') {
    for (const it of enrichedItems) {
      const units = extractNormalizedItemUnits(it);
      for (const u of units) {
        const codes = [u.imei1, u.imei2, u.serialNumber].filter(Boolean);
        for (const code of codes) {
          const found = await findSerializedUnitByCode(tx, code);
          if (found && found.status === 'Sold') {
            await tx.query(
              `UPDATE serialized_units
               SET status = 'Available', sale_entry_id = NULL, sale_date = '',
                   customer_id = NULL, customer_name = '', invoice_no = '',
                   notes = TRIM(BOTH ' · ' FROM CONCAT(notes, 'Returned ', $2::text)),
                   updated_at = NOW()
               WHERE id = $1`,
              [found.id, invoiceNo || date]
            );
            await tx.query(
              `UPDATE warranties
               SET status = 'Voided', notes = CONCAT(notes, ' Voided on return ', $2::text), updated_at = NOW()
               WHERE serialized_unit_id = $1 AND status = 'Active'`,
              [found.id, invoiceNo || date]
            );
          }
        }
      }
    }
  }
}

export async function listSerializedUnits(db, { productId = '', status = '', search = '' } = {}) {
  const res = await db.query('SELECT * FROM serialized_units ORDER BY created_at DESC');
  let list = res.rows.map(mapSerializedUnit);
  if (productId) list = list.filter((u) => u.productId === productId);
  if (status) list = list.filter((u) => u.status === status);
  const q = String(search || '').trim().toLowerCase();
  if (q) {
    list = list.filter((u) =>
      [
        u.imei1,
        u.imei2,
        u.serialNumber,
        u.productName,
        u.brand,
        u.model,
        u.customerName,
        u.supplierName,
        u.invoiceNo,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }
  return list;
}

export async function createOrUpdateSerializedUnit(db, input, existingId = null, HttpErrorCtor) {
  const imei1 = String(input.imei1 || '').trim();
  const imei2 = String(input.imei2 || '').trim();
  const serialNumber = String(input.serialNumber || input.serial || '').trim();
  if (!imei1 && !serialNumber) {
    throw new HttpErrorCtor(400, 'Enter IMEI 1 or Serial number.');
  }

  return db.withTransaction(async (tx) => {
    for (const c of [imei1, imei2, serialNumber].filter(Boolean)) {
      const clash = await findSerializedUnitByCode(tx, c);
      if (clash && clash.id !== existingId) {
        throw new HttpErrorCtor(409, `IMEI / Serial (${c}) is already registered.`);
      }
    }

    const productId = String(input.productId || '').trim() || null;
    let productName = String(input.productName || '').trim();
    let brand = String(input.brand || '').trim();
    let model = String(input.model || '').trim();
    let variant = String(input.variant || '').trim();
    if (productId) {
      const pr = await tx.query('SELECT name, brand, model, variant FROM products WHERE id = $1', [
        productId,
      ]);
      if (pr.rows.length) {
        productName = productName || pr.rows[0].name;
        brand = brand || pr.rows[0].brand || '';
        model = model || pr.rows[0].model || '';
        variant = variant || pr.rows[0].variant || '';
      }
    }

    if (existingId) {
      const cur = await tx.query('SELECT * FROM serialized_units WHERE id = $1 FOR UPDATE', [
        existingId,
      ]);
      if (!cur.rows.length) throw new HttpErrorCtor(404, 'Serialized unit not found.');
      const res = await tx.query(
        `UPDATE serialized_units
         SET product_id = $2, product_name = $3, brand = $4, model = $5, variant = $6,
             imei1 = $7, imei2 = $8, serial_number = $9, notes = $10, updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [
          existingId,
          productId,
          productName,
          brand,
          model,
          variant,
          imei1,
          imei2,
          serialNumber,
          String(input.notes || '').trim(),
        ]
      );
      await logAudit(tx, {
        entityType: 'serialized_unit',
        entityId: existingId,
        action: 'update',
        details: { imei1, imei2, serialNumber },
      });
      return mapSerializedUnit(res.rows[0]);
    }

    const id = crypto.randomUUID();
    const res = await tx.query(
      `INSERT INTO serialized_units
       (id, product_id, product_name, brand, model, variant, imei1, imei2, serial_number, status, purchase_date, supplier_name, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'Available',$10,$11,$12)
       RETURNING *`,
      [
        id,
        productId,
        productName,
        brand,
        model,
        variant,
        imei1,
        imei2,
        serialNumber,
        String(input.purchaseDate || todayIstIso()),
        String(input.supplierName || '').trim(),
        String(input.notes || '').trim(),
      ]
    );
    await logAudit(tx, {
      entityType: 'serialized_unit',
      entityId: id,
      action: 'create',
      details: { imei1, serialNumber, productId },
    });
    return mapSerializedUnit(res.rows[0]);
  });
}

export async function getWarrantyDashboardData(db, { search = '', status = 'all' } = {}) {
  const todayIso = todayIstIso();
  const [wRes, cRes] = await Promise.all([
    db.query('SELECT * FROM warranties ORDER BY created_at DESC'),
    db.query('SELECT * FROM warranty_claims ORDER BY created_at DESC'),
  ]);

  const claims = cRes.rows.map(mapWarrantyClaim);
  const claimsByWarranty = new Map();
  for (const c of claims) {
    const arr = claimsByWarranty.get(c.warrantyId) || [];
    arr.push(c);
    claimsByWarranty.set(c.warrantyId, arr);
  }

  const allWarranties = wRes.rows.map((r) => {
    const w = mapWarranty(r, todayIso);
    const wClaims = claimsByWarranty.get(w.id) || [];
    w.claims = wClaims;
    w.claimCount = wClaims.length;
    w.hasOpenClaim = wClaims.some((c) => !['Completed', 'Rejected'].includes(c.status));
    return w;
  });

  const summary = {
    total: allWarranties.length,
    active: allWarranties.filter((w) => w.computedStatus === 'Active').length,
    expiringSoon: allWarranties.filter((w) => w.computedStatus === 'Expiring Soon').length,
    expired: allWarranties.filter((w) => w.computedStatus === 'Expired').length,
    voided: allWarranties.filter((w) => w.computedStatus === 'Voided').length,
    openClaims: claims.filter((c) => !['Completed', 'Rejected'].includes(c.status)).length,
  };

  let filtered = allWarranties;
  if (status === 'active') filtered = filtered.filter((w) => w.computedStatus === 'Active');
  else if (status === 'expiring_soon')
    filtered = filtered.filter((w) => w.computedStatus === 'Expiring Soon');
  else if (status === 'expired') filtered = filtered.filter((w) => w.computedStatus === 'Expired');
  else if (status === 'claimed') filtered = filtered.filter((w) => w.claimCount > 0);
  else if (status === 'voided') filtered = filtered.filter((w) => w.computedStatus === 'Voided');

  const q = String(search || '').trim().toLowerCase();
  if (q) {
    filtered = filtered.filter((w) =>
      [
        w.certificateNo,
        w.customerName,
        w.customerPhone,
        w.imei1,
        w.imei2,
        w.serialNumber,
        w.invoiceNo,
        w.productName,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }

  return { summary, warranties: filtered, claims };
}

export async function updateWarrantyRecord(db, warrantyId, input, HttpErrorCtor) {
  return db.withTransaction(async (tx) => {
    const curRes = await tx.query('SELECT * FROM warranties WHERE id = $1 FOR UPDATE', [warrantyId]);
    if (!curRes.rows.length) throw new HttpErrorCtor(404, 'Warranty record not found.');
    const cur = curRes.rows[0];

    const startDate = String(input.startDate || cur.start_date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
      throw new HttpErrorCtor(400, 'Start date must be in YYYY-MM-DD format.');
    }
    const duration =
      input.warrantyDuration !== undefined
        ? Math.max(0, Math.trunc(Number(input.warrantyDuration)))
        : Number(cur.warranty_duration || 0);
    const unit = WARRANTY_UNITS.includes(input.warrantyUnit)
      ? input.warrantyUnit
      : cur.warranty_unit || 'Months';
    const expiryDate =
      input.expiryDate && /^\d{4}-\d{2}-\d{2}$/.test(String(input.expiryDate))
        ? String(input.expiryDate)
        : calculateWarrantyExpiry(startDate, duration, unit);
    const status = input.status === 'Voided' ? 'Voided' : 'Active';

    const res = await tx.query(
      `UPDATE warranties
       SET start_date = $2, expiry_date = $3, warranty_duration = $4, warranty_unit = $5,
           warranty_type = $6, warranty_provider = $7, warranty_terms = $8, warranty_exclusions = $9,
           status = $10, notes = $11, manual_override = TRUE, updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [
        warrantyId,
        startDate,
        expiryDate,
        duration,
        unit,
        WARRANTY_TYPES.includes(input.warrantyType) ? input.warrantyType : cur.warranty_type,
        input.warrantyProvider !== undefined
          ? String(input.warrantyProvider || '').trim()
          : cur.warranty_provider,
        input.warrantyTerms !== undefined
          ? String(input.warrantyTerms || '').trim()
          : cur.warranty_terms,
        input.warrantyExclusions !== undefined
          ? String(input.warrantyExclusions || '').trim()
          : cur.warranty_exclusions,
        status,
        input.notes !== undefined ? String(input.notes || '').trim() : cur.notes,
      ]
    );
    await logAudit(tx, {
      entityType: 'warranty',
      entityId: warrantyId,
      action: 'manual_update',
      details: {
        oldStart: cur.start_date,
        oldExpiry: cur.expiry_date,
        newStart: startDate,
        newExpiry: expiryDate,
        reason: String(input.reason || '').trim(),
      },
    });
    return mapWarranty(res.rows[0]);
  });
}

export async function createWarrantyClaim(db, input, HttpErrorCtor) {
  const warrantyId = String(input.warrantyId || '').trim();
  const reportedIssue = String(input.reportedIssue || '').trim();
  if (!warrantyId) throw new HttpErrorCtor(400, 'Select a registered warranty.');
  if (!reportedIssue) throw new HttpErrorCtor(400, 'Describe the reported issue.');
  const claimDate = String(input.claimDate || todayIstIso());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(claimDate)) {
    throw new HttpErrorCtor(400, 'Claim date must be YYYY-MM-DD.');
  }
  const status = CLAIM_STATUSES.includes(input.status) ? input.status : 'Pending';
  const serviceCost = Math.max(0, Number(input.serviceCost || 0));
  if (!Number.isFinite(serviceCost)) throw new HttpErrorCtor(400, 'Invalid service cost.');

  return db.withTransaction(async (tx) => {
    const wRes = await tx.query('SELECT * FROM warranties WHERE id = $1 FOR UPDATE', [warrantyId]);
    if (!wRes.rows.length) throw new HttpErrorCtor(404, 'Warranty record not found.');
    const w = wRes.rows[0];
    if (w.status === 'Voided') {
      throw new HttpErrorCtor(400, 'Cannot open a claim on a voided warranty.');
    }

    const claimNo = await nextSeqCode(tx, 'next_claim_seq', 'CLM');
    const id = crypto.randomUUID();
    const initialHistory = [
      {
        at: new Date().toISOString(),
        status,
        note: `Claim registered: ${reportedIssue}`,
      },
    ];

    const res = await tx.query(
      `INSERT INTO warranty_claims
       (id, claim_no, warranty_id, entry_id, invoice_no, party_id, customer_name, customer_phone,
        product_id, product_name, imei1, serial_number, claim_date, reported_issue, service_centre,
        expected_completion_date, repair_notes, replacement_details, service_cost, status, history_json)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21::jsonb)
       RETURNING *`,
      [
        id,
        claimNo,
        w.id,
        w.entry_id || null,
        w.invoice_no || '',
        w.party_id || null,
        String(input.customerName || w.customer_name || '').trim(),
        String(input.customerPhone || w.customer_phone || '').trim(),
        w.product_id || null,
        w.product_name || '',
        w.imei1 || '',
        w.serial_number || '',
        claimDate,
        reportedIssue,
        String(input.serviceCentre || w.warranty_provider || '').trim(),
        String(input.expectedCompletionDate || '').trim(),
        String(input.repairNotes || '').trim(),
        String(input.replacementDetails || '').trim(),
        Math.round(serviceCost * 100) / 100,
        status,
        JSON.stringify(initialHistory),
      ]
    );

    await logAudit(tx, {
      entityType: 'warranty_claim',
      entityId: id,
      action: 'create',
      details: { claimNo, warrantyId: w.id, status },
    });
    return mapWarrantyClaim(res.rows[0]);
  });
}

export async function updateWarrantyClaim(db, claimId, input, HttpErrorCtor) {
  return db.withTransaction(async (tx) => {
    const curRes = await tx.query('SELECT * FROM warranty_claims WHERE id = $1 FOR UPDATE', [claimId]);
    if (!curRes.rows.length) throw new HttpErrorCtor(404, 'Warranty claim not found.');
    const cur = curRes.rows[0];

    const status = CLAIM_STATUSES.includes(input.status) ? input.status : cur.status;
    const serviceCost =
      input.serviceCost !== undefined ? Math.max(0, Number(input.serviceCost)) : Number(cur.service_cost || 0);
    if (!Number.isFinite(serviceCost)) throw new HttpErrorCtor(400, 'Invalid service cost.');

    const history = parseJsonSafe(cur.history_json, []);
    const noteParts = [];
    if (status !== cur.status) noteParts.push(`Status changed to ${status}`);
    if (input.statusNote) noteParts.push(String(input.statusNote).trim());
    else if (input.repairNotes && input.repairNotes !== cur.repair_notes) {
      noteParts.push(String(input.repairNotes).trim());
    }
    if (noteParts.length) {
      history.push({
        at: new Date().toISOString(),
        status,
        note: noteParts.join(' — '),
      });
    }

    const res = await tx.query(
      `UPDATE warranty_claims
       SET reported_issue = $2, service_centre = $3, expected_completion_date = $4,
           repair_notes = $5, replacement_details = $6, service_cost = $7,
           status = $8, history_json = $9::jsonb, updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [
        claimId,
        input.reportedIssue !== undefined ? String(input.reportedIssue).trim() : cur.reported_issue,
        input.serviceCentre !== undefined ? String(input.serviceCentre).trim() : cur.service_centre,
        input.expectedCompletionDate !== undefined
          ? String(input.expectedCompletionDate).trim()
          : cur.expected_completion_date,
        input.repairNotes !== undefined ? String(input.repairNotes).trim() : cur.repair_notes,
        input.replacementDetails !== undefined
          ? String(input.replacementDetails).trim()
          : cur.replacement_details,
        Math.round(serviceCost * 100) / 100,
        status,
        JSON.stringify(history),
      ]
    );
    await logAudit(tx, {
      entityType: 'warranty_claim',
      entityId: claimId,
      action: 'update',
      details: { oldStatus: cur.status, newStatus: status },
    });
    return mapWarrantyClaim(res.rows[0]);
  });
}

export async function getWarrantyCertificateData(db, warrantyId, shopSettings, HttpErrorCtor) {
  const res = await db.query('SELECT * FROM warranties WHERE id = $1', [warrantyId]);
  if (!res.rows.length) throw new HttpErrorCtor(404, 'Warranty not found.');
  const claimsRes = await db.query(
    'SELECT * FROM warranty_claims WHERE warranty_id = $1 ORDER BY created_at DESC',
    [warrantyId]
  );
  return {
    warranty: mapWarranty(res.rows[0]),
    claims: claimsRes.rows.map(mapWarrantyClaim),
    shopSettings,
  };
}

export async function getClaimReceiptData(db, claimId, shopSettings, HttpErrorCtor) {
  const res = await db.query('SELECT * FROM warranty_claims WHERE id = $1', [claimId]);
  if (!res.rows.length) throw new HttpErrorCtor(404, 'Warranty claim not found.');
  const claim = mapWarrantyClaim(res.rows[0]);
  const wRes = claim.warrantyId
    ? await db.query('SELECT * FROM warranties WHERE id = $1', [claim.warrantyId])
    : { rows: [] };
  return {
    claim,
    warranty: wRes.rows[0] ? mapWarranty(wRes.rows[0]) : null,
    shopSettings,
  };
}
