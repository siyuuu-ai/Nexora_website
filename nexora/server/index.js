import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { match, HttpError } from './http.js';
import { userFromRequest } from './auth.js';
import { seedIfEmpty } from './seed.js';
import { expireUnpaidOrders } from './services/orders.js';
import { validateSslc } from './services/payments.js';
import { placeholderSvg } from './services/placeholder.js';
import './routes/auth.js';
import './routes/shop.js';
import './routes/customer.js';
import './routes/seller.js';
import './routes/rider.js';
import './routes/admin.js';
import './routes/moderator.js';

seedIfEmpty();
expireUnpaidOrders();
setInterval(expireUnpaidOrders, 3600_000).unref();

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.webmanifest': 'application/manifest+json',
};

function send(res, status, body, type = 'application/json', extra = {}) {
  res.writeHead(status, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', ...extra });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

function serveFile(res, base, name) {
  const file = path.join(base, path.normalize(name));
  if (!file.startsWith(base + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    return send(res, 404, { error: 'Not found' });
  }
  send(res, 200, fs.readFileSync(file), TYPES[path.extname(file)] || 'application/octet-stream', { 'Cache-Control': 'no-cache' });
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 4_000_000) throw new HttpError(413, 'Upload is too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) {
      const found = match(req.method, url.pathname);
      if (!found) return send(res, 404, { error: 'Not found' });
      const user = userFromRequest(req);
      if (found.roles) {
        if (!user) throw new HttpError(401, 'Please sign in');
        if (found.roles.length && !found.roles.includes(user.role)) throw new HttpError(403, 'You do not have access to this');
      }
      let body = {};
      if (req.method !== 'GET') {
        const raw = await readBody(req);
        try { body = raw ? JSON.parse(raw) : {}; } catch { throw new HttpError(400, 'Invalid request'); }
      }
      const result = await found.handler({
        req, user, body: body || {}, params: found.params, query: Object.fromEntries(url.searchParams),
        ip: (config.trustProxy && req.headers['x-forwarded-for']?.split(',').pop().trim()) || req.socket.remoteAddress,
        origin: config.publicUrl || `http://${req.headers.host}`,
      });
      return send(res, 200, result ?? { ok: true });
    }
    // Card gateway callbacks (form posts from SSLCommerz).
    if (req.method === 'POST' && url.pathname.startsWith('/pay/sslc/')) {
      const form = Object.fromEntries(new URLSearchParams(await readBody(req)));
      const orderId = await validateSslc(form);
      if (url.pathname.endsWith('/ipn')) return send(res, 200, { ok: true });
      res.writeHead(303, { Location: orderId ? `/#/order/${orderId}` : '/#/orders' });
      return res.end();
    }
    if (url.pathname.startsWith('/img/')) {
      return send(res, 200, placeholderSvg(url.pathname), 'image/svg+xml', { 'Cache-Control': 'public, max-age=86400' });
    }
    if (url.pathname.startsWith('/uploads/')) {
      return serveFile(res, path.join(config.dataDir, 'uploads'), url.pathname.slice('/uploads/'.length));
    }
    return serveFile(res, path.join(config.root, 'public'), url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
  } catch (error) {
    if (error instanceof HttpError) return send(res, error.status, { error: error.message });
    if (/UNIQUE constraint/.test(error.message)) return send(res, 409, { error: 'That already exists' });
    console.error(error);
    send(res, 500, { error: 'Something went wrong. Please try again.' });
  }
});

server.listen(config.port, () => {
  console.log(`NEXORA STORE running on http://localhost:${config.port} (${config.demo ? 'DEMO' : 'LIVE'} mode)`);
});
