import { html, api, state, token, actions, forms, go, reload, toast, taka, empty, field, formData, productCard } from '../ui.js';
import { page } from '../routes.js';
import { refreshCart } from '../app.js';

let next = '#/';
async function signedIn({ token: value, user }) {
  token.set(value);
  state.user = user;
  await refreshCart();
  toast(`Welcome, ${user.name}`);
  const home = { seller: '#/seller', rider: '#/rider', admin: '#/admin', moderator: '#/admin/content' }[user.role];
  go(next !== '#/' ? next : home || '#/');
}

const DEMO = [['Customer', 'customer@nexora.test', 'Customer@123'], ['Seller', 'seller@nexora.test', 'Seller@123'],
  ['Rider', 'rider@nexora.test', 'Rider@123'], ['Admin', 'admin@nexora.test', 'Admin@123']];

page(/^\/login$/, async (_, query) => {
  next = query.next?.startsWith('#/') && !query.next.startsWith('#/login') ? query.next : '#/';
  if (state.config.googleClientId) setTimeout(googleButton, 0);
  return html`<div style="max-width:420px;margin:auto">
    <h1>Sign in to NEXORA</h1>
    <form class="card" data-form="login">
      ${field('identifier', 'Email or mobile number', { required: 'required', autocomplete: 'username' })}
      ${field('password', 'Password', { type: 'password', required: 'required', autocomplete: 'current-password' })}
      <button class="btn block">Sign in</button></form>
    <details class="card"><summary>Sign in with a phone code (OTP)</summary>
      <form data-form="otp">${field('phone', 'Mobile number', { inputmode: 'tel', required: 'required' })}<button class="btn small">Send code</button></form>
      <form data-form="verify" style="margin-top:10px">${field('phone', 'Same mobile number', { inputmode: 'tel', required: 'required' })}${field('code', '6-digit code', { inputmode: 'numeric', required: 'required' })}<button class="btn small">Verify and sign in</button></form></details>
    <div id="google"></div>
    ${state.config.demo ? html`<div class="card"><p class="muted">Social login (demo only)</p><div class="row">
      <button class="btn alt grow" data-action="social" data-provider="google">Google</button><button class="btn alt grow" data-action="social" data-provider="facebook">Facebook</button></div></div>
      <div class="card"><p class="muted">Test accounts: tap to sign in</p><div class="chips">${DEMO.map(([role, email, pass]) => html`<button class="chip" data-action="demo" data-email="${email}" data-pass="${pass}">${role}</button>`)}</div></div>` : ''}
    <details class="card"><summary>Create a new account</summary>
      <form data-form="register">
        <label>Account type<select name="role"><option value="customer">Customer</option><option value="seller">Seller (open a shop)</option></select></label>
        ${field('name', 'Your name', { required: 'required' })}
        ${field('shopName', 'Shop name (sellers only)')}
        ${field('email', 'Email', { type: 'email' })}
        ${field('phone', 'Mobile number', { inputmode: 'tel' })}
        ${field('password', 'Password (8+ characters)', { type: 'password', minlength: 8, required: 'required', autocomplete: 'new-password' })}
        <button class="btn block">Create account</button></form></details></div>`;
});

function googleButton() {
  const draw = () => {
    window.google.accounts.id.initialize({
      client_id: state.config.googleClientId,
      callback: ({ credential }) => api('/auth/social', { provider: 'google', idToken: credential }).then(signedIn).catch((e) => toast(e.message, true)),
    });
    const box = document.getElementById('google');
    if (box) window.google.accounts.id.renderButton(box, { theme: 'outline', size: 'large' });
  };
  if (window.google?.accounts) return draw();
  const script = document.createElement('script');
  script.src = 'https://accounts.google.com/gsi/client';
  script.onload = draw;
  document.head.append(script);
}

forms.login = async (f) => signedIn(await api('/auth/login', formData(f)));
forms.register = async (f) => signedIn(await api('/auth/register', formData(f)));
forms.otp = async (f) => {
  const res = await api('/auth/otp/request', formData(f));
  toast(res.demoCode ? `Demo code: ${res.demoCode}` : 'Code sent by SMS');
};
forms.verify = async (f) => signedIn(await api('/auth/otp/verify', formData(f)));
actions.social = async (el) => signedIn(await api('/auth/social', { provider: el.dataset.provider }));
actions.demo = async (el) => signedIn(await api('/auth/login', { identifier: el.dataset.email, password: el.dataset.pass }));
actions.logout = async () => {
  await api('/auth/logout', {}).catch(() => {});
  token.set('');
  state.user = null;
  await refreshCart();
  go('#/');
};

