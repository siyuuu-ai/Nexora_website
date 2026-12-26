import crypto from 'node:crypto';
import { get, run, insert, now } from './db.js';
import { fail } from './http.js';

export const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${crypto.scryptSync(password, salt, 64).toString('hex')}`;
}
export function checkPassword(password, stored) {
  if (!stored) return false;
  const [salt, hash] = stored.split(':');
  const test = crypto.scryptSync(password, Buffer.from(salt, 'hex'), 64);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}

/** Normalise "+880 1712-345678", "8801712345678" or "01712345678" to 01XXXXXXXXX. */
export function normalizePhone(value) {
  const digits = String(value || '').replace(/[\s\-+]/g, '').replace(/^880/, '0');
  return /^01[3-9]\d{8}$/.test(digits) ? digits : null;
}

export function startSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + 30 * 864e5).toISOString();
  insert('sessions', { token_hash: sha(token), user_id: userId, expires_at: expires });
  return { token, user: publicUser(get('SELECT * FROM users WHERE id=?', userId)) };
}

export function userFromRequest(req) {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  if (!token) return null;
  const user = get(
    `SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id
     WHERE s.token_hash=? AND s.expires_at>? AND u.status='active'`, sha(token), now(),
  );
  if (!user) return null;
  if (user.role !== 'admin' && get('SELECT 1 FROM moderators WHERE user_id=?', user.id)) {
    return { ...user, role: 'moderator' };
  }
  return user;
}
export const endSession = (req) =>
  run('DELETE FROM sessions WHERE token_hash=?', sha((req.headers.authorization || '').replace(/^Bearer /, '')));

export function publicUser(u) {
  const shop = u.role === 'seller' ? get('SELECT id,name,status FROM shops WHERE user_id=?', u.id) : null;
  const role = u.role !== 'admin' && get('SELECT 1 FROM moderators WHERE user_id=?', u.id) ? 'moderator' : u.role;
  return { id: u.id, name: u.name, email: u.email, phone: u.phone, role, shop };
}

/** Verify a Google Sign-In ID token (RS256) against Google's published keys. */
export async function verifyGoogleToken(idToken, clientId) {
  const [h, p, s] = String(idToken).split('.');
  if (!s) fail(401, 'Invalid Google token');
  const header = JSON.parse(Buffer.from(h, 'base64url'));
  const claims = JSON.parse(Buffer.from(p, 'base64url'));
  const { keys } = await (await fetch('https://www.googleapis.com/oauth2/v3/certs')).json();
  const jwk = keys.find((k) => k.kid === header.kid);
  const valid = header.alg === 'RS256' && jwk && crypto.verify(
    'RSA-SHA256', Buffer.from(`${h}.${p}`),
    crypto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(s, 'base64url'),
  );
  if (!valid || claims.aud !== clientId || !claims.email_verified
      || !['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss)
      || claims.exp * 1000 < Date.now()) fail(401, 'Invalid Google token');
  return claims;
}
