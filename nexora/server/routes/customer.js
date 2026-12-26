import { all, get, run, insert, tx, now } from '../db.js';
import { route, fail, str, int, oneOf, imageUrl } from '../http.js';
import { normalizePhone } from '../auth.js';
import { quote, placeOrder, cancelOrder, orderDetail, orderStatus } from '../services/orders.js';
import { startCardPayment, completeMockPayment } from '../services/payments.js';

const ANY = []; // any signed-in user can shop

// ---- Addresses
route('GET', '/api/addresses', ANY, ({ user }) => all('SELECT * FROM addresses WHERE user_id=? ORDER BY is_default DESC,id', user.id));
function saveAddress(userId, body, id) {
  const row = {
    label: str(body.label, 'Label', { optional: true, max: 30 }),
    name: str(body.name, 'Full name', { max: 60 }),
    phone: normalizePhone(body.phone) || fail(400, 'Enter a valid mobile number'),
    line1: str(body.line1, 'Address', { min: 5 }),
    area: str(body.area, 'Area', { optional: true, max: 60 }),
    district: str(body.district, 'District', { max: 40 }),
    is_default: body.is_default ? 1 : 0,
  };
  return tx(() => {
    if (row.is_default) run('UPDATE addresses SET is_default=0 WHERE user_id=?', userId);
    if (!id) return { id: insert('addresses', { user_id: userId, ...row }) };
    const keys = Object.keys(row);
    const done = run(`UPDATE addresses SET ${keys.map((k) => `${k}=?`)} WHERE id=? AND user_id=?`, ...Object.values(row), id, userId);
    if (!done.changes) fail(404, 'Address not found');
    return { id };
  });
}
route('POST', '/api/addresses', ANY, ({ user, body }) => saveAddress(user.id, body));
route('PUT', '/api/addresses/:id', ANY, ({ user, body, params }) => saveAddress(user.id, body, Number(params.id)));
route('DELETE', '/api/addresses/:id', ANY, ({ user, params }) => { run('DELETE FROM addresses WHERE id=? AND user_id=?', Number(params.id), user.id); });

// ---- Wishlist
route('GET', '/api/wishlist', ANY, ({ user }) => all(
  `SELECT p.id,p.title,p.rating_avg,p.rating_count,p.sold,
     (SELECT MIN(price) FROM variants WHERE product_id=p.id AND active=1) price,
     (SELECT url FROM product_images WHERE product_id=p.id ORDER BY sort,id LIMIT 1) image
   FROM wishlist w JOIN products p ON p.id=w.product_id WHERE w.user_id=? AND p.status='approved' AND p.active=1`, user.id));
route('POST', '/api/wishlist/:id', ANY, ({ user, params }) => {
  const id = Number(params.id);
  if (run('DELETE FROM wishlist WHERE user_id=? AND product_id=?', user.id, id).changes) return { saved: false };
  get('SELECT 1 FROM products WHERE id=?', id) || fail(404, 'Product not found');
  insert('wishlist', { user_id: user.id, product_id: id });
  return { saved: true };
});

// ---- Cart
route('GET', '/api/cart', ANY, ({ user }) => quote(user.id).lines);
route('POST', '/api/cart', ANY, ({ user, body }) => {
  const variantId = int(body.variantId, 'Variant', { min: 1 });
  const variant = get(
    `SELECT v.stock FROM variants v JOIN products p ON p.id=v.product_id JOIN shops s ON s.id=p.shop_id
     WHERE v.id=? AND v.active=1 AND p.active=1 AND p.status='approved' AND s.status='approved'`, variantId)
    || fail(404, 'This item is not available');
  const current = get('SELECT qty FROM cart_items WHERE user_id=? AND variant_id=?', user.id, variantId)?.qty || 0;
  const qty = body.set ? int(body.qty, 'Quantity', { max: 50 }) : current + int(body.qty ?? 1, 'Quantity', { min: 1, max: 50 });
  if (qty > variant.stock) fail(409, variant.stock ? `Only ${variant.stock} in stock` : 'Out of stock');
  if (qty === 0) run('DELETE FROM cart_items WHERE user_id=? AND variant_id=?', user.id, variantId);
  else run('INSERT OR REPLACE INTO cart_items (user_id,variant_id,qty) VALUES (?,?,?)', user.id, variantId, Math.min(qty, 50));
});
route('POST', '/api/quote', ANY, ({ user, body }) => {
  const q = quote(user.id, body);
  return { ...q, voucher: q.voucher?.code || null };
});
route('GET', '/api/vouchers', ANY, () => all(
  `SELECT code,type,value,min_spend,max_discount,expires_at FROM vouchers
   WHERE active=1 AND (expires_at IS NULL OR expires_at>?) AND (usage_limit IS NULL OR used<usage_limit)`, now()));

// ---- Orders
const myOrder = (user, id) => {
  const order = orderDetail(Number(id));
  if (!order || order.user_id !== user.id) fail(404, 'Order not found');
  return order;
};