page(/^\/account$/, async () => {
  const u = state.user;
  return html`<h1>Hello, ${u.name}</h1><p class="muted">${u.email} ${u.phone}</p>
    <div class="grid" style="margin:12px 0">
      ${[['#/orders', '📦', 'Orders'], ['#/wishlist', '❤️', 'Wishlist'], ['#/addresses', '📍', 'Addresses'],
        u.role === 'seller' && ['#/seller', '🏪', 'Seller panel'], u.role === 'rider' && ['#/rider', '🛵', 'Deliveries'],
        u.role === 'admin' && ['#/admin', '🛠️', 'Owner panel'], u.role === 'moderator' && ['#/admin/content', '📝', 'Website content']]
        .filter(Boolean).map(([href, icon, text]) => html`<a class="card" style="text-align:center" href="${href}"><div style="font-size:30px">${icon}</div>${text}</a>`)}
    </div>
    <details class="card"><summary>Edit profile and password</summary><form data-form="profile">
      ${field('name', 'Name', { value: u.name, required: 'required' })}
      ${field('currentPassword', 'Current password', { type: 'password' })}
      ${field('newPassword', 'New password (optional)', { type: 'password', minlength: 8 })}
      <button class="btn small">Save</button></form></details>
    <button class="btn danger block" data-action="logout">Sign out</button>`;
}, []);
forms.profile = async (f) => { state.user = await api('/auth/profile', formData(f), 'PUT'); toast('Profile saved'); reload(); };

export const addressForm = (a = {}) => html`<form data-form="address" data-id="${a.id || ''}">
  ${field('name', 'Full name', { value: a.name || '', required: 'required' })}
  ${field('phone', 'Mobile number', { value: a.phone || '', inputmode: 'tel', required: 'required' })}
  ${field('line1', 'House, road, village', { value: a.line1 || '', required: 'required', minlength: 5 })}
  <div class="cols">${field('area', 'Area / Thana', { value: a.area || '' })}${field('district', 'District', { value: a.district || 'Dhaka', required: 'required' })}</div>
  ${field('label', 'Label (Home, Office)', { value: a.label || '' })}
  <label><input type="checkbox" name="is_default" ${a.is_default ? 'checked' : ''}>Use as default</label>
  <button class="btn small">Save address</button></form>`;
forms.address = async (f) => {
  const id = f.dataset.id;
  await api(id ? `/addresses/${id}` : '/addresses', formData(f), id ? 'PUT' : 'POST');
  toast('Address saved');
  reload();
};

page(/^\/addresses$/, async () => {
  const list = await api('/addresses');
  return html`<h1>Saved addresses</h1>
    ${list.length ? list.map((a) => html`<div class="card"><b>${a.label || 'Address'}</b> ${a.is_default ? html`<span class="badge ok">Default</span>` : ''}
      <p>${a.name}, ${a.phone}<br>${a.line1}, ${a.area} ${a.district}</p>
      <details><summary>Edit</summary>${addressForm(a)}</details>
      <button class="btn danger small" data-action="deladdress" data-id="${a.id}" data-confirm="Delete this address?">Delete</button></div>`)
    : html`<p class="muted">No saved address yet.</p>`}
    <details class="card" ${list.length ? '' : 'open'}><summary>+ Add address</summary>${addressForm()}</details>`;
}, []);
actions.deladdress = async (el) => { await api(`/addresses/${el.dataset.id}`, {}, 'DELETE'); reload(); };

page(/^\/wishlist$/, async () => {
  const list = await api('/wishlist');
  return html`<h1>My wishlist</h1>${list.length ? html`<div class="grid">${list.map((p) => html`<div>${productCard(p)}<button class="btn danger small block" data-action="unwish" data-id="${p.id}">Remove</button></div>`)}</div>`
    : empty('❤️', 'Nothing saved yet', 'Tap the heart on a product to keep it here.', '#/', 'Browse products')}`;
}, []);
actions.unwish = async (el) => { await api(`/wishlist/${el.dataset.id}`, {}); reload(); };
