CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL,
  email TEXT UNIQUE, phone TEXT UNIQUE, password_hash TEXT,
  role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','seller','rider','admin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','blocked')),
  provider TEXT, provider_id TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS moderators (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  assigned_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS store_owner (
  singleton INTEGER PRIMARY KEY CHECK (singleton=1),
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id),
  previous_role TEXT NOT NULL CHECK (previous_role IN ('customer','seller','rider')),
  previous_is_moderator INTEGER NOT NULL DEFAULT 0 CHECK (previous_is_moderator IN (0,1))
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS otps (phone TEXT PRIMARY KEY, code_hash TEXT, expires_at TEXT, attempts INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS addresses (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT, name TEXT NOT NULL, phone TEXT NOT NULL, line1 TEXT NOT NULL, area TEXT, district TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS shops (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL UNIQUE REFERENCES users(id),
  name TEXT NOT NULL, description TEXT DEFAULT '', logo TEXT, address TEXT, phone TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','suspended')),
  payout_method TEXT, payout_account TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, icon TEXT DEFAULT '🛍️',
  commission_rate REAL, sort INTEGER DEFAULT 0, active INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id),
  category_id INTEGER NOT NULL REFERENCES categories(id),
  title TEXT NOT NULL, brand TEXT DEFAULT '', description TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  active INTEGER NOT NULL DEFAULT 1, views INTEGER DEFAULT 0, sold INTEGER DEFAULT 0,
  rating_avg REAL DEFAULT 0, rating_count INTEGER DEFAULT 0, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS product_images (
  id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  url TEXT NOT NULL, sort INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS variants (
  id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  size TEXT DEFAULT '', color TEXT DEFAULT '', pack TEXT DEFAULT '',
  price INTEGER NOT NULL CHECK (price > 0), compare_price INTEGER,
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0), active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS cart_items (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  variant_id INTEGER NOT NULL REFERENCES variants(id) ON DELETE CASCADE,
  qty INTEGER NOT NULL CHECK (qty > 0), PRIMARY KEY (user_id, variant_id)
);
CREATE TABLE IF NOT EXISTS wishlist (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE, PRIMARY KEY (user_id, product_id)
);
CREATE TABLE IF NOT EXISTS banners (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, subtitle TEXT, image TEXT, link TEXT, sort INTEGER DEFAULT 0, active INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS flash_sales (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, active INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS flash_items (
  flash_id INTEGER NOT NULL REFERENCES flash_sales(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  discount_pct INTEGER NOT NULL CHECK (discount_pct BETWEEN 1 AND 90), PRIMARY KEY (flash_id, product_id)
);
CREATE TABLE IF NOT EXISTS vouchers (
  id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, type TEXT NOT NULL CHECK (type IN ('percent','fixed','shipping')),
  value INTEGER NOT NULL DEFAULT 0, min_spend INTEGER DEFAULT 0, max_discount INTEGER,
  usage_limit INTEGER, per_user INTEGER DEFAULT 1, used INTEGER DEFAULT 0, expires_at TEXT, active INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
  address TEXT NOT NULL, shipping_method TEXT NOT NULL, shipping_fee INTEGER NOT NULL,
  subtotal INTEGER NOT NULL, discount INTEGER NOT NULL, total INTEGER NOT NULL,
  voucher_id INTEGER REFERENCES vouchers(id), payment_method TEXT NOT NULL,
  payment_status TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS shipments (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id),
  shop_id INTEGER NOT NULL REFERENCES shops(id), rider_id INTEGER REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'pending', shipping_fee INTEGER NOT NULL, amount INTEGER NOT NULL,
  cod_collected INTEGER, cod_remitted INTEGER DEFAULT 0, delivered_at TEXT, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS shipment_events (
  id INTEGER PRIMARY KEY, shipment_id INTEGER NOT NULL REFERENCES shipments(id),
  status TEXT NOT NULL, note TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id),
  shipment_id INTEGER NOT NULL REFERENCES shipments(id), product_id INTEGER NOT NULL,
  variant_id INTEGER NOT NULL, title TEXT NOT NULL, variant_label TEXT, image TEXT,
  price INTEGER NOT NULL, qty INTEGER NOT NULL, commission INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id),
  method TEXT NOT NULL, amount INTEGER NOT NULL, status TEXT NOT NULL,
  sender TEXT, trx_id TEXT, gateway_ref TEXT UNIQUE, note TEXT, created_at TEXT NOT NULL
);
-- One wallet/bank transaction ID can only be claimed once.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_trx ON payments(method, trx_id) WHERE trx_id IS NOT NULL AND status != 'rejected';
CREATE TABLE IF NOT EXISTS returns (
  id INTEGER PRIMARY KEY, order_item_id INTEGER NOT NULL UNIQUE REFERENCES order_items(id),
  user_id INTEGER NOT NULL, reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','approved','rejected','refunded')),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id), order_item_id INTEGER UNIQUE,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5), comment TEXT, photos TEXT DEFAULT '[]', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id), question TEXT NOT NULL, answer TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS payouts (
  id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id), amount INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','paid','rejected')),
  reference TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_products_list ON products(status, active, category_id);
CREATE INDEX IF NOT EXISTS idx_variants_product ON variants(product_id);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_shipments_shop ON shipments(shop_id, status);
CREATE INDEX IF NOT EXISTS idx_shipments_rider ON shipments(rider_id, status);
