# NEXORA STORE

Multi-vendor shop for Bangladesh: customer, seller, delivery rider and admin in one app.

## Test accounts (demo mode only)
| Role | Email | Password |
|---|---|---|
| Customer | customer@nexora.test | Customer@123 |
| Seller | seller@nexora.test (also seller2@) | Seller@123 |
| Seller waiting for approval | newseller@nexora.test | Seller@123 |
| Rider | rider@nexora.test | Rider@123 |
| Admin | admin@nexora.test | Admin@123 |

## A. Try it on your Android phone (free)
1. Install **Termux** from F-Droid (f-droid.org).
2. Download `nexora-store.zip` to your Downloads folder.
3. In Termux, run these one line at a time:

       termux-setup-storage
       pkg update
       pkg install nodejs unzip git
       unzip ~/storage/downloads/nexora-store.zip -d ~
       cd ~/nexora
       npm start

4. Open Chrome and go to `http://localhost:3000`. Tap **Sign in**, then a test account button.
5. To stop: in Termux press CTRL (on the extra key row) and C.

This runs only while Termux is running, and only on your phone.

## B. Put it online, running all the time (paid hosting)
These steps use Render. It needs a paid web service (from about US$7/month) plus a disk
(about US$0.25 per GB per month). Check current prices before you pay.
The free plan sleeps and cannot keep your database.

1. Create a free account on github.com, then a new **private** repository named `nexora` (leave it empty).
2. On GitHub: Settings → Developer settings → Fine-grained tokens. Create a token with
   **Contents: Read and write** for that repository only. Copy it and keep it secret.
3. In Termux (replace YOURNAME):

       cd ~/nexora
       git init -b main
       git add .
       git config user.name "YOURNAME"
       git config user.email "you@example.com"
       git commit -m "NEXORA STORE"
       git remote add origin https://github.com/YOURNAME/nexora.git
       git push -u origin main

   When asked for a password, paste the token.
4. On render.com: **New → Web Service**, connect the repository.
   - Build command: `echo ok`
   - Start command: `node server/index.js`
   - Instance type: **Starter** (not Free)
5. Add a **Disk**: mount path `/var/data`, size 1 GB.
6. Add these **Environment variables**:

   | Name | Value |
   |---|---|
   | NODE_VERSION | 24 |
   | DEMO_MODE | false |
   | DATA_DIR | /var/data |
   | TRUST_PROXY | true |
   | PUBLIC_URL | your Render address, e.g. https://nexora.onrender.com |
   | ADMIN_EMAIL | your email |
   | ADMIN_PASSWORD | a long password used nowhere else |
   | BKASH_NUMBER, NAGAD_NUMBER, ROCKET_NUMBER, BANK_DETAILS | your real receiving accounts |

7. Deploy, open your address and sign in as admin.

**DEMO_MODE must be false online.** Otherwise anyone can sign in with the test passwords above.
A payment method with no account number is hidden.

## C. First day on the live shop
1. Admin → Promotions: add banners and a voucher.
2. Admin → Users: add your delivery riders.
3. Sellers register from "Create a new account"; approve them in Admin → Sellers.
4. Sellers add products; approve them in Admin → Products.

## Verifying wallet and bank payments
Admin → Payments. Check the Transaction ID **and amount** in your own bKash/Nagad/Rocket app or bank
statement before tapping Verify. A customer can type anything into that form.

## Optional production keys
- Cards: `SSLC_STORE_ID`, `SSLC_STORE_PASSWORD`, `SSLC_LIVE=true` (test with sandbox keys first).
- Google sign-in: `GOOGLE_CLIENT_ID`.
- Phone OTP: `SMS_WEBHOOK_URL`, an address that receives `{"to","message"}` and sends the SMS.
  Most SMS companies need a small adapter for their own format.

## Backup
Everything you must keep is in the data folder (`nexora.db*` and `uploads/`).

## Run tests
    npm test

## Not included yet
- Forgot-password flow, and email/phone verification at sign-up
- Email or push notifications
- Real Facebook login (demo button only)
- Automatic refunds and payouts (you send the money, then mark it in Admin)
- Courier company integration and distance-based delivery fees
