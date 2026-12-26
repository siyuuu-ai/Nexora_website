import { all, get, run, insert, tx, now } from './db.js';
import { config } from './config.js';
import { hashPassword } from './auth.js';
import { placeOrder, addEvent } from './services/orders.js';

const CATEGORIES = [
  ['Electronics', '📱', 6], ['Fashion', '👕', 12], ['Home & Living', '🏠', 10], ['Groceries', '🛒', 4],
  ['Beauty', '💄', 12], ['Sports', '🏏', 8],
];

const day = 864e5;
const ago = (d) => new Date(Date.now() - d * day).toISOString();
const art = (hue, emoji, view) => `/img/${hue}-${emoji.codePointAt(0).toString(16)}-${view}.svg`;

export function seedIfEmpty() {
  if (!config.demo && get("SELECT 1 FROM users WHERE email='admin@nexora.test'")) {
    throw new Error('This database contains demo accounts. Use a new, empty DATA_DIR for the live shop.');
  }
  if (get('SELECT 1 FROM categories LIMIT 1')) {
    ensureOwner();
    return;
  }
  tx(() => {
    insert('settings', { key: 'commission_rate', value: '10' });
    CATEGORIES.forEach(([name, icon, rate], i) => insert('categories', { name, icon, commission_rate: rate, sort: i }));
    if (!config.demo) {
      if (!config.adminEmail || (config.adminPassword || '').length < 10) {
        throw new Error('Live mode: set ADMIN_EMAIL and ADMIN_PASSWORD (10+ characters) for the first start.');
      }
      insert('users', { name: 'Admin', email: config.adminEmail.toLowerCase(), password_hash: hashPassword(config.adminPassword), role: 'admin', created_at: now() });
    }
  });
  if (config.demo) seedDemo();
  ensureOwner();
}

function ensureOwner() {
  const admins = all("SELECT id FROM users WHERE role='admin' ORDER BY id");
  const owner = get('SELECT * FROM store_owner WHERE singleton=1');
  if (owner) {
    if (admins.length !== 1 || admins[0].id !== owner.user_id) {
      throw new Error('Owner record does not match the admin account. Check the store database.');
    }
    return;
  }
  if (admins.length > 1) throw new Error('Multiple owner accounts found. Resolve the store owner before startup.');
  if (admins.length === 1) {
    insert('store_owner', { singleton: 1, user_id: admins[0].id, previous_role: 'customer', previous_is_moderator: 0 });
  }
}

