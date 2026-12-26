import { html, api, forms, actions, reload, toast, taka, label, badge, empty, tabs } from '../ui.js';
import { page } from '../routes.js';

const NEXT = { ready_to_ship: ['picked_up', 'Picked Up'], picked_up: ['in_transit', 'In Transit'], in_transit: ['out_for_delivery', 'Out for Delivery'], out_for_delivery: ['delivered', 'Delivered'] };

page(/^\/rider(?:\/(active|done))?$/, async ([tab = 'active']) => {
  const all = await api('/rider/shipments');
  const list = all.filter((s) => (s.status === 'delivered') === (tab === 'done'));
  const cash = all.filter((s) => s.cod_collected && !s.cod_remitted).reduce((n, s) => n + s.cod_collected, 0);
  return html`<h1>🛵 My deliveries</h1>
    <div class="stats"><div><b>${all.filter((s) => s.status !== 'delivered').length}</b>Active</div><div><b>${taka(cash)}</b>Cash to hand in</div></div>
    ${tabs('#/rider', [['active', 'Active'], ['done', 'Delivered']], tab)}
    ${list.length ? list.map((s) => html`<div class="card">
      <div class="row between"><b>#${s.order_id} · ${s.items} item(s)</b>${badge(s.status)}</div>
      <p class="muted">Pick up: ${s.shop_name}, ${s.shop_address} <a href="tel:${s.shop_phone}">${s.shop_phone}</a></p>
      <p style="margin:6px 0"><b>${s.address.name}</b> · <a href="tel:${s.address.phone}">📞 ${s.address.phone}</a><br>${s.address.line1}, ${s.address.area} ${s.address.district}</p>
      <p><b class="price">${s.cod ? `Collect ${taka(s.cod)}` : 'Prepaid: collect nothing'}</b></p>
      ${!NEXT[s.status] ? (s.status === 'delivered' ? '' : html`<p class="muted">Waiting for the seller (${label(s.status)}).</p>`)
      : s.status === 'out_for_delivery' && s.cod ? html`<form data-form="deliver" data-id="${s.id}" data-amount="${s.cod}">
          <label><input type="checkbox" name="collected" required>I collected ${taka(s.cod)} in cash</label><button class="btn gold block">Mark Delivered</button></form>`
      : html`<button class="btn block" data-action="rider" data-id="${s.id}" data-status="${NEXT[s.status][0]}">Mark ${NEXT[s.status][1]}</button>`}
    </div>`) : empty('🛵', 'Nothing here', tab === 'done' ? 'Completed deliveries show here.' : 'New assignments show here.')}`;
}, ['rider']);

actions.rider = async (el) => { await api(`/rider/shipments/${el.dataset.id}/status`, { status: el.dataset.status }); toast('Status updated'); reload(); };
forms.deliver = async (f) => {
  await api(`/rider/shipments/${f.dataset.id}/status`, { status: 'delivered', codCollected: Number(f.dataset.amount) });
  toast('Delivered and cash recorded');
  reload();
};
