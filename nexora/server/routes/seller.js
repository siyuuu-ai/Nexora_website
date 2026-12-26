import { all, get, run, insert, tx, now } from '../db.js';
import { route, fail, str, int, oneOf, imageUrl } from '../http.js';
import { earnings, setShipmentStatus } from '../services/orders.js';

const SELLER = ['seller'];
const myShop = (user) => get('SELECT * FROM shops WHERE user_id=?', user.id) || fail(404, 'Shop not found');
const approvedShop = (user) => {
  const shop = myShop(user);
  if (shop.status !== 'approved') fail(403, `Your shop is ${shop.status}. An admin must approve it first.`);
  return shop;
};

route('GET', '/api/seller/summary', SELLER, ({ user }) => {
  const shop = myShop(user);
  return {
    shop,
    money: earnings(shop.id),
    orders: all('SELECT status, COUNT(*) n FROM shipments WHERE shop_id=? GROUP BY status', shop.id),
    lowStock: all(
      `SELECT p.id,p.title,v.stock,v.color,v.size,v.pack FROM variants v JOIN products p ON p.id=v.product_id
       WHERE p.shop_id=? AND v.active=1 AND v.stock<=5 LIMIT 20`, shop.id),
    questions: all(
      `SELECT q.id,q.question,p.title FROM questions q JOIN products p ON p.id=q.product_id
       WHERE p.shop_id=? AND q.answer IS NULL ORDER BY q.id`, shop.id),
    payouts: all('SELECT * FROM payouts WHERE shop_id=? ORDER BY id DESC', shop.id),
  };
});

route('PUT', '/api/seller/shop', SELLER, ({ user, body }) => {
  const shop = myShop(user);
  run('UPDATE shops SET name=?,description=?,address=?,phone=?,logo=?,payout_method=?,payout_account=? WHERE id=?',
    str(body.name, 'Shop name', { min: 2, max: 60 }), str(body.description, 'Description', { optional: true, max: 500 }),
    str(body.address, 'Address', { optional: true }), str(body.phone, 'Phone', { optional: true, max: 20 }),
    body.logo ? imageUrl(body.logo) : null,
    str(body.payout_method, 'Payout method', { optional: true, max: 30 }),
    str(body.payout_account, 'Payout account', { optional: true, max: 80 }), shop.id);
  if (shop.status === 'rejected') run("UPDATE shops SET status='pending' WHERE id=?", shop.id);
});

const withChildren = (p) => ({
  ...p,
  images: all('SELECT url FROM product_images WHERE product_id=? ORDER BY sort,id', p.id).map((i) => i.url),
  variants: all('SELECT id,size,color,pack,price,compare_price,stock FROM variants WHERE product_id=? AND active=1', p.id),
});
route('GET', '/api/seller/products', SELLER, ({ user }) =>
  all('SELECT * FROM products WHERE shop_id=? ORDER BY id DESC', myShop(user).id).map(withChildren));

function saveProduct(shop, body, existing) {
  const row = {
    title: str(body.title, 'Title', { min: 3, max: 140 }),
    brand: str(body.brand, 'Brand', { optional: true, max: 40 }),
    description: str(body.description, 'Description', { optional: true, max: 4000 }),
    category_id: int(body.category_id, 'Category', { min: 1 }),
    active: body.active === false ? 0 : 1,
  };
  get('SELECT 1 FROM categories WHERE id=? AND active=1', row.category_id) || fail(400, 'Choose a category');
  const images = (Array.isArray(body.images) ? body.images : []).slice(0, 6).map(imageUrl);
  if (!images.length) fail(400, 'Add at least one photo');
  if (!Array.isArray(body.variants) || !body.variants.length || body.variants.length > 40) fail(400, 'Add 1 to 40 variants');
  const variants = body.variants.map((v) => ({
    id: v.id ? Number(v.id) : null,
    size: str(v.size, 'Size', { optional: true, max: 30 }),
    color: str(v.color, 'Color', { optional: true, max: 30 }),
    pack: str(v.pack, 'Pack', { optional: true, max: 30 }),
    price: int(v.price, 'Price', { min: 1 }),
    compare_price: int(v.compare_price, 'Regular price', { optional: true }),
    stock: int(v.stock, 'Stock', { max: 100000 }),
  }));

  return tx(() => {
    let id = existing?.id;
    if (!existing) {
      id = insert('products', { ...row, shop_id: shop.id, created_at: now() });
    } else {
      // Changes to what shoppers see need re-approval; price and stock changes do not.
      const oldImages = all('SELECT url FROM product_images WHERE product_id=? ORDER BY sort,id', id).map((i) => i.url);
      const contentChanged = ['title', 'brand', 'description', 'category_id'].some((k) => row[k] !== existing[k])
        || JSON.stringify(oldImages) !== JSON.stringify(images);
      run('UPDATE products SET title=?,brand=?,description=?,category_id=?,active=?,status=? WHERE id=?',
        row.title, row.brand, row.description, row.category_id, row.active, contentChanged ? 'pending' : existing.status, id);
      run('DELETE FROM product_images WHERE product_id=?', id);
      run('UPDATE variants SET active=0 WHERE product_id=?', id);
    }
    images.forEach((url, sort) => insert('product_images', { product_id: id, url, sort }));
    for (const v of variants) {
      const { id: variantId, ...data } = v;
      if (variantId) {
        const done = run('UPDATE variants SET size=?,color=?,pack=?,price=?,compare_price=?,stock=?,active=1 WHERE id=? AND product_id=?',
          data.size, data.color, data.pack, data.price, data.compare_price, data.stock, variantId, id);
        if (!done.changes) fail(400, 'Unknown variant');
      } else insert('variants', { product_id: id, ...data });
    }
    return { id };
  });
}
route('POST', '/api/seller/products', SELLER, ({ user, body }) => saveProduct(approvedShop(user), body));
route('PUT', '/api/seller/products/:id', SELLER, ({ user, body, params }) => {
  const shop = approvedShop(user);
  const product = get('SELECT * FROM products WHERE id=? AND shop_id=?', Number(params.id), shop.id) || fail(404, 'Product not found');
  return saveProduct(shop, body, product);
});

