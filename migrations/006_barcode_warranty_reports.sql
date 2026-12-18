-- Safe, non-destructive migration for Barcode Scanning, Warranty Management & Business Reports

ALTER TABLE store_settings
  ADD COLUMN IF NOT EXISTS expense_categories JSONB NOT NULL DEFAULT '["Rent","Electricity","Salary","Transport","Internet","Maintenance","Miscellaneous"]'::jsonb,
  ADD COLUMN IF NOT EXISTS next_warranty_seq INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS next_claim_seq INTEGER NOT NULL DEFAULT 1;

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS extra_barcodes JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS brand TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS model TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS variant TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS low_stock_threshold INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS warranty_applicable BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS warranty_type TEXT NOT NULL DEFAULT 'Manufacturer',
  ADD COLUMN IF NOT EXISTS warranty_duration INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS warranty_unit TEXT NOT NULL DEFAULT 'Months',
  ADD COLUMN IF NOT EXISTS warranty_provider TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS warranty_terms TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS warranty_exclusions TEXT NOT NULL DEFAULT '';

ALTER TABLE entries
  ADD COLUMN IF NOT EXISTS expense_category TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS serialized_units (
  id TEXT PRIMARY KEY,
  product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL DEFAULT '',
  brand TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  variant TEXT NOT NULL DEFAULT '',
  imei1 TEXT NOT NULL DEFAULT '',
  imei2 TEXT NOT NULL DEFAULT '',
  serial_number TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Available',
  purchase_entry_id TEXT REFERENCES entries(id) ON DELETE SET NULL,
  purchase_date TEXT NOT NULL DEFAULT '',
  supplier_id TEXT REFERENCES parties(id) ON DELETE SET NULL,
  supplier_name TEXT NOT NULL DEFAULT '',
  unit_cost NUMERIC(14, 2),
  sale_entry_id TEXT REFERENCES entries(id) ON DELETE SET NULL,
  sale_date TEXT NOT NULL DEFAULT '',
  customer_id TEXT REFERENCES parties(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL DEFAULT '',
  invoice_no TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_serialized_units_product ON serialized_units (product_id, status);
CREATE INDEX IF NOT EXISTS idx_serialized_units_sale ON serialized_units (sale_entry_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_serialized_imei1 ON serialized_units (LOWER(imei1)) WHERE imei1 <> '';
CREATE UNIQUE INDEX IF NOT EXISTS uq_serialized_serial ON serialized_units (LOWER(serial_number)) WHERE serial_number <> '';

CREATE TABLE IF NOT EXISTS warranties (
  id TEXT PRIMARY KEY,
  certificate_no TEXT NOT NULL DEFAULT '',
  entry_id TEXT REFERENCES entries(id) ON DELETE SET NULL,
  invoice_no TEXT NOT NULL DEFAULT '',
  product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL DEFAULT '',
  serialized_unit_id TEXT REFERENCES serialized_units(id) ON DELETE SET NULL,
  imei1 TEXT NOT NULL DEFAULT '',
  imei2 TEXT NOT NULL DEFAULT '',
  serial_number TEXT NOT NULL DEFAULT '',
  party_id TEXT REFERENCES parties(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL DEFAULT '',
  customer_phone TEXT NOT NULL DEFAULT '',
  warranty_type TEXT NOT NULL DEFAULT 'Manufacturer',
  warranty_duration INTEGER NOT NULL DEFAULT 0,
  warranty_unit TEXT NOT NULL DEFAULT 'Months',
  warranty_provider TEXT NOT NULL DEFAULT '',
  warranty_terms TEXT NOT NULL DEFAULT '',
  warranty_exclusions TEXT NOT NULL DEFAULT '',
  start_date TEXT NOT NULL DEFAULT '',
  expiry_date TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Active',
  manual_override BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_warranties_entry ON warranties (entry_id);
CREATE INDEX IF NOT EXISTS idx_warranties_status ON warranties (status, expiry_date);
CREATE INDEX IF NOT EXISTS idx_warranties_imei ON warranties (LOWER(imei1));
CREATE INDEX IF NOT EXISTS idx_warranties_serial ON warranties (LOWER(serial_number));

CREATE TABLE IF NOT EXISTS warranty_claims (
  id TEXT PRIMARY KEY,
  claim_no TEXT NOT NULL DEFAULT '',
  warranty_id TEXT REFERENCES warranties(id) ON DELETE CASCADE,
  entry_id TEXT REFERENCES entries(id) ON DELETE SET NULL,
  invoice_no TEXT NOT NULL DEFAULT '',
  party_id TEXT REFERENCES parties(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL DEFAULT '',
  customer_phone TEXT NOT NULL DEFAULT '',
  product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL DEFAULT '',
  imei1 TEXT NOT NULL DEFAULT '',
  serial_number TEXT NOT NULL DEFAULT '',
  claim_date TEXT NOT NULL DEFAULT '',
  reported_issue TEXT NOT NULL DEFAULT '',
  service_centre TEXT NOT NULL DEFAULT '',
  expected_completion_date TEXT NOT NULL DEFAULT '',
  repair_notes TEXT NOT NULL DEFAULT '',
  replacement_details TEXT NOT NULL DEFAULT '',
  service_cost NUMERIC(14, 2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Pending',
  history_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_warranty_claims_warranty ON warranty_claims (warranty_id);
CREATE INDEX IF NOT EXISTS idx_warranty_claims_status ON warranty_claims (status, claim_date);

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  actor TEXT NOT NULL DEFAULT 'owner',
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs (entity_type, entity_id, created_at DESC);
