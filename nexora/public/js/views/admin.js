import { html, api, actions, forms, changes, reload, toast, taka, date, label, badge, empty, field, options, formData, tabs, uploadPhoto } from '../ui.js';
import { page } from '../routes.js';

const TABS = [['overview', 'Overview'], ['orders', 'Orders'], ['payments', 'Payments'], ['products', 'Products'], ['shops', 'Sellers'], ['users', 'Users'],
  ['returns', 'Returns'], ['payouts', 'Payouts'], ['catalog', 'Categories'], ['promos', 'Promotions']];

/** A button that POSTs to the admin API and refreshes. */
const act = (text, path, body = {}, tone = '', method = 'POST') =>
  html`<button class="btn small ${tone}" data-action="admin" data-path="${path}" data-method="${method}" data-body="${JSON.stringify(body)}" ${tone === 'danger' ? html`data-confirm="${text}?"` : ''}>${text}</button> `;
actions.admin = async (el) => { await api(`/admin/${el.dataset.path}`, JSON.parse(el.dataset.body), el.dataset.method); toast('Done'); reload(); };

const views = {
  async overview() {
    const s = await api('/admin/summary');
    const max = Math.max(1, ...s.daily.map((d) => d.value));
    const links = { sellers: 'shops', products: 'products', payments: 'payments', refunds: 'orders', returns: 'returns', payouts: 'payouts' };
    return html`<div class="stats">
        <div><b>${taka(s.totals.sales)}</b>Delivered sales</div><div><b>${taka(s.totals.commission)}</b>Commission revenue</div>
        <div><b>${s.placed.orders}</b>Live orders</div><div><b>${taka(s.placed.value)}</b>Order value</div>
        ${s.users.map((u) => html`<div><b>${u.n}</b>${label(u.role)}s</div>`)}</div>
      <h2>Needs your action</h2><div class="chips">${Object.entries(s.todo).map(([k, n]) => html`<a class="chip ${n ? 'on' : ''}" href="#/admin/${links[k]}">${n} ${k}</a>`)}</div>
      <h2>Order value, last 14 days</h2><div class="card"><div class="bars">${s.daily.map((d) => html`<div title="${d.day}: ${taka(d.value)}"><i style="height:${Math.round((d.value / max) * 85)}%"></i>${d.day.slice(8)}</div>`)}</div></div>
      <h2>Top products</h2>${s.topProducts.map((p) => html`<div class="card row between"><span class="grow">${p.title}</span><span>${p.qty} sold · <b>${taka(p.value)}</b></span></div>`)}`;
  },
  async orders() {
    const d = await api('/admin/orders');
    return d.orders.map((o) => html`<div class="card"><div class="row between"><b>#${o.id} · ${o.customer} · ${taka(o.total)}</b>${badge(o.status)}</div>
      <p class="muted">${date(o.created_at)} · ${o.payment_method.toUpperCase()} ${label(o.payment_status)}</p>
      ${o.shipments.map((s) => html`<div class="row wrap" style="margin:6px 0"><span class="grow">${s.shop_name} ${badge(s.status)}</span>
        ${['delivered', 'cancelled'].includes(s.status) ? '' : html`<select style="width:auto" data-change="rider" data-id="${s.id}" aria-label="Assign rider">${options([['', 'Assign rider…'], ...d.riders.map((r) => [r.id, r.name])], s.rider_id)}</select>`}
        ${s.cod_collected ? s.cod_remitted ? html`<span class="badge ok">Cash received</span>` : act(`Receive ${taka(s.cod_collected)} from rider`, `shipments/${s.id}`, { remitted: true }, 'alt') : ''}</div>`)}
      ${['pending', 'confirmed', 'packed'].includes(o.status) ? act('Cancel order', `orders/${o.id}/cancel`, {}, 'danger') : ''}
      ${o.payment_status === 'refund_due' ? act('Mark refunded', `orders/${o.id}/refunded`) : ''}</div>`);
  },
  async payments() {
    const list = await api('/admin/payments');
    if (!list.length) return empty('💸', 'No payments', 'Wallet, bank and card payments show here.');
    return list.map((p) => html`<div class="card"><div class="row between"><b>Order #${p.order_id} · ${taka(p.amount)}</b>${badge(p.status)}</div>
      <p>${p.method.toUpperCase()} · from <b>${p.sender || 'gateway'}</b> · TrxID <b>${p.trx_id || p.gateway_ref}</b></p>
      <p class="muted">${p.customer} · ${date(p.created_at)}</p>
      ${p.status === 'submitted' ? html`<p class="note">Check this TrxID and amount in your own wallet or bank statement before you verify.</p>
        ${act('Verify', `payments/${p.id}`, { status: 'verified' })}${act('Reject', `payments/${p.id}`, { status: 'rejected', note: 'We could not find this transaction.' }, 'danger')}` : ''}</div>`);
  },
  async products() {
    return (await api('/admin/products')).map((p) => html`<div class="card row"><img class="thumb" src="${p.image}" alt="">
      <div class="grow"><b>${p.title}</b><p class="muted">${p.shop_name} · ${p.category} · ${taka(p.price)}</p>${badge(p.status)}
        <details><summary>Description</summary><p class="muted">${p.description || 'None'}</p></details>
        ${p.status !== 'approved' ? act('Approve', `products/${p.id}`, { status: 'approved' }) : ''}${p.status !== 'rejected' ? act('Reject', `products/${p.id}`, { status: 'rejected' }, 'danger') : ''}</div></div>`);
  },
  async shops() {
    return (await api('/admin/shops')).map((s) => html`<div class="card"><div class="row between"><b>${s.name}</b>${badge(s.status)}</div>
      <p class="muted">${s.owner} · ${s.email} ${s.owner_phone}</p><p class="muted">${s.description}</p>
      ${s.status !== 'approved' ? act('Approve', `shops/${s.id}`, { status: 'approved' }) : act('Suspend', `shops/${s.id}`, { status: 'suspended' }, 'danger')}
      ${s.status === 'pending' ? act('Reject', `shops/${s.id}`, { status: 'rejected' }, 'danger') : ''}</div>`);
  },
  async users() {
    const list = await api('/admin/users');
    return html`<details class="card"><summary>+ Add delivery rider</summary><form data-form="addrider">
        ${field('name', 'Name', { required: 'required' })}${field('phone', 'Mobile number', { required: 'required' })}${field('password', 'Password (8+)', { type: 'password', minlength: 8, required: 'required' })}
        <button class="btn small">Create rider</button></form></details>
      ${list.map((u) => html`<div class="card row between"><div class="grow"><b>${u.name}</b> ${badge(u.role)} ${u.status === 'blocked' ? badge('blocked') : ''}<p class="muted">${u.email} ${u.phone}</p></div>
        ${u.role === 'admin' ? '' : u.status === 'active' ? act('Block', `users/${u.id}`, { status: 'blocked' }, 'danger') : act('Unblock', `users/${u.id}`, { status: 'active' })}</div>`)}`;
  },
  async returns() {
    const list = await api('/admin/returns');
    if (!list.length) return empty('↩️', 'No return requests', 'Customer return requests show here.');
    return list.map((r) => html`<div class="card"><div class="row between"><b>Order #${r.order_id} · ${taka(r.amount)}</b>${badge(r.status)}</div>
      <p>${r.title}</p><p class="muted">${r.customer}: ${r.reason}</p>
      ${r.status === 'requested' ? html`${act('Approve', `returns/${r.id}`, { status: 'approved' })}${act('Reject', `returns/${r.id}`, { status: 'rejected' }, 'danger')}` : ''}
      ${r.status === 'approved' ? act('Item received and money refunded', `returns/${r.id}`, { status: 'refunded' }) : ''}</div>`);
  },
  async payouts() {
    const list = await api('/admin/payouts');
    if (!list.length) return empty('🏦', 'No payout requests', 'Seller withdrawals show here.');
    return list.map((p) => html`<div class="card"><div class="row between"><b>${p.shop_name} · ${taka(p.amount)}</b>${badge(p.status)}</div>
      <p class="muted">${p.payout_method}: ${p.payout_account} · ${date(p.created_at)}</p>
      ${p.status === 'requested' ? html`<form data-form="payoutpaid" data-id="${p.id}" class="row"><input name="reference" placeholder="Your TrxID" required><button class="btn small">Mark paid</button></form>
        <p style="margin-top:6px">${act('Reject', `payouts/${p.id}`, { status: 'rejected' }, 'danger')}</p>` : html`<p class="muted">${p.reference}</p>`}</div>`);
  },
  async catalog() {
    const d = await api('/admin/catalog');
    const form = (c = {}) => html`<form data-form="category" data-id="${c.id || ''}"><div class="cols">
      ${field('name', 'Name', { value: c.name || '', required: 'required' })}${field('icon', 'Emoji icon', { value: c.icon || '' })}
      ${field('commission_rate', 'Commission % (blank = default)', { type: 'number', step: '0.5', value: c.commission_rate ?? '' })}
      <label><br><input type="checkbox" name="active" ${c.active !== 0 ? 'checked' : ''}>Active</label></div><button class="btn small">Save</button></form>`;
    return html`<form class="card" data-form="commission">${field('rate', 'Default commission %', { type: 'number', step: '0.5', min: 0, max: 50, value: d.commission })}<button class="btn small">Save</button></form>
      ${d.categories.map((c) => html`<details class="card"><summary>${c.icon} ${c.name} · ${c.commission_rate ?? d.commission}% ${c.active ? '' : '(hidden)'}</summary>${form(c)}</details>`)}
      <details class="card"><summary>+ New category</summary>${form()}</details>`;
  },
  async promos() {
    const d = await api('/admin/catalog');
    return html`<h2>Flash sales</h2>
      ${d.flashSales.map((f) => html`<div class="card"><div class="row between"><b>${f.title}</b>${act('Delete', `flash/${f.id}`, {}, 'danger', 'DELETE')}</div>
        <p class="muted">${date(f.starts_at)} → ${date(f.ends_at)}</p>${f.items.map((i) => html`<p>• ${i.title}: -${i.discount_pct}%</p>`)}
        <form data-form="flashitem" data-id="${f.id}" class="row wrap"><select name="product_id" style="flex:2;min-width:160px" aria-label="Product">${options(d.products.map((p) => [p.id, p.title]))}</select>
          <input name="discount_pct" type="number" min="1" max="90" placeholder="% off" style="width:90px" required aria-label="Discount percent"><button class="btn small">Add</button></form></div>`)}
      <details class="card"><summary>+ New flash sale</summary><form data-form="flash">${field('title', 'Title', { value: 'Flash Sale', required: 'required' })}
        ${field('starts_at', 'Starts', { type: 'datetime-local', required: 'required' })}${field('ends_at', 'Ends', { type: 'datetime-local', required: 'required' })}<button class="btn small">Create</button></form></details>
      <h2>Vouchers</h2>
      ${d.vouchers.map((v) => html`<div class="card row between"><div class="grow"><b>${v.code}</b> ${badge(v.active ? 'active' : 'suspended')}<p class="muted">${v.type} ${v.value || ''} · min ${taka(v.min_spend)} · used ${v.used}${v.usage_limit ? `/${v.usage_limit}` : ''}</p></div>${act(v.active ? 'Turn off' : 'Turn on', `vouchers/${v.id}`, {}, 'alt')}</div>`)}
      <details class="card"><summary>+ New voucher</summary><form data-form="newvoucher"><div class="cols">
        ${field('code', 'Code', { required: 'required' })}<label>Type<select name="type"><option value="percent">Percent off</option><option value="fixed">Taka off</option><option value="shipping">Free shipping</option></select></label>
        ${field('value', 'Value', { type: 'number', value: 10 })}${field('min_spend', 'Minimum spend', { type: 'number', value: 0 })}
        ${field('max_discount', 'Max discount', { type: 'number' })}${field('usage_limit', 'Total uses', { type: 'number' })}
        ${field('per_user', 'Uses per customer', { type: 'number', value: 1 })}${field('expires_at', 'Expires', { type: 'date' })}</div><button class="btn small">Create</button></form></details>
      <h2>Home banners</h2>
      ${d.banners.map((b) => html`<div class="card row between"><span class="grow"><b>${b.title}</b><br><span class="muted">${b.subtitle}</span></span>${act('Delete', `banners/${b.id}`, {}, 'danger', 'DELETE')}</div>`)}
      <details class="card"><summary>+ New banner</summary><form data-form="banner">${field('title', 'Title', { required: 'required' })}${field('subtitle', 'Subtitle')}
        ${field('link', 'Link (example: #/search?category=2)', { value: '#/search' })}<label>Picture<input type="file" name="file" accept="image/*"></label><button class="btn small">Add banner</button></form></details>`;
  },
};