function seedDemo() {
  const user = (name, email, phone, password, role = 'customer') =>
    insert('users', { name, email, phone, password_hash: hashPassword(password), role, created_at: ago(60) });

  user('NEXORA Admin', 'admin@nexora.test', '01700000001', 'Admin@123', 'admin');
  const customer = user('Demo Customer', 'customer@nexora.test', '01700000002', 'Customer@123');
  const seller1 = user('Demo Seller', 'seller@nexora.test', '01700000003', 'Seller@123', 'seller');
  const seller2 = user('Second Seller', 'seller2@nexora.test', '01700000004', 'Seller@123', 'seller');
  const rider = user('Demo Rider', 'rider@nexora.test', '01700000005', 'Rider@123', 'rider');
  const pendingSeller = user('New Seller', 'newseller@nexora.test', '01700000006', 'Seller@123', 'seller');

  const shop = (userId, name, description, status = 'approved') => insert('shops', {
    user_id: userId, name, description, status, address: 'Dhaka', phone: '01700000000', created_at: ago(60),
  });
  const shops = [
    shop(seller1, 'Dhaka Tech Hub', 'Gadgets and home appliances (demo shop)'),
    shop(seller2, 'Bazaar Bondhu', 'Fashion and daily essentials (demo shop)'),
  ];
  shop(pendingSeller, 'Fresh Corner', 'Waiting for approval (demo shop)', 'pending');

  // [shop, category, title, brand, emoji, hue, price, compare, variants[{color,size,pack,add}], sold, rating]
  const colors = (...c) => c.map((color) => ({ color }));
  const sizes = (...s) => s.map((size) => ({ size }));
  const packs = (...p) => p.map(([pack, add]) => ({ pack, add }));
  const PRODUCTS = [
    [0, 1, 'Wireless Earbuds with Charging Case', 'Sonique', '🎧', 250, 1490, 2200, colors('Black', 'White'), 320, 4.5],
    [0, 1, 'Smartphone 6.6" 128GB', 'Orbit', '📱', 215, 18990, 21500, colors('Midnight', 'Sky Blue'), 85, 4.3],
    [0, 1, 'Smart Watch Fitness Tracker', 'Orbit', '⌚', 190, 2450, 3200, colors('Black', 'Silver'), 210, 4.1],
    [0, 1, '20000mAh Fast Charge Power Bank', 'Voltix', '🔋', 140, 1850, 2400, colors('Black'), 410, 4.7],
    [0, 3, 'Electric Kettle 1.8L', 'HomeEase', '🫖', 20, 990, 1350, colors('Steel'), 150, 4.2],
    [0, 3, 'Rechargeable Table Fan', 'HomeEase', '🌀', 200, 3200, 3900, colors('White'), 95, 4.0],
    [1, 2, "Men's Cotton Panjabi", 'Deshi Thread', '👘', 160, 1290, 1800, sizes('M', 'L', 'XL'), 260, 4.6],
    [1, 2, "Women's Printed Salwar Kameez", 'Deshi Thread', '👗', 330, 1650, 2300, sizes('S', 'M', 'L'), 190, 4.4],
    [1, 2, 'Everyday Running Sneakers', 'Stride', '👟', 10, 2190, 2900, sizes('40', '41', '42', '43'), 130, 4.0],
    [1, 2, 'Canvas Backpack 25L', 'Stride', '🎒', 40, 950, 1400, colors('Olive', 'Navy'), 170, 4.3],
    [1, 4, 'Miniket Rice Premium', 'Gramer Gola', '🌾', 50, 420, 460, packs(['5 kg', 0], ['10 kg', 390], ['25 kg', 1500]), 900, 4.8],
    [1, 4, 'Pure Mustard Oil', 'Gramer Gola', '🫒', 70, 260, 300, packs(['1 L', 0], ['2 L', 240], ['5 L', 960]), 640, 4.6],
    [1, 4, 'Sylhet Black Tea', 'Gramer Gola', '🍵', 110, 210, 250, packs(['400 g', 0], ['1 kg', 280]), 520, 4.5],
    [1, 3, 'Cotton Bedsheet Set (King)', 'Nokshi', '🛏', 280, 1190, 1700, colors('Maroon', 'Teal'), 115, 4.2],
    [0, 3, 'Non-stick Cookware Set 5 pcs', 'HomeEase', '🍳', 0, 2750, 3600, colors('Granite'), 72, 4.4],
    [1, 5, 'Aloe Vera Face Wash', 'Lumi', '🧴', 100, 280, 350, packs(['100 ml', 0], ['2 x 100 ml', 240]), 230, 4.1],
    [1, 6, 'Kashmir Willow Cricket Bat', 'Boundary', '🏏', 30, 1550, 2100, sizes('Short Handle', 'Long Handle'), 64, 4.3],
    [0, 1, 'Portable Bluetooth Speaker', 'Sonique', '🔊', 265, 1350, 1900, colors('Black', 'Red'), 175, 4.2],
  ];
  const productIds = PRODUCTS.map(([s, c, title, brand, emoji, hue, price, compare, variants, sold, rating], i) => {
    const id = insert('products', {
      shop_id: shops[s], category_id: c, title, brand, status: 'approved', sold, views: sold * 4,
      rating_avg: rating, rating_count: Math.round(sold / 6), created_at: ago(40 - i),
      description: `${title} by ${brand}.\n\nThis is sample demo content. Replace it with your real product details, warranty terms and what is in the box.`,
    });
    [0, 1, 2].forEach((view) => insert('product_images', { product_id: id, url: art(hue, emoji, view), sort: view }));
    variants.forEach((v, n) => insert('variants', {
      product_id: id, color: v.color || '', size: v.size || '', pack: v.pack || '',
      price: price + (v.add || 0), compare_price: compare + (v.add || 0), stock: n === 1 && i === 2 ? 0 : 25 + n * 5,
    }));
    return id;
  });
  insert('products', { shop_id: shops[0], category_id: 1, title: 'USB-C Hub 7-in-1 (awaiting approval)', brand: 'Voltix', status: 'pending', created_at: now() });
  const pendingId = get('SELECT MAX(id) id FROM products').id;
  insert('product_images', { product_id: pendingId, url: art(230, '🔌', 0) });
  insert('variants', { product_id: pendingId, price: 2100, stock: 12 });

  [
    ['Welcome to NEXORA', 'Use code WELCOME10 on your first order', '🛍', 245, '#/search'],
    ['Deshi fashion week', 'Panjabi, salwar kameez and more', '👘', 170, '#/search?category=2'],
    ['Daily bazaar', 'Rice, oil and tea delivered home', '🛒', 40, '#/search?category=4'],
  ].forEach(([title, subtitle, emoji, hue, link], sort) => insert('banners', { title, subtitle, image: art(hue, emoji, 0), link, sort }));

  const flash = insert('flash_sales', { title: 'Flash Sale', starts_at: ago(0.1), ends_at: ago(-3) });
  [[0, 25], [3, 20], [6, 15], [11, 10], [8, 30]].forEach(([i, pct]) =>
    insert('flash_items', { flash_id: flash, product_id: productIds[i], discount_pct: pct }));

  insert('vouchers', { code: 'WELCOME10', type: 'percent', value: 10, min_spend: 500, max_discount: 300, per_user: 1 });
  insert('vouchers', { code: 'SAVE100', type: 'fixed', value: 100, min_spend: 1500, per_user: 3, usage_limit: 500 });
  insert('vouchers', { code: 'FREESHIP', type: 'shipping', value: 0, min_spend: 1000, per_user: 5 });

  const address = insert('addresses', {
    user_id: customer, label: 'Home', name: 'Demo Customer', phone: '01700000002',
    line1: 'House 1, Road 2 (sample address)', area: 'Dhanmondi', district: 'Dhaka', is_default: 1,
  });

  // Sample orders at different stages, placed through the same code real orders use.
  const FLOW = ['confirmed', 'packed', 'ready_to_ship', 'picked_up', 'in_transit', 'out_for_delivery', 'delivered'];
  [['delivered', 15, 0], ['delivered', 2, 9], ['out_for_delivery', 1, 3], ['ready_to_ship', 1, 6], ['pending', 0, 12]]
    .forEach(([target, age, productIndex]) => {
      const variant = get('SELECT id FROM variants WHERE product_id=? AND stock>0', productIds[productIndex]);
      insert('cart_items', { user_id: customer, variant_id: variant.id, qty: 1 });
      const orderId = placeOrder(customer, { addressId: address, shippingMethod: 'standard', paymentMethod: 'cod' });
      const shipment = get('SELECT * FROM shipments WHERE order_id=?', orderId);
      const at = ago(age);
      run('UPDATE orders SET created_at=? WHERE id=?', ago(age + 1), orderId);
      run('UPDATE shipment_events SET created_at=? WHERE shipment_id=?', ago(age + 1), shipment.id);
      if (target === 'pending') return;
      FLOW.slice(0, FLOW.indexOf(target) + 1).forEach((status) => addEvent(shipment.id, status, null, at));
      const delivered = target === 'delivered';
      run('UPDATE shipments SET status=?, rider_id=?, delivered_at=?, cod_collected=? WHERE id=?',
        target, rider, delivered ? at : null, delivered ? shipment.amount : null, shipment.id);
      if (delivered) run("UPDATE orders SET payment_status='paid' WHERE id=?", orderId);
    });

  insert('reviews', { product_id: productIds[9], user_id: customer, rating: 5, comment: 'Sample review: good stitching and roomy.', photos: JSON.stringify([art(40, '🎒', 1)]), created_at: ago(1) });
  insert('questions', { product_id: productIds[0], user_id: customer, question: 'Sample question: does it have a warranty?', answer: 'Sample answer: yes, 6 months.', created_at: ago(3) });
}
