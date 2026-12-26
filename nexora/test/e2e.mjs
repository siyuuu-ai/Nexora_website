// End-to-end test across all four roles. Uses a temporary database.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexora-'));
const port = 3900 + Math.floor(Math.random() * 90);
const server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, DATA_DIR: dir, PORT: String(port), DEMO_MODE: 'true' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok) => server.stdout.on('data', ok));

const base = `http://localhost:${port}`;
let passed = 0;
async function call(who, path_, body, expect = 200, method) {
  const res = await fetch(`${base}/api${path_}`, {
    method: method || (body ? 'POST' : 'GET'),
    headers: who ? { Authorization: `Bearer ${who}` } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  assert.equal(res.status, expect, `${method || ''} ${path_}: ${res.status} ${data.error || ''}`);
  passed += 1;
  return data;
}
const login = async (identifier, password) => (await call(null, '/auth/login', { identifier, password })).token;

try {
  const customer = await login('customer@nexora.test', 'Customer@123');
  const seller = await login('seller@nexora.test', 'Seller@123');
  const seller2 = await login('seller2@nexora.test', 'Seller@123');
  const rider = await login('01700000005', 'Rider@123');
  const admin = await login('admin@nexora.test', 'Admin@123');

  // Catalog, search, access control
  const home = await call(null, '/home');
  assert.ok(home.flash.items.length && home.trending.length);
  const cheap = await call(null, '/products?max=500&sort=price_asc');
  assert.ok(cheap.total > 0 && cheap.items.every((p) => p.price <= 500));
  await call(null, '/products?q=%25%27%20OR%201=1--&sort=__proto__');
  await call(null, '/cart', null, 401);
  await call(customer, '/admin/summary', null, 403);
  await call(null, '/auth/register', { name: 'Hacker', email: 'h@x.test', password: 'password123', role: 'admin' }, 400);

  // Seller adds a product with a photo; admin approves it
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpUQwAAAABJRU5ErkJggg==';
  const { url } = await call(seller, '/uploads', { data: png });
  assert.equal((await fetch(base + url)).status, 200);
  const product = { title: 'Test Lamp', category_id: 3, images: [url], variants: [{ color: 'White', price: 700, stock: 3 }] };
  const { id: productId } = await call(seller, '/seller/products', product);
  await call(null, `/products/${productId}`, null, 404);
  await call(seller2, `/seller/products/${productId}`, product, 404, 'PUT');
  await call(admin, `/admin/products/${productId}`, { status: 'approved' });
  const variantId = (await call(null, `/products/${productId}`)).variants[0].id;

  // Cart, voucher, wallet payment with manual verification (two sellers)
  await call(customer, '/cart', { variantId, qty: 4 }, 409);
  await call(customer, '/cart', { variantId, qty: 2 });
  const other = (await call(null, '/products?shop=2&category=4')).items[0];
  const otherVariant = (await call(null, `/products/${other.id}`)).variants[0];
  await call(customer, '/cart', { variantId: otherVariant.id, qty: 1 });
  const q = await call(customer, '/quote', { voucherCode: 'welcome10', shippingMethod: 'standard' });
  assert.equal(q.shopIds.length, 2);
  assert.equal(q.discount, Math.min(300, Math.floor(q.subtotal / 10)));
  const { id: orderId } = await call(customer, '/orders', { paymentMethod: 'bkash', voucherCode: 'WELCOME10' });
  let order = await call(customer, `/orders/${orderId}`);
  assert.equal(order.shipments.reduce((s, x) => s + x.amount, 0), order.total, 'package amounts add up');
  const mine = () => order.shipments.find((s) => s.shop_id === 1);
  await call(seller, `/seller/shipments/${mine().id}/status`, { status: 'confirmed' }, 400); // unpaid
  await call(customer, `/orders/${orderId}/pay/manual`, { sender: '01700000002', trxId: 'abc123xyz' });
  const payment = (await call(admin, '/admin/payments')).find((p) => p.order_id === orderId);
  await call(admin, `/admin/payments/${payment.id}`, { status: 'verified' });
  await call(admin, `/admin/payments/${payment.id}`, { status: 'verified' }, 404);

  // Fulfilment
  for (const [token, shopId] of [[seller, 1], [seller2, 2]]) {
    const id = order.shipments.find((s) => s.shop_id === shopId).id;
    await call(token, `/seller/shipments/${id}/status`, { status: 'ready_to_ship' }, 400); // no skipping
    for (const status of ['confirmed', 'packed', 'ready_to_ship']) await call(token, `/seller/shipments/${id}/status`, { status });
    for (const status of ['picked_up', 'in_transit', 'out_for_delivery', 'delivered']) await call(rider, `/rider/shipments/${id}/status`, { status });
  }
  order = await call(customer, `/orders/${orderId}`);
  assert.equal(order.status, 'delivered');
  await call(customer, `/orders/${orderId}/cancel`, { reason: 'late' }, 400);

  // Review, question, return
  const item = mine().items[0];
  await call(customer, `/items/${item.id}/review`, { rating: 5, comment: 'Good', photos: [url] });
  await call(customer, `/items/${item.id}/review`, { rating: 1 }, 409);
  await call(customer, `/products/${productId}/questions`, { question: 'Is it bright?' });
  const question = (await call(seller, '/seller/summary')).questions.find((x) => x.title === 'Test Lamp');
  await call(seller, `/seller/questions/${question.id}`, { answer: 'Yes' });
  await call(customer, `/items/${item.id}/return`, { reason: 'Arrived damaged' });
  const ret = (await call(admin, '/admin/returns'))[0];
  await call(admin, `/admin/returns/${ret.id}`, { status: 'approved' });
  await call(admin, `/admin/returns/${ret.id}`, { status: 'refunded' });
  assert.equal((await call(null, `/products/${productId}`)).variants[0].stock, 3, 'restocked');

  // COD: exact cash required; cancel restores stock
  await call(customer, '/cart', { variantId, qty: 1 });
  const cod = await call(customer, '/orders', { paymentMethod: 'cod' });
  let codOrder = await call(customer, `/orders/${cod.id}`);
  const sid = codOrder.shipments[0].id;
  for (const status of ['confirmed', 'packed', 'ready_to_ship']) await call(seller, `/seller/shipments/${sid}/status`, { status });
  for (const status of ['picked_up', 'in_transit', 'out_for_delivery']) await call(rider, `/rider/shipments/${sid}/status`, { status });
  await call(rider, `/rider/shipments/${sid}/status`, { status: 'delivered', codCollected: 1 }, 400);
  await call(rider, `/rider/shipments/${sid}/status`, { status: 'delivered', codCollected: codOrder.total });
  assert.equal((await call(customer, `/orders/${cod.id}`)).payment_status, 'paid');
  await call(admin, `/admin/shipments/${sid}`, { remitted: true });

  await call(customer, '/cart', { variantId, qty: 2 });
  const cancel = await call(customer, '/orders', { paymentMethod: 'cod' });
  await call(customer, `/orders/${cancel.id}/cancel`, { reason: 'Changed my mind' });
  assert.equal((await call(null, `/products/${productId}`)).variants[0].stock, 2);

  // Card sandbox
  await call(customer, '/cart', { variantId, qty: 1 });
  const card = await call(customer, '/orders', { paymentMethod: 'card' });
  const ref = card.redirect.split('/').pop();
  await call(customer, `/orders/${card.id}/pay/mock`, { ref, success: true });
  assert.equal((await call(customer, `/orders/${card.id}`)).payment_status, 'paid');

  // Payouts
  const { money } = await call(seller, '/seller/summary');
  assert.ok(money.available > 100, `available ${money.available}`);
  await call(seller, '/seller/payouts', { amount: 100 }, 400); // no payout account yet
  await call(seller, '/seller/shop', { name: 'Dhaka Tech Hub', payout_method: 'bKash', payout_account: 'demo' }, 200, 'PUT');
  await call(seller, '/seller/payouts', { amount: money.available + 1 }, 400);
  await call(seller, '/seller/payouts', { amount: 100 });
  const payout = (await call(admin, '/admin/payouts'))[0];
  await call(admin, `/admin/payouts/${payout.id}`, { status: 'paid', reference: 'TEST1' });

  // Admin configuration
  await call(admin, '/admin/categories', { name: 'Books', icon: '📚', commission_rate: 5 });
  await call(admin, '/admin/commission', { rate: 8 });
  await call(admin, '/admin/vouchers', { code: 'NEW50', type: 'fixed', value: 50 });
  await call(admin, '/admin/banners', { title: 'Hello', link: 'javascript:alert(1)' }, 400);
  const flash = await call(admin, '/admin/flash', { title: 'Night', starts_at: new Date().toISOString(), ends_at: new Date(Date.now() + 3600e3).toISOString() });
  await call(admin, `/admin/flash/${flash.id}/items`, { product_id: productId, discount_pct: 50 });
  assert.equal((await call(null, `/products/${productId}`)).variants[0].sale_price, 350);
  await call(admin, '/admin/riders', { name: 'Rider Two', phone: '01800000000', password: 'password123' });
  for (const p of ['/admin/summary', '/admin/orders', '/admin/shops', '/admin/users', '/admin/catalog', '/admin/products']) await call(admin, p);

  // Sign-up, OTP, social, blocking
  const fresh = await call(null, '/auth/register', { name: 'New Person', phone: '+8801911111111', password: 'password123' });
  const otp = await call(null, '/auth/otp/request', { phone: '01922222222' });
  await call(null, '/auth/otp/verify', { phone: '01922222222', code: otp.demoCode });
  await call(null, '/auth/social', { provider: 'google' });
  await call(admin, `/admin/users/${fresh.user.id}`, { status: 'blocked' });
  await call(fresh.token, '/auth/me', null, 401);

  // Moderators can edit storefront content, but not owner operations or approvals.
  const moderator = await call(null, '/auth/register', {
    name: 'Content Moderator', email: 'moderator@nexora.test', password: 'password123',
  });
  await call(admin, `/admin/moderators/${moderator.user.id}`, { enabled: true });
  assert.equal((await call(moderator.token, '/auth/me')).role, 'moderator');
  await call(moderator.token, '/moderator/content');
  await call(moderator.token, '/admin/summary', null, 403);
  await call(moderator.token, '/admin/users', null, 403);
  await call(moderator.token, '/admin/catalog', null, 403);
  await call(admin, `/admin/moderators/${moderator.user.id}`, { enabled: false });
  await call(moderator.token, '/moderator/content', null, 401);
  await call(admin, `/admin/moderators/${moderator.user.id}`, { enabled: true });
  const activeModerator = await login('moderator@nexora.test', 'password123');

  const pendingProduct = await call(seller, '/seller/products', {
    ...product, title: 'Pending Listing',
  });
  await call(activeModerator, `/moderator/products/${pendingProduct.id}`, {
    title: 'Edited Pending Listing', brand: 'Editor', description: 'Updated copy',
    category_id: 3, active: true, status: 'approved', images: [url], price: 1, stock: 0,
  });
  const pending = (await call(admin, '/admin/products')).find((p) => p.id === pendingProduct.id);
  assert.equal(pending.status, 'pending', 'moderator cannot approve a product');
  assert.equal(pending.title, 'Edited Pending Listing');
  assert.equal(pending.image, url);
  assert.equal(pending.price, 700, 'moderator cannot change price or stock');
  await call(activeModerator, '/moderator/categories', {
    id: 1, name: 'Updated Electronics', icon: '📱', active: true, commission_rate: 0,
  });
  assert.equal((await call(admin, '/admin/catalog')).categories.find((c) => c.id === 1).commission_rate, 6);
  await call(activeModerator, '/moderator/banners', { title: 'Unsafe', link: 'javascript:alert(1)' }, 400);
  await call(activeModerator, '/moderator/banners', { title: 'Store banner', subtitle: 'Welcome', link: '#/search' });
  assert.ok((await call(null, '/home')).banners.some((b) => b.title === 'Store banner'));
  const banner = (await call(activeModerator, '/moderator/content')).banners.find((b) => b.title === 'Store banner');
  await call(activeModerator, `/moderator/banners/${banner.id}`, null, 200, 'DELETE');
  assert.ok(!(await call(null, '/home')).banners.some((b) => b.title === 'Store banner'));

  // Ownership transfer requires reauthentication, invalidates both sessions, and restores roles.
  const nextOwner = await call(null, '/auth/register', {
    name: 'Next Owner', email: 'next-owner@nexora.test', password: 'password123',
  });
  await call(admin, `/admin/moderators/${nextOwner.user.id}`, { enabled: true });
  await call(admin, '/admin/ownership', { email: 'next-owner@nexora.test', password: 'wrong-password' }, 401);
  await call(admin, '/admin/ownership', { email: 'next-owner@nexora.test', password: 'Admin@123' });
  await call(admin, '/admin/summary', null, 401);
  const nextOwnerToken = await login('next-owner@nexora.test', 'password123');
  assert.equal((await call(nextOwnerToken, '/auth/me')).role, 'admin');
  assert.equal((await call(nextOwnerToken, '/admin/users')).filter((u) => u.role === 'admin').length, 1);
  await call(nextOwnerToken, '/admin/ownership', { email: 'admin@nexora.test', password: 'password123' });
  await call(nextOwnerToken, '/admin/summary', null, 401);
  const restoredOwner = await login('admin@nexora.test', 'Admin@123');
  assert.equal((await call(restoredOwner, '/auth/me')).role, 'admin');
  const restoredModerator = await login('next-owner@nexora.test', 'password123');
  assert.equal((await call(restoredModerator, '/auth/me')).role, 'moderator');
  await call(restoredModerator, '/moderator/content');
  await call(restoredModerator, '/admin/summary', null, 403);

  // Live mode bootstraps exactly the configured email as owner and creates no demo accounts.
  const liveDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexora-live-'));
  const livePort = port + 100;
  const liveServer = spawn(process.execPath, ['server/index.js'], {
    env: {
      ...process.env, DATA_DIR: liveDir, PORT: String(livePort), DEMO_MODE: 'false',
      ADMIN_EMAIL: 'owner@example.test', ADMIN_PASSWORD: 'owner-password-123',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  try {
    await new Promise((resolve, reject) => {
      liveServer.stdout.once('data', resolve);
      liveServer.once('error', reject);
      liveServer.once('exit', (code) => reject(new Error(`Live test server exited (${code})`)));
    });
    const liveBase = `http://localhost:${livePort}`;
    const liveCall = async (who, path_, body, expect = 200) => {
      const res = await fetch(`${liveBase}/api${path_}`, {
        method: body ? 'POST' : 'GET',
        headers: who ? { Authorization: `Bearer ${who}`, 'Content-Type': 'application/json' }
          : { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json();
      assert.equal(res.status, expect, `${path_}: ${res.status} ${data.error || ''}`);
      passed += 1;
      return data;
    };
    assert.equal((await liveCall(null, '/config')).demo, false);
    const liveOwner = await liveCall(null, '/auth/login', {
      identifier: 'owner@example.test', password: 'owner-password-123',
    });
    await liveCall(liveOwner.token, '/admin/summary');
    const visitor = await liveCall(null, '/auth/register', {
      name: 'Public Visitor', email: 'visitor@example.test', password: 'visitor-password-123',
    });
    assert.equal(visitor.user.role, 'customer');
    await liveCall(visitor.token, '/admin/summary', null, 403);
    await liveCall(null, '/auth/login', { identifier: 'admin@nexora.test', password: 'Admin@123' }, 401);
  } finally {
    liveServer.kill();
    fs.rmSync(liveDir, { recursive: true, force: true });
  }

  assert.equal((await fetch(`${base}/..%2fserver%2fconfig.js`)).status, 404);

  console.log(`All checks passed (${passed} API calls).`);
} finally {
  server.kill();
  fs.rmSync(dir, { recursive: true, force: true });
}
