import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;

export const config = {
  root,
  port: Number(env.PORT || 3000),
  dataDir: path.resolve(root, env.DATA_DIR || 'data'),
  publicUrl: (env.PUBLIC_URL || '').replace(/\/$/, ''),
  // Demo mode is on for local use and off when NODE_ENV=production.
  demo: env.DEMO_MODE ? env.DEMO_MODE === 'true' : env.NODE_ENV !== 'production',
  adminEmail: env.ADMIN_EMAIL,
  adminPassword: env.ADMIN_PASSWORD,
  googleClientId: env.GOOGLE_CLIENT_ID || '',
  smsWebhook: env.SMS_WEBHOOK_URL || '',
  wallets: {
    bkash: env.BKASH_NUMBER || '',
    nagad: env.NAGAD_NUMBER || '',
    rocket: env.ROCKET_NUMBER || '',
    bank: env.BANK_DETAILS || '',
  },
  sslc: {
    id: env.SSLC_STORE_ID || '',
    password: env.SSLC_STORE_PASSWORD || '',
    base: env.SSLC_LIVE === 'true' ? 'https://securepay.sslcommerz.com' : 'https://sandbox.sslcommerz.com',
  },
  returnDays: 7,
  trustProxy: env.TRUST_PROXY === 'true',
};

if (config.demo) {
  config.wallets.bkash ||= 'DEMO-BKASH (do not send money)';
  config.wallets.nagad ||= 'DEMO-NAGAD (do not send money)';
  config.wallets.rocket ||= 'DEMO-ROCKET (do not send money)';
  config.wallets.bank ||= 'DEMO BANK ACCOUNT (do not send money)';
}
