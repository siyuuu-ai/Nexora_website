import { html, api, state, actions, forms, go, reload, toast, taka, date, stars, empty, productCard, formData, options } from '../ui.js';
import { page } from '../routes.js';
import { refreshCart } from '../app.js';

page(/^\/$/, async () => {
  const d = await api('/home');
  return html`
    <div class="scroller">${d.banners.map((b) => html`<a class="banner" href="${b.link || '#/search'}">
      <div class="grow"><h2 style="margin:0">${b.title}</h2><p>${b.subtitle}</p></div>${b.image ? html`<img src="${b.image}" alt="">` : ''}</a>`)}</div>
    <h2>Categories</h2>
    <div class="scroller cats">${d.categories.map((c) => html`<a href="#/search?category=${c.id}"><span>${c.icon}</span>${c.name}</a>`)}</div>
    ${d.flash?.items.length ? html`
      <div class="row between"><h2>⚡ ${d.flash.title} <span class="count" data-countdown="${d.flash.ends_at}">--:--:--</span></h2><a class="muted" href="#/search?flash=1">See all ›</a></div>
      <div class="scroller">${d.flash.items.map(productCard)}</div>` : ''}
    ${d.trending.length ? html`<h2>Trending now</h2><div class="grid">${d.trending.map(productCard)}</div>
    <h2>Recommended for you</h2><div class="grid">${d.recommended.map(productCard)}</div>`
    : empty('🛍️', 'Products are coming soon', 'Please check back shortly.')}`;
});

page(/^\/categories$/, async () => {
  const list = await api('/categories');
  return html`<h1>All categories</h1><div class="grid">${list.map((c) => html`<a class="card" style="text-align:center" href="#/search?category=${c.id}"><div style="font-size:44px">${c.icon}</div><b>${c.name}</b></a>`)}</div>`;
});

let lastQuery = {};
page(/^\/search$/, async (_, query) => {
  lastQuery = query;
  const [d, categories] = await Promise.all([api(`/products?${new URLSearchParams(query)}`), api('/categories')]);
  const pages = Math.ceil(d.total / d.limit);
  const link = (n) => `#/search?${new URLSearchParams({ ...query, page: n })}`;
  return html`
    <h1>${query.q ? `Results for “${query.q}”` : query.flash ? 'Flash sale' : categories.find((c) => String(c.id) === query.category)?.name || 'All products'} <span class="muted">${d.total} items</span></h1>
    <details class="card" ${query.min || query.max || query.brand || query.rating ? 'open' : ''}><summary>Filter and sort</summary>
      <form data-form="filter">
        <div class="cols">
          <label>Sort by<select name="sort">${options([['popular', 'Most popular'], ['newest', 'Newest'], ['price_asc', 'Price: low to high'], ['price_desc', 'Price: high to low'], ['rating', 'Top rated']], query.sort)}</select></label>
          <label>Category<select name="category">${options([['', 'All'], ...categories.map((c) => [c.id, c.name])], query.category)}</select></label>
          <label>Min price<input name="min" type="number" min="0" value="${query.min || ''}"></label>
          <label>Max price<input name="max" type="number" min="0" value="${query.max || ''}"></label>
          <label>Brand<select name="brand">${options([['', 'All'], ...d.brands.map((b) => [b, b])], query.brand)}</select></label>
          <label>Rating<select name="rating">${options([['', 'Any'], ['4', '4★ and up'], ['3', '3★ and up']], query.rating)}</select></label>
        </div>
        <button class="btn block">Apply</button>
        <a class="btn alt block" href="#/search">Clear all</a>
      </form>
    </details>
    ${d.items.length ? html`<div class="grid">${d.items.map(productCard)}</div>` : empty('🔎', 'Nothing found', 'Try another word or remove a filter.', '#/search', 'See all products')}
    ${pages > 1 ? html`<div class="row between" style="margin-top:14px">
      ${d.page > 1 ? html`<a class="btn alt small" href="${link(d.page - 1)}">‹ Previous</a>` : html`<span></span>`}
      <span class="muted">Page ${d.page} of ${pages}</span>
      ${d.page < pages ? html`<a class="btn alt small" href="${link(d.page + 1)}">Next ›</a>` : html`<span></span>`}</div>` : ''}`;
});
forms.filter = (form) => {
  const next = Object.fromEntries(Object.entries({ q: lastQuery.q, flash: lastQuery.flash, ...formData(form) }).filter(([, v]) => v));
  go(`#/search?${new URLSearchParams(next)}`);
};

let current = null; // product on screen + selected options
const AXES = [['color', 'Color'], ['size', 'Size'], ['pack', 'Pack']];
const selected = () => current.p.variants.find((v) => AXES.every(([k]) => v[k] === current.pick[k])) || current.p.variants[0];

function buyBox() {
  const { p, pick } = current;
  const v = selected();
  const was = p.flash_pct ? v.price : v.compare_price;
  return html`
    <div><span class="price big">${taka(v.sale_price)}</span>${was > v.sale_price ? html`<s>${taka(was)}</s>` : ''}
      ${p.flash_pct ? html` <span class="badge bad">Flash -${p.flash_pct}%</span> <span class="count" data-countdown="${p.flash_ends}">--:--:--</span>` : ''}</div>
    ${AXES.map(([key, name]) => {
      const values = [...new Set(p.variants.map((x) => x[key]).filter(Boolean))];
      return values.length ? html`<p class="muted" style="margin-top:10px">${name}</p><div class="chips" style="margin-bottom:0">
        ${values.map((value) => html`<button class="chip ${pick[key] === value ? 'on' : ''}" data-action="pick" data-key="${key}" data-value="${value}">${value}</button>`)}</div>` : '';
    })}
    <p style="margin:10px 0">${v.stock > 5 ? html`<span class="badge ok">In stock</span>` : v.stock > 0 ? html`<span class="badge warn">Only ${v.stock} left</span>` : html`<span class="badge bad">Out of stock</span>`}</p>
    <div class="row">
      <button class="btn alt grow" data-action="add" ${v.stock ? '' : 'disabled'}>Add to cart</button>
      <button class="btn gold grow" data-action="buy" ${v.stock ? '' : 'disabled'}>Buy now</button>
      <button class="btn alt" data-action="wish" data-id="${p.id}" aria-label="Save to wishlist">♡</button>
    </div>`;
}

