// Payment providers. Card data never touches this server: the gateway hosts the card form.
import crypto from 'node:crypto';
import { get, run, insert, tx, now } from '../db.js';
import { config } from '../config.js';
import { fail } from '../http.js';

function markPaid(order, ref) {
  tx(() => {
    run("UPDATE payments SET status='verified' WHERE gateway_ref=?", ref);
    run("UPDATE orders SET payment_status='paid' WHERE id=? AND payment_status='awaiting'", order.id);
  });
}

/** Returns { redirect } to send the customer to the card payment page. */
export async function startCardPayment(order, user, origin) {
  const ref = `NX${order.id}-${crypto.randomBytes(8).toString('hex')}`;
  insert('payments', { order_id: order.id, method: 'card', amount: order.total, status: 'initiated', gateway_ref: ref, created_at: now() });

  if (!config.sslc.id) {
    if (!config.demo) fail(503, 'Card payment is not configured');
    return { redirect: `#/mockpay/${order.id}/${ref}` };
  }
  if (!config.publicUrl) fail(503, 'Set PUBLIC_URL to use the card gateway');
  const address = JSON.parse(order.address);
  const body = new URLSearchParams({
    store_id: config.sslc.id, store_passwd: config.sslc.password,
    total_amount: String(order.total), currency: 'BDT', tran_id: ref,
    success_url: `${config.publicUrl}/pay/sslc/return`, fail_url: `${config.publicUrl}/pay/sslc/return`,
    cancel_url: `${config.publicUrl}/pay/sslc/return`, ipn_url: `${config.publicUrl}/pay/sslc/ipn`,
    cus_name: address.name, cus_email: user.email || 'noreply@example.com', cus_phone: address.phone,
    cus_add1: address.line1, cus_city: address.district, cus_country: 'Bangladesh',
    shipping_method: 'NO', product_name: `Order ${order.id}`, product_category: 'general', product_profile: 'general',
  });
  const data = await (await fetch(`${config.sslc.base}/gwprocess/v4/api.php`, { method: 'POST', body })).json();
  if (data.status !== 'SUCCESS') fail(502, data.failedreason || 'Payment gateway error');
  return { redirect: data.GatewayPageURL };
}

/** Demo gateway only. */
export function completeMockPayment(order, ref, success) {
  if (!config.demo || config.sslc.id) fail(404, 'Not available');
  const payment = get("SELECT * FROM payments WHERE gateway_ref=? AND order_id=? AND status='initiated'", ref, order.id)
    || fail(400, 'Payment session expired');
  if (success) markPaid(order, payment.gateway_ref);
  else run("UPDATE payments SET status='rejected' WHERE id=?", payment.id);
}

/** Never trust the browser redirect or IPN body: confirm with the Validation API. */
export async function validateSslc({ val_id: valId, tran_id: tranId }) {
  if (!config.sslc.id || !valId) return null;
  const query = new URLSearchParams({ val_id: valId, store_id: config.sslc.id, store_passwd: config.sslc.password, format: 'json' });
  const data = await (await fetch(`${config.sslc.base}/validator/api/validationserverAPI.php?${query}`)).json();
  const payment = get('SELECT * FROM payments WHERE gateway_ref=?', String(tranId || ''));
  if (!payment || data.tran_id !== payment.gateway_ref) return null;
  const order = get('SELECT * FROM orders WHERE id=?', payment.order_id);
  if (['VALID', 'VALIDATED'].includes(data.status) && data.currency_type === 'BDT'
      && Math.round(Number(data.currency_amount)) === payment.amount) {
    markPaid(order, payment.gateway_ref);
  }
  return order.id;
}