page(/^\/admin(?:\/(\w+))?$/, async ([tab = 'overview']) => {
  const view = views[Object.hasOwn(views, tab) ? tab : 'overview'];
  return html`<h1>🛠️ Admin</h1>${tabs('#/admin', TABS, tab)}${await view()}`;
}, ['admin']);

const send = async (path, body, message = 'Saved') => { await api(`/admin/${path}`, body); toast(message); reload(); };
changes.rider = (el) => el.value && send(`shipments/${el.dataset.id}`, { riderId: Number(el.value) }, 'Rider assigned');
forms.addrider = (f) => send('riders', formData(f), 'Rider created');
forms.payoutpaid = (f) => send(`payouts/${f.dataset.id}`, { status: 'paid', reference: f.reference.value });
forms.commission = (f) => send('commission', formData(f));
forms.category = (f) => send('categories', { ...formData(f), id: f.dataset.id, active: f.querySelector('[name=active]').checked });
forms.flash = (f) => send('flash', { title: f.querySelector('[name=title]').value, starts_at: new Date(f.starts_at.value).toISOString(), ends_at: new Date(f.ends_at.value).toISOString() });
forms.flashitem = (f) => send(`flash/${f.dataset.id}/items`, formData(f));
forms.newvoucher = (f) => send('vouchers', formData(f));
forms.banner = async (f) => {
  const { file, ...data } = formData(f);
  if (file?.size) data.image = await uploadPhoto(file);
  await send('banners', data);
};
