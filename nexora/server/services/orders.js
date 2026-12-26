// Order lifecycle: pricing, placement, status changes, cancellation and earnings.
import { all, get, run, insert, tx, now } from '../db.js';
import { config } from '../config.js';
import { fail } from '../http.js';
import { flashPct, flashPrice } from './catalog.js';

export const SHIPPING = {
  standard: { label: 'Standard (3-5 days)', dhaka: 60, outside: 120 },
  express: { label: 'Express (1-2 days)', dhaka: 120, outside: 200 },
};
export const PAYMENT_METHODS = ['cod', 'bkash', 'nagad', 'rocket', 'bank', 'card'];
export const cardEnabled = () => config.demo || Boolean(config.sslc.id);
export const enabledMethods = () => PAYMENT_METHODS.filter((m) =>
  m === 'cod' || (m === 'card' ? cardEnabled() : Boolean(config.wallets[m])));

const STAGE = {
  pending: 0, confirmed: 1, packed: 2, ready_to_ship: 2,
  picked_up: 3, in_transit: 3, out_for_delivery: 3, delivered: 4,
};
const STAGE_NAME = ['pending', 'confirmed', 'packed', 'shipped', 'delivered'];

export function orderStatus(shipments) {
  const live = shipments.filter((s) => s.status !== 'cancelled');
  return live.length ? STAGE_NAME[Math.min(...live.map((s) => STAGE[s.status]))] : 'cancelled';
}

export const cartLines = (userId) => all(
  `SELECT c.variant_id, c.qty, v.price base_price, v.stock, v.size, v.color, v.pack,
          p.id product_id, p.title, p.shop_id, s.name shop_name,
          (v.active=1 AND p.active=1 AND p.status='approved' AND s.status='approved') available,
          COALESCE(cat.commission_rate, (SELECT CAST(value AS REAL) FROM settings WHERE key='commission_rate'), 10) rate,
          (SELECT url FROM product_images i WHERE i.product_id=p.id ORDER BY sort, id LIMIT 1) image
   FROM cart_items c JOIN variants v ON v.id=c.variant_id JOIN products p ON p.id=v.product_id
   JOIN shops s ON s.id=p.shop_id JOIN categories cat ON cat.id=p.category_id
   WHERE c.user_id=? ORDER BY s.name, p.title`, userId,
).map((l) => ({
  ...l,
  price: flashPrice(l.base_price, flashPct(l.product_id)),
  label: [l.color, l.size, l.pack].filter(Boolean).join(' / '),
}));

function findVoucher(code, userId, subtotal, shippingFee) {
  const v = get('SELECT * FROM vouchers WHERE code=?', String(code).trim().toUpperCase());
  if (!v || !v.active) fail(400, 'That voucher code does not exist');
  if (v.expires_at && v.expires_at < now()) fail(400, 'This voucher has expired');
  if (v.usage_limit && v.used >= v.usage_limit) fail(400, 'This voucher has been fully used');
  if (subtotal < v.min_spend) fail(400, `Spend at least ৳${v.min_spend} to use this voucher`);
  const used = get(
    `SELECT COUNT(*) n FROM orders o WHERE o.voucher_id=? AND o.user_id=?
     AND EXISTS (SELECT 1 FROM shipments s WHERE s.order_id=o.id AND s.status!='cancelled')`, v.id, userId).n;
  if (v.per_user && used >= v.per_user) fail(400, 'You have already used this voucher');
  let discount = v.type === 'shipping' ? shippingFee
    : v.type === 'percent' ? Math.floor((subtotal * v.value) / 100) : v.value;
  if (v.max_discount) discount = Math.min(discount, v.max_discount);
  discount = Math.min(discount, v.type === 'shipping' ? shippingFee : subtotal);
  return { voucher: v, discount };
}