page(/^\/product\/(\d+)$/, async ([id]) => {
  const p = await api(`/products/${id}`);
  const first = p.variants.find((v) => v.stock > 0) || p.variants[0];
  current = { p, pick: { color: first.color, size: first.size, pack: first.pack } };
  const ship = state.config.shipping;
  return html`
    <div class="two">
      <div class="gallery">
        <img id="main-image" src="${p.images[0]}" alt="${p.title}" data-action="zoom">
        <div class="scroller" style="margin-top:8px">${p.images.map((src, i) => html`<img class="thumb" src="${src}" alt="Photo ${i + 1}" data-action="thumb">`)}</div>
      </div>
      <div>
        <h1>${p.title}</h1>
        <p>${stars(p.rating_avg, p.rating_count)} <span class="muted">· ${p.sold} sold ${p.brand ? `· Brand: ${p.brand}` : ''}</span></p>
        <div id="buy">${buyBox()}</div>
        <div class="card" style="margin-top:12px"><h3>🚚 Delivery</h3>
          ${Object.values(ship).map((s) => html`<p class="muted">${s.label}: ${taka(s.dhaka)} in Dhaka, ${taka(s.outside)} outside</p>`)}
          <p class="muted">${state.config.returnDays}-day return requests · Cash on Delivery available</p></div>
        <a class="card row between" href="#/search?shop=${p.shop_id}">
          <div><h3>🏪 ${p.shop_name}</h3><p class="muted">${p.shop_description}</p>${stars(p.seller.rating)} <span class="muted">· ${p.seller.products} products</span></div><span>›</span></a>
      </div>
    </div>
    <h2>Description</h2><div class="card" style="white-space:pre-line">${p.description}</div>
    <h2>Customer reviews (${p.reviews.length})</h2>
    ${p.reviews.length ? p.reviews.map((r) => html`<div class="card"><b>${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</b> <span class="muted">${r.name} · ${date(r.created_at)}</span>
      <p>${r.comment}</p><div class="row wrap">${r.photos.map((src) => html`<img class="thumb" src="${src}" alt="Review photo" data-action="zoom">`)}</div></div>`)
    : html`<p class="muted">No written reviews yet. Buyers can review after delivery.</p>`}
    <h2>Questions and answers</h2>
    ${p.questions.map((q) => html`<div class="card"><p><b>Q:</b> ${q.question}</p><p class="muted"><b>A:</b> ${q.answer || 'Waiting for the seller to answer'}</p></div>`)}
    <form class="card" data-form="ask" data-id="${p.id}"><label>Ask the seller<textarea name="question" required minlength="5" maxlength="300"></textarea></label><button class="btn small">Send question</button></form>
    ${p.related.length ? html`<h2>You may also like</h2><div class="scroller">${p.related.map(productCard)}</div>` : ''}`;
});

const needLogin = () => {
  if (state.user) return false;
  go(`#/login?next=${encodeURIComponent(location.hash)}`);
  return true;
};
actions.pick = (el) => {
  const { key, value } = el.dataset;
  current.pick[key] = value;
  // If that combination does not exist, jump to one that does.
  if (!current.p.variants.some((v) => AXES.every(([k]) => v[k] === current.pick[k]))) {
    const v = current.p.variants.find((x) => x[key] === value);
    current.pick = { color: v.color, size: v.size, pack: v.pack };
  }
  document.getElementById('buy').innerHTML = buyBox();
};
async function addToCart() {
  await api('/cart', { variantId: selected().id, qty: 1 });
  await refreshCart();
}
actions.add = async () => { if (needLogin()) return; await addToCart(); toast('Added to cart'); };
actions.buy = async () => { if (needLogin()) return; await addToCart(); go('#/cart'); };
actions.wish = async (el) => {
  if (needLogin()) return;
  const { saved } = await api(`/wishlist/${el.dataset.id}`, {});
  toast(saved ? 'Saved to wishlist' : 'Removed from wishlist');
};
actions.thumb = (el) => { document.getElementById('main-image').src = el.getAttribute('src'); };
actions.zoom = (el) => {
  const box = document.createElement('div');
  box.className = 'zoom';
  box.innerHTML = html`<img src="${el.getAttribute('src')}" alt="Zoomed photo. Tap to magnify."><button class="btn gold small">✕ Close</button>`;
  box.querySelector('button').onclick = () => box.remove();
  box.querySelector('img').onclick = (e) => {
    const img = e.target;
    const x = e.offsetX / img.clientWidth;
    const y = e.offsetY / img.clientHeight;
    img.classList.toggle('in');
    box.scrollTo(x * img.clientWidth - box.clientWidth / 2, y * img.clientHeight - box.clientHeight / 2);
  };
  document.body.append(box);
};
forms.ask = async (form) => {
  if (needLogin()) return;
  await api(`/products/${form.dataset.id}/questions`, formData(form));
  toast('Question sent to the seller');
  reload();
};
