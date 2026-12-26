import { all, get, run, tx, now } from '../db.js';
import { route, fail, int, oneOf } from '../http.js';
import { setShipmentStatus } from '../services/orders.js';

const RIDER = ['rider'];

route('GET', '/api/rider/shipments', RIDER, ({ user }) => all(
  `SELECT sh.id, sh.order_id, sh.status, sh.amount, sh.cod_collected, sh.cod_remitted, sh.updated_at,
          o.payment_method, o.address, s.name shop_name, s.address shop_address, s.phone shop_phone,
          (SELECT COALESCE(SUM(qty),0) FROM order_items WHERE shipment_id=sh.id) items
   FROM shipments sh JOIN orders o ON o.id=sh.order_id JOIN shops s ON s.id=sh.shop_id
   WHERE sh.rider_id=? AND sh.status!='cancelled' ORDER BY sh.status='delivered', sh.id DESC LIMIT 100`, user.id)
  .map((s) => ({ ...s, address: JSON.parse(s.address), cod: s.payment_method === 'cod' ? s.amount : 0 })));

const NEXT = { ready_to_ship: 'picked_up', picked_up: 'in_transit', in_transit: 'out_for_delivery', out_for_delivery: 'delivered' };
route('POST', '/api/rider/shipments/:id/status', RIDER, ({ user, params, body }) => {
  tx(() => {
    const s = get(`SELECT sh.*, o.payment_method FROM shipments sh JOIN orders o ON o.id=sh.order_id
                   WHERE sh.id=? AND sh.rider_id=?`, Number(params.id), user.id) || fail(404, 'Delivery not found');
    const status = oneOf(body.status, Object.values(NEXT), 'status');
    if (NEXT[s.status] !== status) fail(400, `Cannot move from ${s.status} to ${status}`);
    if (status === 'delivered') {
      if (s.payment_method === 'cod') {
        const collected = int(body.codCollected, 'Cash collected');
        if (collected !== s.amount) fail(400, `Collect exactly ৳${s.amount} before marking delivered`);
        run('UPDATE shipments SET cod_collected=? WHERE id=?', collected, s.id);
      }
      run('UPDATE shipments SET delivered_at=? WHERE id=?', now(), s.id);
    }
    setShipmentStatus(s, status, null);
    // A COD order is paid once every live package has been delivered.
    if (status === 'delivered' && s.payment_method === 'cod'
        && !get("SELECT 1 FROM shipments WHERE order_id=? AND status NOT IN ('delivered','cancelled')", s.order_id)) {
      run("UPDATE orders SET payment_status='paid' WHERE id=?", s.order_id);
    }
  });
});
