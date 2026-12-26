import { all, get, run, insert, tx, now } from '../db.js';
import { route, fail, str, int, oneOf, imageUrl } from '../http.js';
import { hashPassword, checkPassword, normalizePhone } from '../auth.js';
import { cancelOrder, orderStatus, restock } from '../services/orders.js';

const ADMIN = ['admin'];
const changed = (result) => { if (!result.changes) fail(404, 'Not found'); };

route('GET', '/api/admin/summary', ADMIN, () => {
  const live = "sh.status!='cancelled'";
  return {
    totals: get(
      `SELECT COALESCE(SUM(i.price*i.qty),0) sales, COALESCE(SUM(i.commission),0) commission, COUNT(DISTINCT i.order_id) orders
       FROM order_items i JOIN shipments sh ON sh.id=i.shipment_id
       LEFT JOIN returns r ON r.order_item_id=i.id
       WHERE sh.status='delivered' AND COALESCE(r.status,'') NOT IN ('approved','refunded')`),
    placed: get(`SELECT COUNT(DISTINCT order_id) orders, COALESCE(SUM(amount),0) value FROM shipments sh WHERE ${live}`),
    users: all('SELECT role, COUNT(*) n FROM users GROUP BY role'),
    daily: all(
      `SELECT substr(o.created_at,1,10) day, COUNT(DISTINCT o.id) orders, SUM(sh.amount) value
       FROM orders o JOIN shipments sh ON sh.order_id=o.id
       WHERE ${live} AND o.created_at>? GROUP BY day ORDER BY day`, new Date(Date.now() - 14 * 864e5).toISOString()),
    topProducts: all(
      `SELECT i.title, SUM(i.qty) qty, SUM(i.price*i.qty) value FROM order_items i JOIN shipments sh ON sh.id=i.shipment_id
       WHERE ${live} GROUP BY i.product_id ORDER BY value DESC LIMIT 5`),
    todo: {
      sellers: get("SELECT COUNT(*) n FROM shops WHERE status='pending'").n,
      products: get("SELECT COUNT(*) n FROM products WHERE status='pending'").n,
      payments: get("SELECT COUNT(*) n FROM payments WHERE status='submitted'").n,
      refunds: get("SELECT COUNT(*) n FROM orders WHERE payment_status='refund_due'").n,
      returns: get("SELECT COUNT(*) n FROM returns WHERE status IN ('requested','approved')").n,
      payouts: get("SELECT COUNT(*) n FROM payouts WHERE status='requested'").n,
    },
  };
});

// ---- Moderation
route('GET', '/api/admin/shops', ADMIN, () => all(
  `SELECT s.*, u.name owner, u.email, u.phone owner_phone FROM shops s JOIN users u ON u.id=s.user_id ORDER BY s.status!='pending', s.id DESC`));
route('POST', '/api/admin/shops/:id', ADMIN, ({ params, body }) => changed(run('UPDATE shops SET status=? WHERE id=?',
  oneOf(body.status, ['approved', 'rejected', 'suspended'], 'status'), Number(params.id))));

route('GET', '/api/admin/products', ADMIN, () => all(
  `SELECT p.id,p.title,p.brand,p.description,p.status,p.active,s.name shop_name,c.name category,
     (SELECT MIN(price) FROM variants WHERE product_id=p.id AND active=1) price,
     (SELECT url FROM product_images WHERE product_id=p.id ORDER BY sort,id LIMIT 1) image
   FROM products p JOIN shops s ON s.id=p.shop_id JOIN categories c ON c.id=p.category_id
   ORDER BY p.status!='pending', p.id DESC LIMIT 300`));
route('POST', '/api/admin/products/:id', ADMIN, ({ params, body }) => changed(run('UPDATE products SET status=? WHERE id=?',
  oneOf(body.status, ['approved', 'rejected'], 'status'), Number(params.id))));

route('GET', '/api/admin/users', ADMIN, () => all(
  `SELECT u.id,u.name,u.email,u.phone,
      CASE WHEN u.role='admin' THEN 'admin'
           WHEN EXISTS (SELECT 1 FROM moderators m WHERE m.user_id=u.id) THEN 'moderator'
           ELSE u.role END role,
      u.status,u.created_at
   FROM users u ORDER BY u.id DESC LIMIT 300`));
