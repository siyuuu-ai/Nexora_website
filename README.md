# Nexora Store

Multi-vendor shop for Bangladesh with customer, seller, delivery rider, and admin roles.

## Run locally

Requires Node.js 22.13 or newer.

```sh
cd nexora
npm start
```

Open [http://localhost:3000](http://localhost:3000). Local development uses demo mode.

## Demo accounts

| Role | Email | Password |
|---|---|---|
| Customer | customer@nexora.test | Customer@123 |
| Seller | seller@nexora.test | Seller@123 |
| Seller waiting for approval | newseller@nexora.test | Seller@123 |
| Rider | rider@nexora.test | Rider@123 |
| Admin | admin@nexora.test | Admin@123 |

Do not use demo mode in a public deployment. Configure production settings using
[`nexora/.env.example`](nexora/.env.example), and set `DEMO_MODE=false` with a unique
`ADMIN_PASSWORD`.

## Tests

```sh
cd nexora
npm test
```

Application data is created under `nexora/data/` and is intentionally excluded from Git.
See [`nexora/docs/ARCHITECTURE.md`](nexora/docs/ARCHITECTURE.md) for the application layout.
