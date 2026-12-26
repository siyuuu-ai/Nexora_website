# Nexora Store

A mobile-friendly, multi-vendor commerce platform built for Bangladesh. Nexora brings
customers, sellers, delivery riders, and administrators together in one web app.

## What’s inside

- **Customer storefront:** browse products, manage a cart and wishlist, place orders, and
  track deliveries.
- **Seller workspace:** manage a shop and products, process orders, and follow sales and
  payout activity.
- **Delivery workflow:** riders can view assigned shipments and update delivery progress.
- **Owner controls:** review shops and products, manage users and orders, configure
  promotions and commissions, verify payments, appoint moderators, and transfer ownership.
- **Moderator access:** edit product content and photos, categories, and home banners.
  Moderators cannot approve listings, manage promotions, handle money, or change roles.
- **Bangladesh-ready checkout:** supports wallet and bank transfer workflows, with optional
  SSLCommerz card checkout.
- **Installable web app:** responsive interface with a web app manifest for supported
  browsers.

## Technology

| Area | Technology |
|---|---|
| Runtime | Node.js 22.13+ |
| Server | Node.js built-in HTTP modules |
| Database | SQLite via `node:sqlite` |
| Frontend | JavaScript ES modules, HTML, and CSS |

No third-party npm packages or build step are required.

## Run locally

Install [Node.js 22.13 or newer](https://nodejs.org/), clone this repository, then run:

```sh
cd nexora
npm start
```

Open [http://localhost:3000](http://localhost:3000). On first run, Nexora creates its local
database and sample data automatically in demo mode.

### Demo accounts

| Role | Email | Password |
|---|---|---|
| Admin | `admin@nexora.test` | `Admin@123` |
| Customer | `customer@nexora.test` | `Customer@123` |
| Seller | `seller@nexora.test` | `Seller@123` |
| Seller (awaiting approval) | `newseller@nexora.test` | `Seller@123` |
| Rider | `rider@nexora.test` | `Rider@123` |

These credentials are for local demo mode only. **Never use them on a public deployment.**

## Configuration and deployment

The app reads configuration from environment variables. Use
[`nexora/.env.example`](nexora/.env.example) as a reference and set values through your
shell or hosting provider. The app does not load `.env` files automatically.

For a live deployment:

1. Run on Node.js 22.13 or newer and start the app with `cd nexora && npm start`.
2. Set `DEMO_MODE=false`, `ADMIN_EMAIL`, and a unique `ADMIN_PASSWORD` of at least 10
   characters for the first start. This creates the initial store owner.
3. Give `DATA_DIR` a **persistent writable disk**. The default is `nexora/data`.
4. If using a reverse proxy, set `TRUST_PROXY=true` only when the proxy is trusted.
5. Configure a public URL and real payment-provider details as needed.

Start a live shop with a new, empty data directory. Nexora intentionally refuses to start
live mode against a database containing demo accounts. Keep database and uploaded files
backed up; they are stored under the configured data directory and are excluded from Git.
After launch, the owner can appoint moderators or transfer ownership from the **Users** tab.
Payment account numbers and passwords belong in the hosting provider's private environment
settings—not in source files or Git history. Set `BKASH_NUMBER`, `NAGAD_NUMBER`, and
`ROCKET_NUMBER` there to show wallet instructions at checkout; set `BANK_DETAILS` only when
bank transfer is available. Leave an unavailable payment method blank.

Wallet and bank transfers require manual verification. Confirm both the transaction
reference and amount in your own provider account before approving a payment.

## Tests

```sh
cd nexora
npm test
```

## Project documentation

- [Architecture, data model, and API overview](nexora/docs/ARCHITECTURE.md)
- [Environment variable examples](nexora/.env.example)