export function quote(userId, { addressId, shippingMethod = 'standard', voucherCode } = {}) {
  const lines = cartLines(userId);
  const address = addressId
    ? get('SELECT * FROM addresses WHERE id=? AND user_id=?', Number(addressId), userId)
    : get('SELECT * FROM addresses WHERE user_id=? ORDER BY is_default DESC, id LIMIT 1', userId);
  const method = Object.hasOwn(SHIPPING, shippingMethod) ? SHIPPING[shippingMethod] : fail(400, 'Choose a shipping method');
  const perPackage = address && address.district.toLowerCase() === 'dhaka' ? method.dhaka : method.outside;
  const shopIds = [...new Set(lines.map((l) => l.shop_id))];
  const subtotal = lines.reduce((sum, l) => sum + l.price * l.qty, 0);
  const shippingFee = shopIds.length * perPackage;
  let discount = 0;
  let voucher = null;
  let voucherError = null;
  if (voucherCode) {
    try { ({ voucher, discount } = findVoucher(voucherCode, userId, subtotal, shippingFee)); }
    catch (e) { voucherError = e.message; }
  }
  return {
    lines, address, shopIds, perPackage, subtotal, shippingFee, discount, voucher, voucherError,
    total: subtotal + shippingFee - discount,
  };
}

export function addEvent(shipmentId, status, note = null, at = now()) {
  insert('shipment_events', { shipment_id: shipmentId, status, note, created_at: at });
}

export function placeOrder(userId, body) {
  return tx(() => {
    const q = quote(userId, body);
    if (!q.lines.length) fail(400, 'Your cart is empty');
    if (!q.address) fail(400, 'Add a delivery address first');
    if (q.voucherError) fail(400, q.voucherError);
    const method = body.paymentMethod;
    if (!enabledMethods().includes(method)) fail(400, 'Choose an available payment method');
    for (const l of q.lines) {
      if (!l.available) fail(409, `"${l.title}" is no longer available. Remove it from your cart.`);
      const updated = run('UPDATE variants SET stock=stock-? WHERE id=? AND stock>=?', l.qty, l.variant_id, l.qty);
      if (!updated.changes) fail(409, `Only ${l.stock} left of "${l.title}"`);
      run('UPDATE products SET sold=sold+? WHERE id=?', l.qty, l.product_id);
    }
    const orderId = insert('orders', {
      user_id: userId, address: JSON.stringify(q.address), shipping_method: body.shippingMethod || 'standard',
      shipping_fee: q.shippingFee, subtotal: q.subtotal, discount: q.discount, total: q.total,
      voucher_id: q.voucher?.id, payment_method: method,
      payment_status: method === 'cod' ? 'unpaid' : 'awaiting', created_at: now(),
    });
    if (q.voucher) run('UPDATE vouchers SET used=used+1 WHERE id=?', q.voucher.id);

    // One package per shop. The discount is split so package amounts add up to the order total.
    let left = q.discount;
    q.shopIds.forEach((shopId, i) => {
      const lines = q.lines.filter((l) => l.shop_id === shopId);
      const gross = lines.reduce((s, l) => s + l.price * l.qty, 0) + q.perPackage;
      const share = i === q.shopIds.length - 1 ? left
        : Math.min(left, Math.floor((q.discount * gross) / (q.subtotal + q.shippingFee)));
      left -= share;
      const shipmentId = insert('shipments', {
        order_id: orderId, shop_id: shopId, shipping_fee: q.perPackage, amount: gross - share, updated_at: now(),
      });
      addEvent(shipmentId, 'pending', 'Order placed');
      for (const l of lines) {
        insert('order_items', {
          order_id: orderId, shipment_id: shipmentId, product_id: l.product_id, variant_id: l.variant_id,
          title: l.title, variant_label: l.label, image: l.image, price: l.price, qty: l.qty,
          commission: Math.round((l.price * l.qty * l.rate) / 100),
        });
      }
    });
    run('DELETE FROM cart_items WHERE user_id=?', userId);
    return orderId;
  });
}

function restock(item) {
  run('UPDATE variants SET stock=stock+? WHERE id=?', item.qty, item.variant_id);
  run('UPDATE products SET sold=MAX(sold-?,0) WHERE id=?', item.qty, item.product_id);
}
export { restock };

