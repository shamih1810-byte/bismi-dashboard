ALTER TABLE store_settings
  ADD COLUMN IF NOT EXISTS next_invoice_seq INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS next_bill_seq INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS default_state TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS item_field_config JSONB NOT NULL DEFAULT '{"batch":true,"serial":true,"mrp":true,"quality":true}'::jsonb;

ALTER TABLE parties
  ADD COLUMN IF NOT EXISTS party_group TEXT NOT NULL DEFAULT 'General',
  ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS address TEXT NOT NULL DEFAULT '';

ALTER TABLE products DROP CONSTRAINT IF EXISTS products_qty_check;

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS mrp NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS quality TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS custom_fields JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE entries DROP CONSTRAINT IF EXISTS entries_type_check;
ALTER TABLE entries
  ADD CONSTRAINT entries_type_check
  CHECK (type IN (
    'Sale', 'Sale Order', 'Credit Note',
    'Purchase', 'Purchase Order', 'Debit Note',
    'Expense', 'Take Payment', 'Pay Party'
  ));

ALTER TABLE entries DROP CONSTRAINT IF EXISTS entries_channel_check;
ALTER TABLE entries
  ADD CONSTRAINT entries_channel_check
  CHECK (channel IN ('Cash', 'Bank', 'Credit', 'UPI', 'Card', 'Cheque', 'Multiple', 'Partial'));

ALTER TABLE entries
  ADD COLUMN IF NOT EXISTS invoice_no TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS payment_type TEXT NOT NULL DEFAULT 'Cash',
  ADD COLUMN IF NOT EXISTS received_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS balance_due NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS discount_total NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_total NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_qty INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS state_of_supply TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS terms TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS payments_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS attachments_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS cash_delta NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS bank_delta NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_entries_idempotency
  ON entries (idempotency_key)
  WHERE idempotency_key IS NOT NULL AND idempotency_key <> '';

UPDATE entries
SET
  cash_delta = CASE WHEN channel = 'Cash' THEN cash ELSE 0 END,
  bank_delta = CASE WHEN channel = 'Bank' THEN cash ELSE 0 END,
  received_amount = CASE WHEN channel IN ('Cash', 'Bank') THEN amount ELSE 0 END,
  balance_due = CASE WHEN channel = 'Credit' THEN amount ELSE 0 END,
  subtotal = CASE WHEN subtotal = 0 THEN amount ELSE subtotal END,
  payment_type = CASE WHEN payment_type = 'Cash' AND channel <> 'Cash' THEN channel ELSE payment_type END
WHERE cash_delta = 0 AND bank_delta = 0 AND (cash <> 0 OR channel = 'Credit');

CREATE TABLE IF NOT EXISTS entry_items (
  seq BIGSERIAL PRIMARY KEY,
  entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  item_name TEXT NOT NULL,
  qty INTEGER NOT NULL,
  unit TEXT NOT NULL DEFAULT 'Piece',
  rate NUMERIC(12, 2) NOT NULL DEFAULT 0,
  unit_cost NUMERIC(12, 2),
  tax_mode TEXT NOT NULL DEFAULT 'Without Tax',
  tax_rate NUMERIC(6, 2) NOT NULL DEFAULT 0,
  tax_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  total NUMERIC(12, 2) NOT NULL DEFAULT 0,
  description TEXT NOT NULL DEFAULT '',
  serial_numbers JSONB NOT NULL DEFAULT '[]'::jsonb,
  batch TEXT NOT NULL DEFAULT '',
  mrp NUMERIC(12, 2) NOT NULL DEFAULT 0,
  quality TEXT NOT NULL DEFAULT '',
  barcode TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_entry_items_entry_id ON entry_items (entry_id);

ALTER TABLE stock_logs
  ADD COLUMN IF NOT EXISTS reason TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0;
