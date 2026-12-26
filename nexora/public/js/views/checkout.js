import { html, api, state, actions, forms, changes, go, reload, toast, taka, date, label, badge, empty, field, options, formData, uploadPhoto } from '../ui.js';
import { page } from '../routes.js';
import { refreshCart } from '../app.js';
import { addressForm } from './account.js';

page(/^\/cart$/, async () => {
  const lines = await api('/cart');
  if (!lines.length) return empty('🛒', 'Your cart is empty', 'Add something you like and it will wait here.', '#/', 'Start shopping');
  const total = lines.reduce((sum, l) => sum + l.price * l.qty, 0);
  return html`<h1>My cart</h1>
    ${lines.map((l) => html`<div class="card row">
      <img class="thumb" src="${l.image}" alt="">
      <div class="grow"><a href="#/product/${l.product_id}"><b>${l.title}</b></a><p class="muted">${l.shop_name}${l.label ? ` · ${l.label}` : ''}</p>
        <span class="price">${taka(l.price)}</span>
        ${!l.available ? badge('rejected: unavailable') : l.qty > l.stock ? html`<span class="badge bad">Only ${l.stock} left</span>` : ''}
        <div class="row" style="margin-top:6px">
          <button class="btn alt small" data-action="qty" data-id="${l.variant_id}" data-qty="${l.qty - 1}" aria-label="Less">−</button><b>${l.qty}</b>
          <button class="btn alt small" data-action="qty" data-id="${l.variant_id}" data-qty="${l.qty + 1}" aria-label="More">+</button>
          <button class="btn danger small" data-action="qty" data-id="${l.variant_id}" data-qty="0">Remove</button>
        </div></div></div>`)}
    <div class="card"><div class="row between"><b>Subtotal</b><b class="price big">${taka(total)}</b></div>
      <a class="btn gold block" href="#/checkout">Proceed to checkout</a></div>`;
});
actions.qty = async (el) => {
  await api('/cart', { variantId: Number(el.dataset.id), qty: Number(el.dataset.qty), set: true });
  await refreshCart();
  reload();
};

const NAMES = { cod: '💵 Cash on Delivery', bkash: '📲 bKash', nagad: '📲 Nagad', rocket: '📲 Rocket', bank: '🏦 Bank transfer', card: '💳 Debit / Credit card' };
const choice = { addressId: null, shippingMethod: 'standard', voucherCode: '', paymentMethod: 'cod' };

page(/^\/checkout$/, async () => {
  const [addresses, vouchers] = await Promise.all([api('/addresses'), api('/vouchers')]);
  if (!addresses.some((a) => a.id === choice.addressId)) choice.addressId = addresses[0]?.id || null;
  const q = await api('/quote', choice);
  if (!q.lines.length) return empty('🛒', 'Your cart is empty', 'Add items before checking out.', '#/', 'Start shopping');
  const ship = state.config.shipping;
  const place = q.address?.district.toLowerCase() === 'dhaka' ? 'dhaka' : 'outside';
  return html`<h1>Checkout</h1>
    <h2>1. Delivery address</h2>
    ${addresses.map((a) => html`<label class="card"><input type="radio" name="address" data-change="address" value="${a.id}" ${a.id === choice.addressId ? 'checked' : ''}>
      <b>${a.name}</b> · ${a.phone}<br>${a.line1}, ${a.area} ${a.district}</label>`)}
    <details class="card" ${addresses.length ? '' : 'open'}><summary>+ Add a new address</summary>${addressForm()}</details>
    <h2>2. Shipping method</h2>
    ${Object.entries(ship).map(([key, s]) => html`<label class="card"><input type="radio" name="ship" data-change="shipping" value="${key}" ${key === choice.shippingMethod ? 'checked' : ''}>
      ${s.label}: <b>${taka(s[place])}</b> per seller package</label>`)}
    <h2>3. Voucher</h2>
    <form class="card" data-form="voucher"><div class="row"><input name="code" placeholder="Voucher code" value="${choice.voucherCode}" aria-label="Voucher code"><button class="btn small">Apply</button></div>
      ${q.voucherError ? html`<p class="badge bad" style="margin-top:8px;white-space:normal">${q.voucherError}</p>` : q.voucher ? html`<p class="badge ok" style="margin-top:8px">${q.voucher} applied</p>` : ''}
      <div class="chips" style="margin:8px 0 0">${vouchers.map((v) => html`<button type="button" class="chip" data-action="voucher" data-code="${v.code}">${v.code}<br><span class="muted">${v.type === 'percent' ? `${v.value}% off` : v.type === 'fixed' ? `${taka(v.value)} off` : 'Free shipping'} over ${taka(v.min_spend)}</span></button>`)}</div></form>
    <h2>4. Payment</h2>
    ${state.config.paymentMethods.map((m) => html`<label class="card"><input type="radio" name="pay" data-change="payment" value="${m}" ${m === choice.paymentMethod ? 'checked' : ''}>${NAMES[m]}</label>`)}
    <div class="card">
      <div class="row between"><span>Items (${q.lines.reduce((n, l) => n + l.qty, 0)})</span><span>${taka(q.subtotal)}</span></div>
      <div class="row between"><span>Shipping (${q.shopIds.length} package${q.shopIds.length > 1 ? 's' : ''})</span><span>${taka(q.shippingFee)}</span></div>
      ${q.discount ? html`<div class="row between"><span>Voucher</span><span>−${taka(q.discount)}</span></div>` : ''}
      <div class="row between"><b>Total</b><b class="price big">${taka(q.total)}</b></div>
      <button class="btn gold block" data-action="place" ${q.address ? '' : 'disabled'}>${q.address ? 'Place order' : 'Add an address to continue'}</button></div>`;
});
changes.address = (el) => { choice.addressId = Number(el.value); reload(); };
changes.shipping = (el) => { choice.shippingMethod = el.value; reload(); };
changes.payment = (el) => { choice.paymentMethod = el.value; };
forms.voucher = (form) => { choice.voucherCode = form.code.value.trim().toUpperCase(); reload(); };
actions.voucher = (el) => { choice.voucherCode = el.dataset.code; reload(); };
actions.place = async () => {
  const res = await api('/orders', choice);
  choice.voucherCode = '';
  await refreshCart();
  toast('Order placed');
  if (res.redirect) location.href = res.redirect; else go(`#/order/${res.id}`);
};