route('GET', '/api/seller/orders', SELLER, ({ user }) => all(
  `SELECT sh.id, sh.order_id, sh.status, sh.updated_at, o.payment_method, o.payment_status, o.created_at, o.address
   FROM shipments sh JOIN orders o ON o.id=sh.order_id WHERE sh.shop_id=? ORDER BY sh.id DESC LIMIT 100`, myShop(user).id)
  .map((s) => {
    const a = JSON.parse(s.address);
    return {
      ...s, address: undefined, ship_to: `${a.area ? `${a.area}, ` : ''}${a.district}`,
      items: all('SELECT title,variant_label,qty,price,image FROM order_items WHERE shipment_id=?', s.id),
    };
  }));

const NEXT = { pending: 'confirmed', confirmed: 'packed', packed: 'ready_to_ship' };
route('POST', '/api/seller/shipments/:id/status', SELLER, ({ user, params, body }) => {
  const shop = approvedShop(user);
  const s = get(`SELECT sh.*, o.payment_method, o.payment_status FROM shipments sh JOIN orders o ON o.id=sh.order_id
                 WHERE sh.id=? AND sh.shop_id=?`, Number(params.id), shop.id) || fail(404, 'Order not found');
  const status = oneOf(body.status, Object.values(NEXT), 'status');
  if (NEXT[s.status] !== status) fail(400, `An order that is ${s.status} cannot move to ${status}`);
  if (s.payment_method !== 'cod' && s.payment_status !== 'paid') fail(400, 'Payment is not verified yet. Do not ship this order.');
  tx(() => {
    setShipmentStatus(s, status, null);
    if (status === 'ready_to_ship' && !s.rider_id) {
      // Auto-assign the least busy rider. Admin can reassign.
      const rider = get(
        `SELECT u.id FROM users u LEFT JOIN shipments sh ON sh.rider_id=u.id AND sh.status NOT IN ('delivered','cancelled')
         WHERE u.role='rider' AND u.status='active' GROUP BY u.id ORDER BY COUNT(sh.id), u.id LIMIT 1`);
      if (rider) run('UPDATE shipments SET rider_id=? WHERE id=?', rider.id, s.id);
    }
  });
});

route('POST', '/api/seller/questions/:id', SELLER, ({ user, params, body }) => {
  const done = run('UPDATE questions SET answer=? WHERE id=? AND product_id IN (SELECT id FROM products WHERE shop_id=?)',
    str(body.answer, 'Answer', { max: 500 }), Number(params.id), approvedShop(user).id);
  if (!done.changes) fail(404, 'Question not found');
});

route('POST', '/api/seller/payouts', SELLER, ({ user, body }) => {
  const shop = approvedShop(user);
  if (!shop.payout_method || !shop.payout_account) fail(400, 'Add your payout method and account in Shop settings first');
  const amount = int(body.amount, 'Amount', { min: 100 });
  tx(() => {
    if (amount > earnings(shop.id).available) fail(400, 'Amount is more than your available balance');
    insert('payouts', { shop_id: shop.id, amount, created_at: now() });
  });
});
