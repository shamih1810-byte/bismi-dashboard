CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS store_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  shop_name TEXT NOT NULL DEFAULT 'Bismillah Mobiles',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO store_settings (id, shop_name)
VALUES (1, 'Bismillah Mobiles')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY CHECK (id IN ('Cash', 'Bank')),
  balance NUMERIC(12, 2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO accounts (id, balance)
VALUES ('Cash', 0), ('Bank', 0)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS products (
  sort_order BIGSERIAL,
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  sale NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (sale >= 0),
  cost NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (cost >= 0),
  qty INTEGER NOT NULL DEFAULT 0 CHECK (qty >= 0),
  kind TEXT NOT NULL DEFAULT 'Product',
  unit TEXT NOT NULL DEFAULT 'Piece',
  hsn TEXT NOT NULL DEFAULT '',
  batch TEXT NOT NULL DEFAULT '',
  serial TEXT NOT NULL DEFAULT '',
  basis TEXT NOT NULL DEFAULT 'Without tax',
  photo TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_products_code_unique
  ON products (code)
  WHERE code <> '';

CREATE TABLE IF NOT EXISTS parties (
  sort_order BIGSERIAL,
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  open_balance NUMERIC(12, 2) NOT NULL DEFAULT 0,
  balance NUMERIC(12, 2) NOT NULL DEFAULT 0,
  date TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS entries (
  seq BIGSERIAL PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('Sale', 'Purchase', 'Expense', 'Take Payment', 'Pay Party')),
  date TEXT NOT NULL,
  party_id TEXT REFERENCES parties(id) ON DELETE SET NULL,
  product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  qty INTEGER,
  unit_rate NUMERIC(12, 2),
  amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
  note TEXT NOT NULL DEFAULT '',
  channel TEXT NOT NULL CHECK (channel IN ('Cash', 'Bank', 'Credit')),
  due NUMERIC(12, 2) NOT NULL DEFAULT 0,
  cash NUMERIC(12, 2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_entries_party_id ON entries (party_id);
CREATE INDEX IF NOT EXISTS idx_entries_type ON entries (type);
CREATE INDEX IF NOT EXISTS idx_entries_date ON entries (date);

CREATE TABLE IF NOT EXISTS stock_logs (
  seq BIGSERIAL PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  product_name TEXT NOT NULL,
  type TEXT NOT NULL,
  change INTEGER NOT NULL,
  log_date BIGINT NOT NULL,
  entry_id TEXT REFERENCES entries(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stock_logs_product_id ON stock_logs (product_id);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions (expires_at);
