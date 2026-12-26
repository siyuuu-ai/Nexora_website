// Public storefront + image upload.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { all, get, run } from '../db.js';
import { config } from '../config.js';
import { route, fail, rateLimit } from '../http.js';
import { listProducts, activeFlash, flashPct, flashPrice } from '../services/catalog.js';
import { SHIPPING, enabledMethods } from '../services/orders.js';

route('GET', '/api/config', null, () => ({
  demo: config.demo, googleClientId: config.googleClientId, paymentMethods: enabledMethods(),
  wallets: config.wallets, shipping: SHIPPING, returnDays: config.returnDays,
}));

const categories = () => all('SELECT id,name,icon FROM categories WHERE active=1 ORDER BY sort,id');
route('GET', '/api/categories', null, categories);

route('GET', '/api/home', null, () => {
  const flash = activeFlash();
  return {
    banners: all('SELECT * FROM banners WHERE active=1 ORDER BY sort,id'),
    categories: categories(),
    flash: flash && { ...flash, items: listProducts({ flash: 1, limit: 12 }).items },
    trending: listProducts({ sort: 'trending', limit: 8 }).items,
    recommended: listProducts({ sort: 'rating', limit: 12 }).items,
  };
});

route('GET', '/api/products', null, ({ query }) => ({
  ...listProducts(query),
  brands: all(
    `SELECT DISTINCT brand FROM products WHERE status='approved' AND active=1 AND brand!=''
     ${query.category ? 'AND category_id=?' : ''} ORDER BY brand`,
    ...(query.category ? [Number(query.category)] : [])).map((r) => r.brand),
}));

route('GET', '/api/products/:id', null, ({ params }) => {
  const p = get(
    `SELECT p.*, c.name category, s.name shop_name, s.description shop_description
     FROM products p JOIN categories c ON c.id=p.category_id JOIN shops s ON s.id=p.shop_id
     WHERE p.id=? AND p.status='approved' AND p.active=1 AND s.status='approved'`, Number(params.id))
    || fail(404, 'This product is not available');
  run('UPDATE products SET views=views+1 WHERE id=?', p.id);
  const pct = flashPct(p.id);
  return {
    ...p,
    flash_pct: pct,
    flash_ends: pct ? activeFlash()?.ends_at : null,
    images: all('SELECT url FROM product_images WHERE product_id=? ORDER BY sort,id', p.id).map((i) => i.url),
    variants: all('SELECT id,size,color,pack,price,compare_price,stock FROM variants WHERE product_id=? AND active=1', p.id)
      .map((v) => ({ ...v, sale_price: flashPrice(v.price, pct) })),
    seller: get(
      `SELECT ROUND(SUM(rating_avg*rating_count)/NULLIF(SUM(rating_count),0),1) rating, COUNT(*) products
       FROM products WHERE shop_id=? AND status='approved' AND active=1`, p.shop_id),
    reviews: all(
      `SELECT r.rating,r.comment,r.photos,r.created_at,u.name FROM reviews r JOIN users u ON u.id=r.user_id
       WHERE product_id=? ORDER BY r.id DESC LIMIT 30`, p.id)
      // Only a first name is shown publicly.
      .map((r) => ({ ...r, name: r.name.split(' ')[0], photos: JSON.parse(r.photos) })),
    questions: all('SELECT question,answer,created_at FROM questions WHERE product_id=? ORDER BY id DESC LIMIT 30', p.id),
    related: listProducts({ category: p.category_id, limit: 8 }).items.filter((x) => x.id !== p.id),
  };
});

route('POST', '/api/uploads', [], ({ user, body }) => {
  rateLimit(`upload:${user.id}`, 100, 3600_000);
  const m = String(body.data || '').match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) fail(400, 'Upload a JPG, PNG or WebP photo');
  const file = Buffer.from(m[2], 'base64');
  if (file.length > 2_000_000) fail(413, 'Photo must be under 2 MB');
  const magic = { jpeg: 'ffd8ff', png: '89504e47', webp: '52494646' }[m[1]];
  if (!file.toString('hex', 0, 4).startsWith(magic)) fail(400, 'That file is not a valid image');
  const name = `${crypto.randomBytes(12).toString('hex')}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
  fs.writeFileSync(path.join(config.dataDir, 'uploads', name), file);
  return { url: `/uploads/${name}` };
});
