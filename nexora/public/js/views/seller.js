import { html, api, actions, forms, changes, go, reload, toast, taka, date, label, badge, empty, field, options, formData, tabs, uploadPhoto } from '../ui.js';
import { page } from '../routes.js';

const TABS = [['orders', 'Orders'], ['products', 'Products'], ['money', 'Earnings'], ['shop', 'Shop settings']];
const head = (tab, shop) => html`<div class="row between"><h1>🏪 ${shop.name}</h1>${badge(shop.status)}</div>
  ${shop.status !== 'approved' ? html`<p class="note">An admin must approve your shop before you can list products. You can fill in shop settings now.</p>` : ''}
  ${tabs('#/seller', TABS, tab)}`;

const NEXT = { pending: ['confirmed', 'Confirm order'], confirmed: ['packed', 'Mark packed'], packed: ['ready_to_ship', 'Ready to Ship'] };

page(/^\/seller(?:\/(orders|products|money|shop))?$/, async ([tab = 'orders']) => {
  const s = await api('/seller/summary');
  if (tab === 'orders') {
    const orders = await api('/seller/orders');
    return html`${head(tab, s.shop)}
      ${s.lowStock.length ? html`<div class="note">⚠️ Low stock: ${s.lowStock.map((l) => `${l.title} ${[l.color, l.size, l.pack].filter(Boolean).join(' ')} (${l.stock})`).join(', ')}</div>` : ''}
      ${s.questions.map((q) => html`<form class="card" data-form="answer" data-id="${q.id}"><p class="muted">${q.title}</p><p><b>Q:</b> ${q.question}</p><div class="row"><input name="answer" placeholder="Your answer" required><button class="btn small">Reply</button></div></form>`)}
      ${orders.length ? orders.map((o) => {
        const unpaid = o.payment_method !== 'cod' && o.payment_status !== 'paid';
        return html`<div class="card"><div class="row between"><b>Order #${o.order_id}</b>${badge(o.status)}</div>
          <p class="muted">${date(o.created_at)} · ${o.payment_method.toUpperCase()} ${label(o.payment_status)} · ${o.ship_to}</p>
          ${o.items.map((i) => html`<div class="row" style="margin-top:8px"><img class="thumb" src="${i.image}" alt=""><div class="grow">${i.title}<p class="muted">${i.variant_label} × ${i.qty} · ${taka(i.price * i.qty)}</p></div></div>`)}
          ${NEXT[o.status] ? unpaid ? html`<p class="note">Wait: payment is not verified yet.</p>` : html`<button class="btn block" data-action="ship" data-id="${o.id}" data-status="${NEXT[o.status][0]}">${NEXT[o.status][1]}</button>` : ''}</div>`;
      }) : empty('📭', 'No orders yet', 'New orders appear here.')}`;
  }
  if (tab === 'products') {
    const list = await api('/seller/products');
    return html`${head(tab, s.shop)}
      ${s.shop.status === 'approved' ? html`<a class="btn gold block" href="#/seller/product/new">+ Add product</a><br>` : ''}
      ${list.length ? list.map((p) => html`<a class="card row" href="#/seller/product/${p.id}"><img class="thumb" src="${p.images[0]}" alt="">
        <div class="grow"><b>${p.title}</b><p class="muted">${taka(p.variants[0]?.price)} · stock ${p.variants.reduce((n, v) => n + v.stock, 0)} · ${p.sold} sold</p>${badge(p.status)} ${p.active ? '' : badge('suspended: hidden')}</div><span>Edit ›</span></a>`)
      : empty('📦', 'No products', 'Add your first product.')}`;
  }
  if (tab === 'money') {
    const m = s.money;
    return html`${head(tab, s.shop)}
      <div class="stats"><div><b>${taka(m.available)}</b>Available to withdraw</div><div><b>${taka(m.pending)}</b>On the way / in return window</div>
        <div><b>${taka(m.gross)}</b>Delivered sales</div><div><b>${taka(m.commission)}</b>Commission</div><div><b>${taka(m.paid)}</b>Paid out</div></div>
      <form class="card" data-form="payout">${field('amount', 'Request payout (৳)', { type: 'number', min: 100, required: 'required' })}<button class="btn small">Request</button></form>
      ${s.payouts.map((p) => html`<div class="card row between"><span>${taka(p.amount)} <span class="muted">${date(p.created_at)} ${p.reference}</span></span>${badge(p.status)}</div>`)}`;
  }
  const sh = s.shop;
  return html`${head(tab, sh)}<form class="card" data-form="shop">
    ${field('name', 'Shop name', { value: sh.name, required: 'required' })}
    <label>Description<textarea name="description">${sh.description}</textarea></label>
    ${field('address', 'Pickup address', { value: sh.address || '' })}
    ${field('phone', 'Shop phone', { value: sh.phone || '' })}
    <label>Shop logo<input type="file" name="logoFile" accept="image/*"></label><input type="hidden" name="logo" value="${sh.logo || ''}">
    ${sh.logo ? html`<img class="thumb" src="${sh.logo}" alt="Shop logo">` : ''}
    <label>Payout method<select name="payout_method">${options([['', 'Choose…'], ['bKash', 'bKash'], ['Nagad', 'Nagad'], ['Rocket', 'Rocket'], ['Bank', 'Bank']], sh.payout_method)}</select></label>
    ${field('payout_account', 'Payout number / account', { value: sh.payout_account || '' })}
    <button class="btn block">Save shop</button></form>`;
}, ['seller']);

