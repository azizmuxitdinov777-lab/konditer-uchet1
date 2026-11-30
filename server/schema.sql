-- Схема создаётся автоматически при запуске (идемпотентно).

CREATE TABLE IF NOT EXISTS users (
  id          SERIAL PRIMARY KEY,
  login       TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL DEFAULT '',
  role        TEXT NOT NULL DEFAULT 'seller' CHECK (role IN ('admin','seller')),
  pass_hash   TEXT NOT NULL,
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS products (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  price       NUMERIC(14,2) NOT NULL CHECK (price >= 0),
  unit        TEXT NOT NULL DEFAULT 'шт',
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS price_history (
  id          SERIAL PRIMARY KEY,
  product_id  INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  old_price   NUMERIC(14,2),
  new_price   NUMERIC(14,2) NOT NULL,
  changed_by  INT,
  changed_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS stores (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  contact     TEXT NOT NULL DEFAULT '',
  phone       TEXT NOT NULL DEFAULT '',
  address     TEXT NOT NULL DEFAULT '',
  notes       TEXT NOT NULL DEFAULT '',
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sales (
  id          SERIAL PRIMARY KEY,
  store_id    INT NOT NULL REFERENCES stores(id),
  sale_date   DATE NOT NULL,
  total       NUMERIC(14,2) NOT NULL DEFAULT 0,
  note        TEXT NOT NULL DEFAULT '',
  created_by  INT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Цена фиксируется в позиции продажи: изменение цены товара не меняет прошлые продажи.
CREATE TABLE IF NOT EXISTS sale_items (
  id            SERIAL PRIMARY KEY,
  sale_id       INT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id    INT REFERENCES products(id),
  product_name  TEXT NOT NULL,
  unit          TEXT NOT NULL DEFAULT 'шт',
  price         NUMERIC(14,2) NOT NULL,
  qty           INT NOT NULL CHECK (qty > 0),
  amount        NUMERIC(14,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id          SERIAL PRIMARY KEY,
  sale_id     INT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  store_id    INT NOT NULL REFERENCES stores(id),
  amount      NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  pay_date    DATE NOT NULL,
  method      TEXT NOT NULL DEFAULT 'cash',
  note        TEXT NOT NULL DEFAULT '',
  created_by  INT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_log (
  id          SERIAL PRIMARY KEY,
  user_id     INT,
  user_name   TEXT NOT NULL DEFAULT '',
  action      TEXT NOT NULL,
  entity      TEXT NOT NULL,
  entity_id   INT,
  details     TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sales_store   ON sales(store_id);
CREATE INDEX IF NOT EXISTS idx_sales_date    ON sales(sale_date);
CREATE INDEX IF NOT EXISTS idx_items_sale    ON sale_items(sale_id);
CREATE INDEX IF NOT EXISTS idx_items_product ON sale_items(product_id);
CREATE INDEX IF NOT EXISTS idx_pay_sale      ON payments(sale_id);
CREATE INDEX IF NOT EXISTS idx_pay_store     ON payments(store_id);
CREATE INDEX IF NOT EXISTS idx_pay_date      ON payments(pay_date);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);

DROP VIEW IF EXISTS sale_balances;
CREATE VIEW sale_balances AS
SELECT s.id, s.store_id, s.sale_date, s.total, s.note, s.created_by, s.created_at,
       COALESCE(p.paid, 0)::NUMERIC(14,2)            AS paid,
       (s.total - COALESCE(p.paid, 0))::NUMERIC(14,2) AS debt
FROM sales s
LEFT JOIN (SELECT sale_id, SUM(amount) AS paid FROM payments GROUP BY sale_id) p ON p.sale_id = s.id;

INSERT INTO settings(key, value) VALUES
  ('company_name', 'Кондитерский цех'),
  ('currency', 'сум'),
  ('company_phone', ''),
  ('company_address', '')
ON CONFLICT (key) DO NOTHING;