export function cancelOrder(orderId, note) {
  return tx(() => {
    const order = get('SELECT * FROM orders WHERE id=?', orderId) || fail(404, 'Order not found');
    const shipments = all('SELECT * FROM shipments WHERE order_id=?', orderId);
    if (orderStatus(shipments) === 'cancelled') fail(400, 'Order is already cancelled');
    if (shipments.some((s) => STAGE[s.status] >= 3)) fail(400, 'This order has already shipped. Request a return after delivery.');
    for (const s of shipments) {
      run("UPDATE shipments SET status='cancelled', updated_at=? WHERE id=?", now(), s.id);
      addEvent(s.id, 'cancelled', note);
    }
    all('SELECT * FROM order_items WHERE order_id=?', orderId).forEach(restock);
    if (order.voucher_id) run('UPDATE vouchers SET used=MAX(used-1,0) WHERE id=?', order.voucher_id);
    if (['paid', 'submitted'].includes(order.payment_status)) {
      // Money was (or may have been) received: admin must check and refund.
      run("UPDATE orders SET payment_status='refund_due' WHERE id=?", orderId);
    }
  });
}

export function setShipmentStatus(shipment, status, note) {
  run('UPDATE shipments SET status=?, updated_at=? WHERE id=?', status, now(), shipment.id);
  addEvent(shipment.id, status, note);
}

/** Release stock held by online-payment orders nobody paid within 24 hours. */
export function expireUnpaidOrders() {
  const cutoff = new Date(Date.now() - 864e5).toISOString();
  const stale = all(
    `SELECT id FROM orders o WHERE payment_status='awaiting' AND created_at<?
     AND EXISTS (SELECT 1 FROM shipments s WHERE s.order_id=o.id AND s.status!='cancelled')`, cutoff);
  stale.forEach((o) => cancelOrder(o.id, 'Cancelled automatically: payment not received in 24 hours'));
}

export function orderDetail(orderId) {
  const order = get('SELECT * FROM orders WHERE id=?', orderId);
  if (!order) return null;
  const shipments = all(
    `SELECT sh.*, s.name shop_name, r.name rider_name, r.phone rider_phone FROM shipments sh
     JOIN shops s ON s.id=sh.shop_id LEFT JOIN users r ON r.id=sh.rider_id WHERE order_id=?`, orderId);
  const returnLimit = new Date(Date.now() - config.returnDays * 864e5).toISOString();
  for (const s of shipments) {
    s.events = all('SELECT status,note,created_at FROM shipment_events WHERE shipment_id=? ORDER BY id', s.id);
    s.items = all(
      `SELECT i.*, (SELECT status FROM returns WHERE order_item_id=i.id) return_status,
              EXISTS(SELECT 1 FROM reviews WHERE order_item_id=i.id) reviewed
       FROM order_items i WHERE shipment_id=?`, s.id);
    s.can_return = s.status === 'delivered' && s.delivered_at > returnLimit;
  }
  const payment = get('SELECT method,status,sender,trx_id,note,created_at FROM payments WHERE order_id=? ORDER BY id DESC', orderId);
  return {
    ...order,
    address: JSON.parse(order.address),
    status: orderStatus(shipments),
    can_cancel: shipments.some((s) => s.status !== 'cancelled') && shipments.every((s) => (STAGE[s.status] ?? 0) < 3),
    shipments, payment,
  };
}

/** Seller money: delivered sales minus commission; released after the return window. */
export function earnings(shopId) {
  const cutoff = new Date(Date.now() - config.returnDays * 864e5).toISOString();
  const rows = all(
    `SELECT i.price*i.qty gross, i.commission, sh.status, sh.delivered_at, r.status ret
     FROM order_items i JOIN shipments sh ON sh.id=i.shipment_id LEFT JOIN returns r ON r.order_item_id=i.id
     WHERE sh.shop_id=? AND sh.status!='cancelled'`, shopId);
  const sum = { gross: 0, commission: 0, net: 0, pending: 0, cleared: 0 };
  for (const r of rows) {
    if (['approved', 'refunded'].includes(r.ret)) continue;
    const net = r.gross - r.commission;
    if (r.status !== 'delivered') { sum.pending += net; continue; }
    sum.gross += r.gross; sum.commission += r.commission; sum.net += net;
    if (r.delivered_at <= cutoff && r.ret !== 'requested') sum.cleared += net;
    else sum.pending += net;
  }
  const out = get(
    `SELECT COALESCE(SUM(amount),0) total, COALESCE(SUM(CASE WHEN status='paid' THEN amount END),0) paid
     FROM payouts WHERE shop_id=? AND status!='rejected'`, shopId);
  return { ...sum, paid: out.paid, requested: out.total - out.paid, available: sum.cleared - out.total };
}