actions.ship = async (el) => { await api(`/seller/shipments/${el.dataset.id}/status`, { status: el.dataset.status }); toast('Order updated'); reload(); };
forms.answer = async (f) => { await api(`/seller/questions/${f.dataset.id}`, formData(f)); toast('Answer posted'); reload(); };
forms.payout = async (f) => { await api('/seller/payouts', { amount: Number(f.amount.value) }); toast('Payout requested'); reload(); };
forms.shop = async (f) => {
  const { logoFile, ...data } = formData(f);
  if (logoFile?.size) data.logo = await uploadPhoto(logoFile);
  await api('/seller/shop', data, 'PUT');
  toast('Shop saved');
  reload();
};

const variantRow = (v = {}) => html`<div class="card variant"><input type="hidden" name="id" value="${v.id || ''}">
  <div class="cols">${field('color', 'Color', { value: v.color || '' })}${field('size', 'Size', { value: v.size || '' })}
    ${field('pack', 'Pack', { value: v.pack || '' })}${field('stock', 'Stock', { type: 'number', min: 0, value: v.stock ?? 0, required: 'required' })}
    ${field('price', 'Price ৳', { type: 'number', min: 1, value: v.price || '', required: 'required' })}${field('compare_price', 'Regular price ৳', { type: 'number', min: 0, value: v.compare_price || '' })}</div>
  <button type="button" class="btn danger small" data-action="delvariant">Remove variant</button></div>`;
const photo = (url) => html`<span class="photo"><img class="thumb" src="${url}" alt="Product photo"><button type="button" class="btn danger small" data-action="delphoto">✕</button></span>`;

page(/^\/seller\/product\/(new|\d+)$/, async ([id]) => {
  const [categories, list] = await Promise.all([api('/categories'), api('/seller/products')]);
  const p = id === 'new' ? { images: [], variants: [{}], active: 1 } : list.find((x) => x.id === Number(id));
  if (!p) return empty('📦', 'Product not found', 'It may belong to another shop.', '#/seller/products', 'My products');
  return html`<a class="muted" href="#/seller/products">‹ My products</a><h1>${id === 'new' ? 'Add product' : 'Edit product'}</h1>
    <form data-form="product" data-id="${id}">
      <div class="card">
        ${field('title', 'Title', { value: p.title || '', required: 'required', minlength: 3 })}
        <div class="cols"><label>Category<select name="category_id">${options(categories.map((c) => [c.id, c.name]), p.category_id)}</select></label>${field('brand', 'Brand', { value: p.brand || '' })}</div>
        <label>Description<textarea name="description" rows="5">${p.description || ''}</textarea></label>
        <label>Photos (up to 6)<input type="file" accept="image/*" multiple data-change="photos"></label>
        <div id="photos" class="row wrap">${p.images.map(photo)}</div>
        <label style="margin-top:8px"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}>Show in store</label>
      </div>
      <h2>Variants, price and stock</h2>
      <div id="variants">${p.variants.map(variantRow)}</div>
      <button type="button" class="btn alt small" data-action="addvariant">+ Add variant</button>
      <button class="btn block">Save product</button>
      <p class="muted">New products and changes to title, photos or description go to an admin for approval.</p></form>`;
}, ['seller']);
actions.addvariant = () => document.getElementById('variants').insertAdjacentHTML('beforeend', String(variantRow()));
actions.delvariant = (el) => el.closest('.variant').remove();
actions.delphoto = (el) => el.closest('.photo').remove();
changes.photos = async (input) => {
  const box = document.getElementById('photos');
  for (const file of input.files) {
    if (box.children.length >= 6) break;
    box.insertAdjacentHTML('beforeend', String(photo(await uploadPhoto(file))));
  }
  input.value = '';
};
forms.product = async (f) => {
  const value = (name) => f.querySelector(`:scope > .card [name=${name}]`).value;
  const body = {
    title: value('title'), brand: value('brand'), description: value('description'), category_id: Number(value('category_id')),
    active: f.querySelector('[name=active]').checked,
    images: [...f.querySelectorAll('#photos img')].map((i) => i.getAttribute('src')),
    variants: [...f.querySelectorAll('.variant')].map((row) => Object.fromEntries([...row.querySelectorAll('input')].map((i) => [i.name, i.value]))),
  };
  const id = f.dataset.id;
  await api(id === 'new' ? '/seller/products' : `/seller/products/${id}`, body, id === 'new' ? 'POST' : 'PUT');
  toast('Product saved');
  go('#/seller/products');
};