page(/^\/mockpay\/(\d+)\/([\w-]+)$/, async ([id, ref]) => {
  const o = await api(`/orders/${id}`);
  return html`<div class="card state"><span>💳</span><h2>Sandbox card gateway</h2><p>This is a test page. No card details are asked and no money moves.</p>
    <p class="price big">${taka(o.total)}</p>
    <button class="btn block" data-action="mockpay" data-id="${id}" data-ref="${ref}" data-ok="1">Simulate successful payment</button>
    <button class="btn danger block" data-action="mockpay" data-id="${id}" data-ref="${ref}">Simulate failed payment</button></div>`;
}, []);
actions.mockpay = async (el) => {
  await api(`/orders/${el.dataset.id}/pay/mock`, { ref: el.dataset.ref, success: Boolean(el.dataset.ok) });
  toast(el.dataset.ok ? 'Payment received' : 'Payment failed. You can try again.', !el.dataset.ok);
  go(`#/order/${el.dataset.id}`);
};

page(/^\/orders$/, async () => {
  const list = await api('/orders');
  return html`<h1>My orders</h1>${list.length ? list.map((o) => html`<a class="card" style="display:block" href="#/order/${o.id}">
    <div class="row between"><b>Order #${o.id}</b>${badge(o.status)}</div>
    <p class="muted">${date(o.created_at)} · ${o.payment_method.toUpperCase()} ${label(o.payment_status)}</p>
    <div class="row">${o.items.slice(0, 4).map((i) => html`<img class="thumb" src="${i.image}" alt="${i.title}">`)}<div class="grow" style="text-align:right"><b class="price">${taka(o.total)}</b></div></div></a>`)
  : empty('📦', 'No orders yet', 'Your orders will show up here.', '#/', 'Start shopping')}`;
}, []);

const STEPS = ['pending', 'confirmed', 'packed', 'shipped', 'delivered'];
const timeline = (status) => status === 'cancelled' ? '' : html`<ol class="timeline">${STEPS.map((s, i) => html`<li class="${i <= STEPS.indexOf(status) ? 'done' : ''}">${s}</li>`)}</ol>`;

function paymentBox(o) {
  if (o.status === 'cancelled' || o.payment_method === 'cod') return '';
  if (o.payment_status === 'submitted') return html`<p class="note">⏳ We are checking your payment (TrxID ${o.payment?.trx_id}). The seller ships after it is verified.</p>`;
  if (o.payment_status !== 'awaiting') return '';
  if (o.payment_method === 'card') return html`<div class="card noprint"><h3>Payment needed</h3><button class="btn gold block" data-action="card" data-id="${o.id}">Pay ${taka(o.total)} by card</button></div>`;
  return html`<form class="card noprint" data-form="manualpay" data-id="${o.id}"><h3>Pay with ${o.payment_method.toUpperCase()}</h3>
    ${o.payment?.status === 'rejected' ? html`<p class="note">Your last payment was rejected. ${o.payment.note} Please check the details and send again.</p>` : ''}
    <p style="margin:6px 0">Send exactly <b>${taka(o.total)}</b> to <b>${state.config.wallets[o.payment_method]}</b>, using <b>NX${o.id}</b> as reference. Then fill this in:</p>
    ${field('sender', o.payment_method === 'bank' ? 'Your bank account name' : 'Number you sent from', { required: 'required' })}
    ${field('trxId', 'Transaction ID', { required: 'required', minlength: 6 })}
    <button class="btn block">Submit for verification</button></form>`;
}

