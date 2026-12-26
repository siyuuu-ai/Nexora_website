import { all, get, run, insert, tx } from '../db.js';
import { route, fail, str, int, imageUrl } from '../http.js';

const CONTENT = ['admin', 'moderator'];
const changed = (result) => { if (!result.changes) fail(404, 'Not found'); };

route('GET', '/api/moderator/content', CONTENT, () => ({
  products: all(
    `SELECT p.id,p.title,p.brand,p.description,p.category_id,p.active,p.status,s.name shop_name,c.name category,
        (SELECT url FROM product_images WHERE product_id=p.id ORDER BY sort,id LIMIT 1) image
     FROM products p JOIN shops s ON s.id=p.shop_id JOIN categories c ON c.id=p.category_id
     ORDER BY p.id DESC LIMIT 300`),
  categories: all('SELECT id,name,icon,active FROM categories ORDER BY sort,id'),
  banners: all('SELECT id,title,subtitle,image,link FROM banners ORDER BY sort,id'),
}));

route('POST', '/api/moderator/products/:id', CONTENT, ({ params, body }) => {
  const id = Number(params.id);
  get('SELECT 1 FROM products WHERE id=?', id) || fail(404, 'Product not found');
  const title = str(body.title, 'Title', { min: 3, max: 140 });
  const brand = str(body.brand, 'Brand', { optional: true, max: 40 });
  const description = str(body.description, 'Description', { optional: true, max: 4000 });
  const categoryId = int(body.category_id, 'Category', { min: 1 });
  get('SELECT 1 FROM categories WHERE id=? AND active=1', categoryId) || fail(400, 'Choose an active category');
  if (typeof body.active !== 'boolean') fail(400, 'Choose whether the product is visible');
  const images = body.images === undefined ? null
    : Array.isArray(body.images) && body.images.length > 0 && body.images.length <= 6
      ? body.images.map(imageUrl) : fail(400, 'Add 1 to 6 product photos');
  tx(() => {
    changed(run(
      'UPDATE products SET title=?,brand=?,description=?,category_id=?,active=? WHERE id=?',
      title, brand, description, categoryId, body.active ? 1 : 0, id,
    ));
    if (images) {
      run('DELETE FROM product_images WHERE product_id=?', id);
      images.forEach((url, sort) => insert('product_images', { product_id: id, url, sort }));
    }
  });
});

route('POST', '/api/moderator/categories', CONTENT, ({ body }) => {
  const name = str(body.name, 'Name', { max: 40 });
  const icon = str(body.icon, 'Icon', { optional: true, max: 8 }) || '🛍️';
  if (typeof body.active !== 'boolean') fail(400, 'Choose whether the category is visible');
  if (body.id) {
    changed(run('UPDATE categories SET name=?,icon=?,active=? WHERE id=?', name, icon, body.active ? 1 : 0, int(body.id, 'Category', { min: 1 })));
    return;
  }
  run('INSERT INTO categories (name,icon,active,sort) VALUES (?,?,?,99)', name, icon, body.active ? 1 : 0);
});

const bannerLink = (value) => {
  const link = str(value, 'Link', { optional: true, max: 200 });
  if (link && !link.startsWith('#/')) fail(400, 'Link must start with #/');
  return link;
};
route('POST', '/api/moderator/banners', CONTENT, ({ body }) => {
  insert('banners', {
    title: str(body.title, 'Title', { max: 60 }),
    subtitle: str(body.subtitle, 'Subtitle', { optional: true, max: 100 }),
    image: body.image ? imageUrl(body.image) : null,
    link: bannerLink(body.link),
  });
});
route('PUT', '/api/moderator/banners/:id', CONTENT, ({ params, body }) => {
  const current = get('SELECT * FROM banners WHERE id=?', int(params.id, 'Banner', { min: 1 })) || fail(404, 'Banner not found');
  const image = body.image === undefined ? current.image : body.image ? imageUrl(body.image) : null;
  changed(run('UPDATE banners SET title=?,subtitle=?,image=?,link=? WHERE id=?',
    str(body.title, 'Title', { max: 60 }), str(body.subtitle, 'Subtitle', { optional: true, max: 100 }),
    image, bannerLink(body.link), current.id));
});
route('DELETE', '/api/moderator/banners/:id', CONTENT, ({ params }) =>
  changed(run('DELETE FROM banners WHERE id=?', int(params.id, 'Banner', { min: 1 }))));
