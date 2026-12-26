import { html, api, state, token, skeleton, empty, forms, go, actions } from './ui.js';
import './views/shop.js';
import './views/checkout.js';
import './views/account.js';
import './views/seller.js';
import './views/rider.js';
import './views/admin.js';
import { routes } from './routes.js';

const app = document.getElementById('app');
let ticket = 0;

export function drawNav(path) {
  const role = state.user?.role;
  const panel = { seller: ['#/seller', '🏪', 'My Shop'], rider: ['#/rider', '🛵', 'Deliveries'],
    admin: ['#/admin', '🛠️', 'Admin'], moderator: ['#/admin', '📝', 'Website'] }[role];
  const items = [['#/', '🏠', 'Home'], ['#/categories', '🗂️', 'Categories'], ['#/cart', '🛒', 'Cart'],
    panel || ['#/orders', '📦', 'Orders'], ['#/account', '👤', state.user ? 'Account' : 'Sign in']];
  const here = `#/${path.split('/')[1] || ''}`;
  document.getElementById('nav').innerHTML = html`${items.map(([href, icon, text]) => html`
    <a href="${href}" class="${here === href ? 'on' : ''}"><span>${icon}</span>${text}${href === '#/cart' && state.cartCount ? html`<em>${state.cartCount}</em>` : ''}</a>`)}`;
}

export async function refreshCart() {
  state.cartCount = state.user ? (await api('/cart').catch(() => [])).reduce((n, l) => n + l.qty, 0) : 0;
  drawNav(location.hash.slice(1) || '/');
}

async function render(keepScroll = false) {
  const mine = ++ticket;
  const [path, search = ''] = (location.hash.slice(1) || '/').split('?');
  const scroll = window.scrollY;
  drawNav(path);
  document.querySelector('.zoom')?.remove();
  if (!keepScroll) app.innerHTML = skeleton;
  let view;
  try {
    const found = routes.map((r) => ({ r, m: path.match(r.pattern) })).find((x) => x.m);
    if (!found) view = empty('🧭', 'Page not found', 'That page does not exist.', '#/', 'Go home');
    else if (found.r.roles && !state.user) { go(`#/login?next=${encodeURIComponent(location.hash)}`); return; }
    else if (found.r.roles?.length && !found.r.roles.includes(state.user.role)) view = empty('🔒', 'No access', 'Sign in with the right account for this page.', '#/account', 'My account');
    else view = await found.r.view(found.m.slice(1), Object.fromEntries(new URLSearchParams(search)));
  } catch (error) {
    view = html`<div class="state"><span>⚠️</span><h2>Could not load this page</h2><p>${error.message}</p><button class="btn" data-action="retry">Try again</button></div>`;
  }
  if (mine !== ticket) return; // the user has already moved on
  app.innerHTML = view;
  tick();
  window.scrollTo(0, keepScroll ? scroll : 0);
  drawNav(path);
}
state.render = render;
actions.retry = () => render();
forms.search = (form) => go(`#/search?q=${encodeURIComponent(form.q.value.trim())}`);

function tick() {
  for (const el of document.querySelectorAll('[data-countdown]')) {
    const left = Math.max(0, Math.floor((new Date(el.dataset.countdown) - Date.now()) / 1000));
    const two = (n) => String(n).padStart(2, '0');
    el.textContent = `${left >= 86400 ? `${Math.floor(left / 86400)}d ` : ''}${two(Math.floor(left / 3600) % 24)}:${two(Math.floor(left / 60) % 60)}:${two(left % 60)}`;
  }
}
setInterval(tick, 1000);

async function boot() {
  app.innerHTML = skeleton;
  try {
    state.config = await api('/config');
    if (token.get()) state.user = await api('/auth/me').catch(() => null);
  } catch (error) {
    app.innerHTML = html`<div class="state"><span>📡</span><h2>Cannot reach the store</h2><p>${error.message}</p></div>`;
    return;
  }
  window.addEventListener('hashchange', () => render());
  await refreshCart();
  render();
}
boot();
