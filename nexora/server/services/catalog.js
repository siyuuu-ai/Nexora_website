// Product queries. Flash-sale pricing is always computed here, on the server.
import { all, get, now } from '../db.js';

export const flashPrice = (price, pct) => Math.round((price * (100 - (pct || 0))) / 100);

export const activeFlash = () => get(
  `SELECT * FROM flash_sales WHERE active=1 AND starts_at<=? AND ends_at>? ORDER BY ends_at LIMIT 1`, now(), now());

export function flashPct(productId) {
  return get(
    `SELECT MAX(fi.discount_pct) pct FROM flash_items fi JOIN flash_sales f ON f.id=fi.flash_id
     WHERE fi.product_id=? AND f.active=1 AND f.starts_at<=? AND f.ends_at>?`, productId, now(), now())?.pct || 0;
}

const SORTS = {
  popular: 'sold DESC, views DESC',
  trending: '(views + sold * 5) DESC',
  newest: 'created_at DESC',
  price_asc: 'price ASC',
  price_desc: 'price DESC',
  rating: 'rating_avg DESC, rating_count DESC',
};

export function listProducts(f = {}) {
  const where = ["p.status='approved'", 'p.active=1', "s.status='approved'", 'c.active=1'];
  const args = [now(), now()];
  const words = String(f.q || '').trim().slice(0, 80).split(/\s+/).filter(Boolean).slice(0, 6);
  for (const w of words) {
    where.push('(p.title LIKE ? OR p.brand LIKE ? OR c.name LIKE ?)');
    args.push(`%${w}%`, `%${w}%`, `%${w}%`);
  }
  if (f.category) { where.push('p.category_id=?'); args.push(Number(f.category)); }
  if (f.brand) { where.push('p.brand=?'); args.push(String(f.brand)); }
  if (f.shop) { where.push('p.shop_id=?'); args.push(Number(f.shop)); }
  if (f.rating) { where.push('p.rating_avg>=?'); args.push(Number(f.rating)); }
  if (f.flash) where.push('fl.pct IS NOT NULL');

  const outer = [];
  if (f.min) { outer.push('price>=?'); args.push(Number(f.min)); }
  if (f.max) { outer.push('price<=?'); args.push(Number(f.max)); }

  const sql = `
    WITH fl AS (SELECT fi.product_id, MAX(fi.discount_pct) pct FROM flash_items fi
                JOIN flash_sales f ON f.id=fi.flash_id
                WHERE f.active=1 AND f.starts_at<=? AND f.ends_at>? GROUP BY fi.product_id),
    listing AS (
      SELECT p.id, p.title, p.brand, p.sold, p.views, p.rating_avg, p.rating_count, p.created_at,
             CAST(ROUND(MIN(v.price) * (100 - COALESCE(fl.pct,0)) / 100.0) AS INTEGER) price,
             MAX(v.compare_price) compare_price, MIN(v.price) base_price, SUM(v.stock) stock, fl.pct flash_pct,
             (SELECT url FROM product_images i WHERE i.product_id=p.id ORDER BY sort, id LIMIT 1) image
      FROM products p
      JOIN shops s ON s.id=p.shop_id JOIN categories c ON c.id=p.category_id
      JOIN variants v ON v.product_id=p.id AND v.active=1
      LEFT JOIN fl ON fl.product_id=p.id
      WHERE ${where.join(' AND ')}
      GROUP BY p.id)
    SELECT *, COUNT(*) OVER () total FROM listing
    ${outer.length ? `WHERE ${outer.join(' AND ')}` : ''}
    ORDER BY ${Object.hasOwn(SORTS, f.sort) ? SORTS[f.sort] : SORTS.popular}, id DESC LIMIT ? OFFSET ?`;
  const limit = Math.min(Number(f.limit) || 20, 60);
  const page = Math.max(Number(f.page) || 1, 1);
  const rows = all(sql, ...args, limit, (page - 1) * limit);
  return { items: rows.map(({ total, ...r }) => r), total: rows[0]?.total || 0, page, limit };
}
