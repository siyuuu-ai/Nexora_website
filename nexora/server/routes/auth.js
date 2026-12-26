import crypto from 'node:crypto';
import { get, run, insert, tx, now } from '../db.js';
import { config } from '../config.js';
import { route, fail, str, oneOf, rateLimit } from '../http.js';
import { hashPassword, checkPassword, startSession, endSession, publicUser, normalizePhone, verifyGoogleToken, sha } from '../auth.js';

const password = (v) => str(v, 'Password', { min: 8, max: 100 });
const email = (v) => {
  const e = str(v, 'Email', { optional: true }).toLowerCase();
  if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) fail(400, 'Enter a valid email');
  return e || null;
};

route('POST', '/api/auth/register', null, ({ body, ip }) => {
  rateLimit(`register:${ip}`, 20, 3600_000);
  const role = oneOf(body.role || 'customer', ['customer', 'seller'], 'account type');
  const mail = email(body.email);
  const phone = body.phone ? normalizePhone(body.phone) || fail(400, 'Enter a valid Bangladeshi mobile number') : null;
  if (!mail && !phone) fail(400, 'Enter an email or mobile number');
  if (get('SELECT 1 FROM users WHERE email=? OR phone=?', mail, phone)) fail(409, 'An account with that email or number already exists');
  const name = str(body.name, 'Name', { min: 2, max: 60 });
  const hash = hashPassword(password(body.password));
  const shopName = role === 'seller' ? str(body.shopName, 'Shop name', { min: 2, max: 60 }) : null;
  const id = tx(() => {
    const userId = insert('users', { name, email: mail, phone, password_hash: hash, role, created_at: now() });
    if (shopName) insert('shops', { user_id: userId, name: shopName, phone, created_at: now() });
    return userId;
  });
  return startSession(id);
});

route('POST', '/api/auth/login', null, ({ body, ip }) => {
  const id = str(body.identifier, 'Email or mobile number').toLowerCase();
  rateLimit(`login:${ip}:${id}`, 8, 15 * 60_000);
  const user = get('SELECT * FROM users WHERE email=? OR phone=?', id, normalizePhone(id));
  if (!user || !checkPassword(String(body.password || ''), user.password_hash)) fail(401, 'Wrong email/number or password');
  if (user.status !== 'active') fail(403, 'This account is blocked. Contact support.');
  return startSession(user.id);
});

route('POST', '/api/auth/otp/request', null, async ({ body, ip }) => {
  const phone = normalizePhone(body.phone) || fail(400, 'Enter a valid Bangladeshi mobile number');
  if (!config.demo && !config.smsWebhook) fail(503, 'SMS login is not set up yet. Use your password.');
  rateLimit(`otp:${phone}`, 3, 10 * 60_000);
  rateLimit(`otpip:${ip}`, 30, 3600_000);
  const code = String(crypto.randomInt(100000, 1000000));
  run('INSERT OR REPLACE INTO otps (phone,code_hash,expires_at,attempts) VALUES (?,?,?,0)',
    phone, sha(code), new Date(Date.now() + 5 * 60_000).toISOString());
  if (config.smsWebhook) {
    const res = await fetch(config.smsWebhook, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: phone, message: `Your NEXORA code is ${code}` }),
    });
    if (!res.ok) fail(502, 'Could not send the SMS');
    return { sent: true };
  }
  return { sent: true, demoCode: code };
});

route('POST', '/api/auth/otp/verify', null, ({ body }) => {
  const phone = normalizePhone(body.phone) || fail(400, 'Enter a valid mobile number');
  const otp = get('SELECT * FROM otps WHERE phone=?', phone);
  if (!otp || otp.expires_at < now() || otp.attempts >= 5) fail(401, 'Code expired. Request a new one.');
  if (otp.code_hash !== sha(String(body.code || ''))) {
    run('UPDATE otps SET attempts=attempts+1 WHERE phone=?', phone);
    fail(401, 'Wrong code');
  }
  run('DELETE FROM otps WHERE phone=?', phone);
  let user = get('SELECT * FROM users WHERE phone=?', phone);
  // Staff accounts must use a password.
  if (user && (['admin', 'rider'].includes(user.role) || get('SELECT 1 FROM moderators WHERE user_id=?', user.id))) {
    fail(403, 'Please sign in with your password');
  }
  if (user && user.status !== 'active') fail(403, 'This account is blocked');
  if (!user) return startSession(insert('users', { name: `User ${phone.slice(-4)}`, phone, created_at: now() }));
  return startSession(user.id);
});

route('POST', '/api/auth/social', null, async ({ body }) => {
  const provider = oneOf(body.provider, ['google', 'facebook'], 'provider');
  let profile;
  if (body.idToken && provider === 'google' && config.googleClientId) {
    const claims = await verifyGoogleToken(body.idToken, config.googleClientId);
    profile = { key: 'google', id: claims.sub, email: claims.email.toLowerCase(), name: claims.name };
  } else {
    if (!config.demo) fail(503, 'This sign-in option is not set up');
    // Mock social login: a fixed demo identity per provider, never a real person's account.
    profile = { key: `demo-${provider}`, id: 'demo', email: `${provider}.user@demo.invalid`, name: `${provider[0].toUpperCase()}${provider.slice(1)} Demo User` };
  }
  let user = get('SELECT * FROM users WHERE provider=? AND provider_id=?', profile.key, profile.id);
  if (!user) {
    if (get('SELECT 1 FROM users WHERE email=?', profile.email)) fail(409, 'This email already has an account. Sign in with your password.');
    const id = insert('users', { name: profile.name, email: profile.email, provider: profile.key, provider_id: profile.id, created_at: now() });
    user = get('SELECT * FROM users WHERE id=?', id);
  }
  if (user.status !== 'active') fail(403, 'This account is blocked');
  return startSession(user.id);
});

route('GET', '/api/auth/me', [], ({ user }) => publicUser(user));
route('POST', '/api/auth/logout', [], ({ req }) => { endSession(req); });
route('PUT', '/api/auth/profile', [], ({ user, body }) => {
  const name = str(body.name, 'Name', { min: 2, max: 60 });
  run('UPDATE users SET name=? WHERE id=?', name, user.id);
  if (body.newPassword) {
    if (user.password_hash && !checkPassword(String(body.currentPassword || ''), user.password_hash)) fail(400, 'Current password is wrong');
    run('UPDATE users SET password_hash=? WHERE id=?', hashPassword(password(body.newPassword)), user.id);
  }
  return publicUser(get('SELECT * FROM users WHERE id=?', user.id));
});