route('POST', '/api/orders', ANY, async ({ user, body, origin }) => {
  const id = placeOrder(user.id, body);
  if (body.paymentMethod !== 'card') return { id };
  try {
    return { id, ...(await startCardPayment(get('SELECT * FROM orders WHERE id=?', id), user, origin)) };
  } catch (e) {
    console.error(e);
    return { id }; // order is saved; the customer can retry payment from the order page
  }
});
route('GET', '/api/orders', ANY, ({ user }) => all('SELECT * FROM orders WHERE user_id=? ORDER BY id DESC', user.id).map((o) => ({
  id: o.id, total: o.total, created_at: o.created_at, payment_method: o.payment_method, payment_status: o.payment_status,
  status: orderStatus(all('SELECT status FROM shipments WHERE order_id=?', o.id)),
  items: all('SELECT title,image,qty FROM order_items WHERE order_id=?', o.id),
})));
route('GET', '/api/orders/:id', ANY, ({ user, params }) => myOrder(user, params.id));
route('POST', '/api/orders/:id/cancel', ANY, ({ user, params, body }) => {
  const order = myOrder(user, params.id);
  cancelOrder(order.id, `Cancelled by customer: ${str(body.reason, 'Reason', { max: 200 })}`);
});

// ---- Payments
const payable = (user, id) => {
  const order = myOrder(user, id);
  if (order.payment_status !== 'awaiting' || order.status === 'cancelled') fail(400, 'This order does not need a payment');
  return order;
};
route('POST', '/api/orders/:id/pay/manual', ANY, ({ user, params, body }) => {
  const order = payable(user, params.id);
  if (!['bkash', 'nagad', 'rocket', 'bank'].includes(order.payment_method)) fail(400, 'Wrong payment method');
  const trx = str(body.trxId, 'Transaction ID', { min: 6, max: 40 }).toUpperCase().replace(/\s/g, '');
  const sender = str(body.sender, 'Sender number or account name', { min: 3, max: 60 });
  if (get("SELECT 1 FROM payments WHERE method=? AND trx_id=? AND status!='rejected'", order.payment_method, trx)) {
    fail(409, 'That transaction ID has already been submitted');
  }
  tx(() => {
    insert('payments', { order_id: order.id, method: order.payment_method, amount: order.total, status: 'submitted', sender, trx_id: trx, created_at: now() });
    run("UPDATE orders SET payment_status='submitted' WHERE id=?", order.id);
  });
});
route('POST', '/api/orders/:id/pay/card', ANY, ({ user, params, origin }) => {
  const order = payable(user, params.id);
  if (order.payment_method !== 'card') fail(400, 'Wrong payment method');
  return startCardPayment(get('SELECT * FROM orders WHERE id=?', order.id), user, origin);
});
route('POST', '/api/orders/:id/pay/mock', ANY, ({ user, params, body }) => {
  completeMockPayment(payable(user, params.id), String(body.ref), body.success === true);
});

// ---- Returns, reviews, questions
const myItem = (user, id) => get(
  `SELECT i.*, sh.status, sh.delivered_at FROM order_items i JOIN orders o ON o.id=i.order_id
   JOIN shipments sh ON sh.id=i.shipment_id WHERE i.id=? AND o.user_id=?`, Number(id), user.id) || fail(404, 'Item not found');

route('POST', '/api/items/:id/return', ANY, ({ user, params, body }) => {
  const item = myItem(user, params.id);
  const order = orderDetail(item.order_id);
  if (!order.shipments.find((s) => s.id === item.shipment_id).can_return) fail(400, 'The return window for this item is closed');
  insert('returns', { order_item_id: item.id, user_id: user.id, reason: str(body.reason, 'Reason', { min: 5, max: 500 }), created_at: now() });
});
route('POST', '/api/items/:id/review', ANY, ({ user, params, body }) => {
  const item = myItem(user, params.id);
  if (item.status !== 'delivered') fail(400, 'You can review after delivery');
  const photos = (Array.isArray(body.photos) ? body.photos : []).slice(0, 4).map(imageUrl);
  tx(() => {
    insert('reviews', {
      product_id: item.product_id, user_id: user.id, order_item_id: item.id,
      rating: int(body.rating, 'Rating', { min: 1, max: 5 }),
      comment: str(body.comment, 'Comment', { optional: true, max: 1000 }), photos: JSON.stringify(photos), created_at: now(),
    });
    // Running average, so existing rating history is kept.
    run(`UPDATE products SET rating_avg=ROUND((rating_avg*rating_count+?)/(rating_count+1.0),2), rating_count=rating_count+1 WHERE id=?`,
      Number(body.rating), item.product_id);
  });
});
route('POST', '/api/products/:id/questions', ANY, ({ user, params, body }) => {
  get('SELECT 1 FROM products WHERE id=?', Number(params.id)) || fail(404, 'Product not found');
  insert('questions', { product_id: Number(params.id), user_id: user.id, question: str(body.question, 'Question', { min: 5, max: 300 }), created_at: now() });
});