page(/^\/order\/(\d+)$/, async ([id]) => {
  const o = await api(`/orders/${id}`);
  const a = o.address;
  return html`<div class="row between"><h1>Order #${o.id}</h1>${badge(o.status)}</div>
    <p class="muted">Placed ${date(o.created_at)}</p>
    ${timeline(o.status)}
    ${paymentBox(o)}
    ${o.shipments.map((s, n) => html`<div class="card">
      <div class="row between"><b>Package ${n + 1} · ${s.shop_name}</b>${badge(s.status)}</div>
      ${s.rider_name && s.status !== 'delivered' && s.status !== 'cancelled' ? html`<p class="note" style="margin-top:8px">🛵 Rider: ${s.rider_name} · <a href="tel:${s.rider_phone}">${s.rider_phone}</a></p>` : ''}
      ${s.items.map((i) => html`<div class="row" style="margin-top:10px"><img class="thumb" src="${i.image}" alt="">
        <div class="grow"><b>${i.title}</b><p class="muted">${i.variant_label} × ${i.qty}</p><span class="price">${taka(i.price * i.qty)}</span></div></div>
        ${i.return_status ? html`<p>Return: ${badge(i.return_status)}</p>` : ''}
        ${s.status === 'delivered' && !i.reviewed ? html`<details class="noprint"><summary>Write a review</summary><form data-form="review" data-id="${i.id}">
          <label>Rating<select name="rating">${options([[5, '★★★★★'], [4, '★★★★'], [3, '★★★'], [2, '★★'], [1, '★']], 5)}</select></label>
          <label>Comment<textarea name="comment"></textarea></label>
          <label>Photos (up to 4)<input type="file" name="photos" accept="image/*" multiple></label>
          <button class="btn small">Post review</button></form></details>` : ''}
        ${s.can_return && !i.return_status ? html`<details class="noprint"><summary>Request a return</summary><form data-form="return" data-id="${i.id}">
          <label>Reason<textarea name="reason" required minlength="5"></textarea></label><button class="btn danger small">Send request</button></form></details>` : ''}`)}
      <details class="noprint" style="margin-top:8px"><summary>Tracking history</summary>${s.events.map((e) => html`<p class="muted">• <b>${label(e.status)}</b> — ${date(e.created_at)} ${e.note}</p>`)}</details></div>`)}
    <div class="card"><h3>Invoice NX-${String(o.id).padStart(6, '0')}</h3>
      <p class="muted">NEXORA STORE · ${date(o.created_at)}</p>
      <p style="margin:6px 0"><b>${a.name}</b>, ${a.phone}<br>${a.line1}, ${a.area} ${a.district}</p>
      ${o.shipments.filter((s) => s.status !== 'cancelled').flatMap((s) => s.items).map((i) => html`<div class="row between"><span class="grow">${i.title} × ${i.qty}</span><span>${taka(i.price * i.qty)}</span></div>`)}
      <hr style="margin:8px 0;border:0;border-top:1px solid var(--line)">
      <div class="row between"><span>Subtotal</span><span>${taka(o.subtotal)}</span></div>
      <div class="row between"><span>Shipping</span><span>${taka(o.shipping_fee)}</span></div>
      <div class="row between"><span>Discount</span><span>−${taka(o.discount)}</span></div>
      <div class="row between"><b>Total</b><b>${taka(o.total)}</b></div>
      <p class="muted">${o.payment_method.toUpperCase()} · ${label(o.payment_status)}</p>
      <button class="btn alt small noprint" data-action="print">Print / save PDF</button></div>
    ${o.can_cancel ? html`<form class="card noprint" data-form="cancel" data-id="${o.id}"><label>Cancel this order<select name="reason">${options([['Changed my mind', 'Changed my mind'], ['Ordered by mistake', 'Ordered by mistake'], ['Delivery takes too long', 'Delivery takes too long'], ['Found a better price', 'Found a better price']])}</select></label><button class="btn danger block">Cancel order</button></form>` : ''}`;
}, []);
actions.print = () => window.print();
actions.card = async (el) => { location.href = (await api(`/orders/${el.dataset.id}/pay/card`, {})).redirect; };
forms.manualpay = async (form) => { await api(`/orders/${form.dataset.id}/pay/manual`, formData(form)); toast('Payment submitted'); reload(); };
forms.cancel = async (form) => {
  if (!confirm('Cancel this order?')) return;
  await api(`/orders/${form.dataset.id}/cancel`, formData(form));
  toast('Order cancelled');
  reload();
};
forms.return = async (form) => { await api(`/items/${form.dataset.id}/return`, formData(form)); toast('Return requested'); reload(); };
forms.review = async (form) => {
  const photos = [];
  for (const file of [...form.photos.files].slice(0, 4)) photos.push(await uploadPhoto(file));
  await api(`/items/${form.dataset.id}/review`, { rating: Number(form.rating.value), comment: form.comment.value, photos });
  toast('Thanks for your review');
  reload();
};