route('POST', '/api/admin/users/:id', ADMIN, ({ user, params, body }) => {
  const id = Number(params.id);
  const status = oneOf(body.status, ['active', 'blocked'], 'status');
  if (id === user.id) fail(400, 'You cannot block yourself');
  changed(run('UPDATE users SET status=? WHERE id=?', status, id));
  if (status === 'blocked') run('DELETE FROM sessions WHERE user_id=?', id);
});
route('POST', '/api/admin/moderators/:id', ADMIN, ({ user, params, body }) => {
  const id = int(params.id, 'User', { min: 1 });
  const target = get('SELECT id,role,status FROM users WHERE id=?', id) || fail(404, 'User not found');
  if (target.role === 'admin' || id === user.id) fail(400, 'The owner cannot be changed here');
  if (typeof body.enabled !== 'boolean') fail(400, 'Choose whether moderator access is enabled');
  if (body.enabled) {
    if (target.status !== 'active') fail(400, 'Unblock this account before assigning moderator access');
    run('INSERT OR IGNORE INTO moderators (user_id,assigned_by,created_at) VALUES (?,?,?)', id, user.id, now());
  } else {
    run('DELETE FROM moderators WHERE user_id=?', id);
    run('DELETE FROM sessions WHERE user_id=?', id);
  }
});
route('POST', '/api/admin/ownership', ADMIN, ({ user, body }) => {
  const password = str(body.password, 'Current password', { max: 100 });
  if (!checkPassword(password, user.password_hash)) fail(401, 'Current password is incorrect');
  const email = str(body.email, 'Email', { max: 254 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Enter a valid account email');
  const target = get('SELECT id,role,status FROM users WHERE lower(email)=?', email) || fail(404, 'No account exists with that email');
  if (target.id === user.id || target.role === 'admin') fail(400, 'Choose another account that is not already the owner');
  if (target.status !== 'active') fail(400, 'The account must be active before ownership can be transferred');
  const owner = get('SELECT * FROM store_owner WHERE singleton=1 AND user_id=?', user.id)
    || fail(500, 'The ownership record is missing');
  const targetIsModerator = Boolean(get('SELECT 1 FROM moderators WHERE user_id=?', target.id));
  tx(() => {
    run('UPDATE users SET role=? WHERE id=?', owner.previous_role, user.id);
    run('DELETE FROM moderators WHERE user_id=?', user.id);
    if (owner.previous_is_moderator) {
      run('INSERT INTO moderators (user_id,assigned_by,created_at) VALUES (?,?,?)', user.id, target.id, now());
    }
    run("UPDATE users SET role='admin' WHERE id=?", target.id);
    run('DELETE FROM moderators WHERE user_id=?', target.id);
    run('UPDATE store_owner SET user_id=?,previous_role=?,previous_is_moderator=? WHERE singleton=1',
      target.id, target.role, targetIsModerator ? 1 : 0);
    run('DELETE FROM sessions WHERE user_id IN (?,?)', user.id, target.id);
  });
  return { ok: true };
});
route('POST', '/api/admin/riders', ADMIN, ({ body }) => {
  const phone = normalizePhone(body.phone) || fail(400, 'Enter a valid mobile number');
  return { id: insert('users', {
    name: str(body.name, 'Name', { min: 2 }), phone, role: 'rider',
    password_hash: hashPassword(str(body.password, 'Password', { min: 8 })), created_at: now(),
  }) };
});

// ---- Orders, payments, delivery
route('GET', '/api/admin/orders', ADMIN, () => ({
  riders: all("SELECT id,name FROM users WHERE role='rider' AND status='active'"),
  orders: all('SELECT o.*, u.name customer FROM orders o JOIN users u ON u.id=o.user_id ORDER BY o.id DESC LIMIT 100').map((o) => {
    const shipments = all(
      `SELECT sh.id,sh.status,sh.rider_id,sh.amount,sh.cod_collected,sh.cod_remitted,s.name shop_name
       FROM shipments sh JOIN shops s ON s.id=sh.shop_id WHERE order_id=?`, o.id);
    return { id: o.id, customer: o.customer, total: o.total, created_at: o.created_at, payment_method: o.payment_method,
      payment_status: o.payment_status, status: orderStatus(shipments), shipments };
  }),
}));
route('POST', '/api/admin/orders/:id/cancel', ADMIN, ({ params }) => { cancelOrder(Number(params.id), 'Cancelled by admin'); });
route('POST', '/api/admin/orders/:id/refunded', ADMIN, ({ params }) => changed(run(
  "UPDATE orders SET payment_status='refunded' WHERE id=? AND payment_status='refund_due'", Number(params.id))));
route('POST', '/api/admin/shipments/:id', ADMIN, ({ params, body }) => {
  const id = Number(params.id);
  if (body.remitted) {
    return changed(run('UPDATE shipments SET cod_remitted=1 WHERE id=? AND cod_collected IS NOT NULL', id));
  }
  get("SELECT 1 FROM users WHERE id=? AND role='rider' AND status='active'", Number(body.riderId)) || fail(400, 'Choose a rider');
  changed(run("UPDATE shipments SET rider_id=? WHERE id=? AND status NOT IN ('delivered','cancelled')", Number(body.riderId), id));
});

route('GET', '/api/admin/payments', ADMIN, () => all(
  `SELECT p.*, u.name customer FROM payments p JOIN orders o ON o.id=p.order_id JOIN users u ON u.id=o.user_id
   WHERE p.status!='initiated' ORDER BY p.status!='submitted', p.id DESC LIMIT 100`));
route('POST', '/api/admin/payments/:id', ADMIN, ({ params, body }) => {
  const status = oneOf(body.status, ['verified', 'rejected'], 'status');
  tx(() => {
    const p = get("SELECT * FROM payments WHERE id=? AND status='submitted'", Number(params.id)) || fail(404, 'Already reviewed');
    run('UPDATE payments SET status=?, note=? WHERE id=?', status, str(body.note, 'Note', { optional: true }), p.id);
    run("UPDATE orders SET payment_status=? WHERE id=? AND payment_status='submitted'", status === 'verified' ? 'paid' : 'awaiting', p.order_id);
  });
});

route('GET', '/api/admin/returns', ADMIN, () => all(
  `SELECT r.*, i.title, i.price*i.qty amount, i.order_id, u.name customer FROM returns r
   JOIN order_items i ON i.id=r.order_item_id JOIN users u ON u.id=r.user_id ORDER BY r.id DESC`));
route('POST', '/api/admin/returns/:id', ADMIN, ({ params, body }) => {
  const status = oneOf(body.status, ['approved', 'rejected', 'refunded'], 'status');
  tx(() => {
    const r = get('SELECT * FROM returns WHERE id=?', Number(params.id)) || fail(404, 'Not found');
    const allowed = { requested: ['approved', 'rejected'], approved: ['refunded'] };
    if (!allowed[r.status]?.includes(status)) fail(400, 'That change is not allowed');
    run('UPDATE returns SET status=? WHERE id=?', status, r.id);
    if (status === 'refunded') restock(get('SELECT * FROM order_items WHERE id=?', r.order_item_id));
  });
});

route('GET', '/api/admin/payouts', ADMIN, () => all(
  `SELECT p.*, s.name shop_name, s.payout_method, s.payout_account FROM payouts p JOIN shops s ON s.id=p.shop_id
   ORDER BY p.status!='requested', p.id DESC`));
route('POST', '/api/admin/payouts/:id', ADMIN, ({ params, body }) => changed(run(
  "UPDATE payouts SET status=?, reference=? WHERE id=? AND status='requested'",
  oneOf(body.status, ['paid', 'rejected'], 'status'), str(body.reference, 'Reference', { optional: true }), Number(params.id))));

// ---- Categories, commission, banners, vouchers, flash sales
route('GET', '/api/admin/catalog', ADMIN, () => ({
  commission: Number(get("SELECT value FROM settings WHERE key='commission_rate'")?.value ?? 10),
  categories: all('SELECT * FROM categories ORDER BY sort,id'),
  banners: all('SELECT * FROM banners ORDER BY sort,id'),
  vouchers: all('SELECT * FROM vouchers ORDER BY id DESC'),
  flashSales: all('SELECT * FROM flash_sales ORDER BY id DESC').map((f) => ({
    ...f,
    items: all('SELECT fi.product_id, fi.discount_pct, p.title FROM flash_items fi JOIN products p ON p.id=fi.product_id WHERE flash_id=?', f.id),
  })),
  products: all("SELECT id,title FROM products WHERE status='approved' ORDER BY title"),
}));

const rate = (v, optional) => {
  if ((v === '' || v == null) && optional) return null;
  const n = Number(v);
  return n >= 0 && n <= 50 ? n : fail(400, 'Commission must be 0 to 50%');
};
route('POST', '/api/admin/commission', ADMIN, ({ body }) => {
  run("INSERT OR REPLACE INTO settings (key,value) VALUES ('commission_rate',?)", String(rate(body.rate)));
});
route('POST', '/api/admin/categories', ADMIN, ({ body }) => {
  const values = [str(body.name, 'Name', { max: 40 }), str(body.icon, 'Icon', { optional: true, max: 8 }) || '🛍️',
    rate(body.commission_rate, true), body.active === false ? 0 : 1];
  if (body.id) return changed(run('UPDATE categories SET name=?,icon=?,commission_rate=?,active=? WHERE id=?', ...values, Number(body.id)));
  run('INSERT INTO categories (name,icon,commission_rate,active,sort) VALUES (?,?,?,?,99)', ...values);
});
route('POST', '/api/admin/banners', ADMIN, ({ body }) => {
  const link = str(body.link, 'Link', { optional: true });
  if (link && !link.startsWith('#/')) fail(400, 'Link must start with #/');
  insert('banners', { title: str(body.title, 'Title', { max: 60 }), subtitle: str(body.subtitle, 'Subtitle', { optional: true, max: 100 }),
    image: body.image ? imageUrl(body.image) : null, link });
});
route('DELETE', '/api/admin/banners/:id', ADMIN, ({ params }) => { run('DELETE FROM banners WHERE id=?', Number(params.id)); });

route('POST', '/api/admin/vouchers', ADMIN, ({ body }) => {
  const type = oneOf(body.type, ['percent', 'fixed', 'shipping'], 'type');
  const expires = body.expires_at ? new Date(body.expires_at) : null;
  if (expires && Number.isNaN(expires.getTime())) fail(400, 'Invalid expiry date');
  const code = str(body.code, 'Code', { min: 3, max: 20 }).toUpperCase().replace(/[^A-Z0-9]/g, '');
  insert('vouchers', {
    code, type,
    value: type === 'shipping' ? 0 : int(body.value, 'Value', { min: 1, max: type === 'percent' ? 90 : 100000 }),
    min_spend: int(body.min_spend || 0, 'Minimum spend'),
    max_discount: int(body.max_discount, 'Maximum discount', { optional: true, min: 1 }),
    usage_limit: int(body.usage_limit, 'Usage limit', { optional: true, min: 1 }),
    per_user: int(body.per_user || 1, 'Uses per customer', { min: 1 }),
    expires_at: expires?.toISOString(),
  });
});
route('POST', '/api/admin/vouchers/:id', ADMIN, ({ params }) => changed(run('UPDATE vouchers SET active=1-active WHERE id=?', Number(params.id))));

route('POST', '/api/admin/flash', ADMIN, ({ body }) => {
  const starts = new Date(body.starts_at);
  const ends = new Date(body.ends_at);
  if (!(ends > starts)) fail(400, 'End time must be after start time');
  return { id: insert('flash_sales', { title: str(body.title, 'Title', { max: 40 }), starts_at: starts.toISOString(), ends_at: ends.toISOString() }) };
});
route('POST', '/api/admin/flash/:id/items', ADMIN, ({ params, body }) => {
  run('INSERT OR REPLACE INTO flash_items (flash_id,product_id,discount_pct) VALUES (?,?,?)',
    Number(params.id), int(body.product_id, 'Product', { min: 1 }), int(body.discount_pct, 'Discount %', { min: 1, max: 90 }));
});
route('DELETE', '/api/admin/flash/:id', ADMIN, ({ params }) => { run('DELETE FROM flash_sales WHERE id=?', Number(params.id)); });
