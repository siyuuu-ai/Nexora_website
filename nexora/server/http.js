// Minimal router + input validation helpers.
export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const fail = (status, message) => { throw new HttpError(status, message); };

const routes = [];
/** route('GET', '/api/things/:id', ['admin'], handler). roles: null = public, [] = any signed-in user. */
export function route(method, pattern, roles, handler) {
  const keys = [];
  const regex = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, regex, keys, roles, handler });
}
export function match(method, pathname) {
  for (const r of routes) {
    const m = r.method === method && pathname.match(r.regex);
    if (m) return { ...r, params: Object.fromEntries(r.keys.map((k, i) => [k, m[i + 1]])) };
  }
  return null;
}

export function str(value, name, { min = 1, max = 200, optional = false } = {}) {
  const s = typeof value === 'string' ? value.trim() : '';
  if (!s && optional) return '';
  if (s.length < min) fail(400, `${name} is required${min > 1 ? ` (at least ${min} characters)` : ''}`);
  if (s.length > max) fail(400, `${name} is too long`);
  return s;
}
export function int(value, name, { min = 0, max = 10_000_000, optional = false } = {}) {
  if ((value === '' || value === null || value === undefined) && optional) return null;
  const n = Number(value);
  if (value === '' || value === null || !Number.isInteger(n) || n < min || n > max) {
    fail(400, `${name} must be a whole number from ${min} to ${max}`);
  }
  return n;
}
export const oneOf = (value, list, name) => (list.includes(value) ? value : fail(400, `Invalid ${name}`));
/** Only our own uploads and generated images may be stored as image URLs. */
export const imageUrl = (value) =>
  typeof value === 'string' && /^\/(uploads|img)\/[\w\-./]+$/.test(value) && !value.includes('..')
    ? value : fail(400, 'Invalid image');

const hits = new Map();
export function rateLimit(key, max, windowMs) {
  const t = Date.now();
  const list = (hits.get(key) || []).filter((x) => t - x < windowMs);
  if (list.length >= max) fail(429, 'Too many attempts. Please wait a few minutes and try again.');
  list.push(t);
  hits.set(key, list);
}
