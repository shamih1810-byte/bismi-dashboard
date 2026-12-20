-- Non-destructive migration for safe product archiving and restoration

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS archived BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_products_archived ON products (archived, sort_order);
