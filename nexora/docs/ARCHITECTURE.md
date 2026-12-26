# NEXORA STORE — tech stack and architecture

## Stack
| Layer | Choice | Why |
|---|---|---|
| Runtime | Node.js 22.13+ (built-in `http`) | No npm packages, no build step |
| Database | SQLite via `node:sqlite` | One file, transactions, easy to back up |
| Frontend | ES-module single-page app, hand-written CSS | Fast on phones; installable from the browser menu |
| Auth | scrypt password hashes, random bearer tokens (stored hashed) | |

## Staff roles

- The initial live owner is created from `ADMIN_EMAIL` and `ADMIN_PASSWORD` on first start.
- There is one owner at a time. Ownership transfer requires the current owner's password
  and an existing active account; both accounts are signed out. The former owner's prior
  customer, seller, or rider role is restored.
- Moderators are stored separately from account roles, so existing account permissions
  can be restored when moderator access is removed. Moderators can edit product listing
  content and photos, categories, and home banners.
- Owner-only operations include approvals, promotions, orders, payments, payouts, user
  management, and staff-role changes. Moderator restrictions are enforced by the API,
  not only by the UI.

## Layout
    server/index.js        HTTP server, static files, gateway callbacks
    server/http.js         router, role checks, validation, rate limit
    server/auth.js         passwords, sessions, Google token check
    server/schema.sql      database schema
    server/db.js           data layer
    server/seed.js         categories and demo data
    server/services/       catalog pricing, order lifecycle, payments
    server/routes/         auth, shop, customer, seller, rider, admin, moderator
    public/js/             app router, UI helpers, one view file per area

## Data model
users → shops → products → variants, product_images
users → moderators; store_owner → current owner and their restored role
users → addresses, cart_items, wishlist, orders
orders → shipments (one per shop) → order_items, shipment_events
orders → payments;  order_items → returns, reviews
vouchers, flash_sales → flash_items, banners, categories, payouts, settings

## Order rules
- Package: pending → confirmed → packed → ready_to_ship (seller) → picked_up → in_transit → out_for_delivery → delivered (rider).
- The order shows the least advanced package as Pending, Confirmed, Packed, Shipped or Delivered.
- Prices, discounts, shipping and stock are decided on the server inside one transaction.
- Prepaid orders cannot be confirmed until payment is verified. Unsubmitted payments expire after 24 h and stock is released.
- A customer can cancel before pickup; returns can be requested for 7 days after delivery.
- Seller balance = delivered sales − commission, released after the return window. Vouchers are paid for by the platform.

## API (all under /api, JSON)
| Area | Routes |
|---|---|
| Auth | POST auth/register, login, otp/request, otp/verify, social, logout; GET auth/me; PUT auth/profile |
| Shop | GET config, categories, home, products, products/:id; POST uploads |
| Customer | addresses, wishlist, cart, quote, vouchers, orders, orders/:id/(cancel, pay/*), items/:id/(return, review), products/:id/questions |
| Seller | seller/summary, shop, products, orders, shipments/:id/status, questions/:id, payouts |
| Rider | rider/shipments, rider/shipments/:id/status |
| Owner | admin/summary, shops, products, users, moderators, ownership, riders, orders, shipments, payments, returns, payouts, catalog, commission, categories, banners, vouchers, flash |
| Moderator | GET moderator/content; POST products/:id, categories, banners; PUT/DELETE banners |
