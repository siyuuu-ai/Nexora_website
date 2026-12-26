// Small UI toolkit: auto-escaping templates, event delegation, API client.
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const part = (v) => v instanceof Safe ? v.s : Array.isArray(v) ? v.map(part).join('') : v === false || v == null ? '' : esc(v);
export const html = (strings, ...values) => new Safe(strings.reduce((out, s, i) => out + s + (i < values.length ? part(values[i]) : ''), ''));

export const state = { user: null, config: {}, cartCount: 0, render: () => {} };
export const actions = {}; // click handlers: data-action="name"
export const forms = {};   // submit handlers: data-form="name"
export const changes = {}; // change handlers: data-change="name"

export const token = {
  get() { try { return localStorage.getItem('nx_token') || this.memory; } catch { return this.memory; } },
  set(v) { this.memory = v; try { v ? localStorage.setItem('nx_token', v) : localStorage.removeItem('nx_token'); } catch { /* private mode */ } },
  memory: '',
};

export async function api(path, body, method) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method: method || (body ? 'POST' : 'GET'),
      headers: { 'Content-Type': 'application/json', ...(token.get() ? { Authorization: `Bearer ${token.get()}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch { throw new Error('No connection. Check your internet and try again.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && state.user) { state.user = null; token.set(''); }
    const error = new Error(data.error || 'Request failed');
    error.status = res.status;
    throw error;
  }
  return data;
}

export function toast(message, bad = false) {
  const box = document.getElementById('toast');
  box.innerHTML = html`<p class="${bad ? 'bad' : ''}">${message}</p>`;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { box.innerHTML = ''; }, 3500);
}
export const go = (hash) => { if (location.hash === hash) state.render(); else location.hash = hash; };
export const reload = () => state.render(true);

export const taka = (n) => `৳${Number(n || 0).toLocaleString('en-IN')}`;
export const date = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const label = (s) => String(s).replaceAll('_', ' ');
export const badge = (s) => {
  const tone = /delivered|approved|paid|verified|active|answered/.test(s) && s !== 'unpaid' ? 'ok'
    : /cancel|reject|block|suspend/.test(s) ? 'bad' : /pending|await|submitted|requested|refund|unpaid/.test(s) ? 'warn' : '';
  return html`<span class="badge ${tone}">${label(s)}</span>`;
};
export const stars = (avg, count) => html`<span class="muted">⭐ ${avg ? Number(avg).toFixed(1) : 'New'}${count != null ? ` (${count})` : ''}</span>`;
export const empty = (icon, title, text, href, cta) => html`<div class="state"><span>${icon}</span><h2>${title}</h2><p>${text}</p>${href ? html`<a class="btn" href="${href}">${cta}</a>` : ''}</div>`;
export const skeleton = html`<div class="skel" style="height:140px;margin-bottom:12px"></div><div class="grid">${[1, 2, 3, 4].map(() => html`<div class="skel"></div>`)}</div>`;
export const field = (name, title, attrs = {}) => html`<label>${title}<input name="${name}" ${Object.entries(attrs).map(([k, v]) => html`${k}="${v}" `)}></label>`;
export const options = (list, selected) => list.map(([value, text]) => html`<option value="${value}" ${String(value) === String(selected ?? '') ? 'selected' : ''}>${text}</option>`);
export const tabs = (base, list, current) => html`<div class="tabs">${list.map(([key, text]) => html`<a class="chip ${key === current ? 'on' : ''}" href="${base}/${key}">${text}</a>`)}</div>`;
export const productCard = (p) => html`<a class="tile" href="#/product/${p.id}">
  <img src="${p.image}" alt="${p.title}" loading="lazy"><div><h3>${p.title}</h3>
  <span class="price">${taka(p.price)}</span>${p.flash_pct ? html` <span class="badge bad">-${p.flash_pct}%</span>` : ''}<br>
  ${stars(p.rating_avg)} <span class="muted">· ${p.sold || 0} sold</span></div></a>`;

export const formData = (form) => Object.fromEntries(new FormData(form));

/** Resize a phone photo in the browser, then upload it. */
export async function uploadPhoto(file) {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('That file is not a photo'); });
  const scale = Math.min(1, 1000 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return (await api('/uploads', { data: canvas.toDataURL('image/jpeg', 0.82) })).url;
}

async function run(handler, el, event) {
  if (el.dataset.busy) return;
  el.dataset.busy = '1';
  const button = el.tagName === 'FORM' ? el.querySelector('button:not([type=button])') : el;
  if (button) button.disabled = true;
  try { await handler(el, event); }
  catch (error) { toast(error.message, true); }
  finally { delete el.dataset.busy; if (button) button.disabled = false; }
}
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  e.preventDefault();
  if (el.dataset.confirm && !confirm(el.dataset.confirm)) return;
  run(actions[el.dataset.action], el, e);
});
document.addEventListener('submit', (e) => {
  const el = e.target.closest('[data-form]');
  if (!el) return;
  e.preventDefault();
  run(forms[el.dataset.form], el, e);
});
document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-change]');
  if (el) run(changes[el.dataset.change], el, e);
});
