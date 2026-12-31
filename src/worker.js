// Mary Jane's Assistance - Cloudflare Worker (D1 + Workers Static Assets)
// Local Node.js server remains in ../server.js for offline/desktop use.

const STATUS = ['Received', 'Reviewing', 'Approved', 'Rejected'];
const REQ = ['last', 'first', 'dob', 'sex', 'civil', 'mobile', 'email', 'addr', 'brgy', 'city', 'prov'];
const OPT = ['mid'];
const PBKDF2_ITERATIONS = 100000; // Cloudflare Workers Web Crypto max
const SESSION_TTL_MS = 7 * 864e5;
const SESSION_MAX_AGE = 604800;
const MAX_BODY_BYTES = 100000;

const CSP =
  "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// ---------- encoding helpers ----------
function toHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

function fromHex(hex) {
  if (typeof hex !== 'string' || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function toBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str) {
  if (typeof str !== 'string' || !/^[A-Za-z0-9_-]*$/.test(str)) return null;
  const pad = '='.repeat((4 - (str.length % 4)) % 4);
  try {
    const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function timingSafeEqual(a, b) {
  if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array) || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// ---------- response helpers ----------
function withSecurityHeaders(headers = new Headers()) {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'same-origin');
  headers.set('Cache-Control', 'no-store');
  headers.set('Content-Security-Policy', CSP);
  return headers;
}

function json(status, obj, extraHeaders) {
  const headers = withSecurityHeaders(new Headers(extraHeaders));
  headers.set('Content-Type', 'application/json; charset=utf-8');
  return new Response(JSON.stringify(obj), { status, headers });
}

function makeCookie(value, maxAge, secure) {
  return `mj=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

async function readJsonBody(request) {
  const lenHeader = request.headers.get('content-length');
  if (lenHeader && Number(lenHeader) > MAX_BODY_BYTES) {
    const err = new Error('Payload too large');
    err.code = 413;
    throw err;
  }
  const buf = await request.arrayBuffer();
  if (buf.byteLength > MAX_BODY_BYTES) {
    const err = new Error('Payload too large');
    err.code = 413;
    throw err;
  }
  if (!buf.byteLength) return {};
  try {
    return JSON.parse(decoder.decode(buf));
  } catch {
    const err = new Error('Invalid JSON');
    err.code = 400;
    throw err;
  }
}

// ---------- validation ----------
function cleanApp(src) {
  const d = {};
  const input = src || {};
  for (const k of REQ.concat(OPT)) {
    const v = String(input[k] == null ? '' : input[k]).trim().slice(0, 150);
    if (!v && REQ.includes(k)) return null;
    if (v) d[k] = v;
  }
  if (!/^09[0-9]{9}$/.test(d.mobile) || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) return null;
  return d;
}

const pwOk = p => typeof p === 'string' && p.length >= 8 && p.length <= 100;

function generateRef() {
  const bytes = new Uint8Array(3);
  crypto.getRandomValues(bytes);
  return 'MJ-' + toHex(bytes).toUpperCase();
}

// ---------- password hashing (PBKDF2-SHA256) ----------
async function pbkdf2(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

async function hashPw(password) {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const derived = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${toHex(salt)}$${toHex(derived)}`;
}

async function verifyPw(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number(parts[1]);
  const salt = fromHex(parts[2]);
  const expected = fromHex(parts[3]);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > PBKDF2_ITERATIONS || !salt || !expected) return false;
  const actual = await pbkdf2(password, salt, iterations);
  return timingSafeEqual(actual, expected);
}

// ---------- session tokens (HMAC-SHA256) ----------
async function importHmacKey(secret) {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}

async function signPayload(secret, payloadB64) {
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(payloadB64));
  return toBase64Url(new Uint8Array(sig));
}

async function makeToken(secret, username) {
  const payload = JSON.stringify({ u: username, e: Date.now() + SESSION_TTL_MS });
  const b64 = toBase64Url(encoder.encode(payload));
  const sig = await signPayload(secret, b64);
  return `${b64}.${sig}`;
}

async function readToken(secret, token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [b64, sigB64] = parts;
  const expectedB64 = await signPayload(secret, b64);
  if (!timingSafeEqual(encoder.encode(expectedB64), encoder.encode(sigB64))) return null;
  const raw = fromBase64Url(b64);
  if (!raw) return null;
  try {
    const obj = JSON.parse(decoder.decode(raw));
    return obj && typeof obj.u === 'string' && obj.e > Date.now() ? obj.u : null;
  } catch {
    return null;
  }
}

async function getAuth(request, env) {
  if (!env.SECRET) return null;
  const cookie = request.headers.get('cookie') || '';
  const m = /(?:^|;\s*)mj=([^;]+)/.exec(cookie);
  if (!m) return null;
  const username = await readToken(env.SECRET, m[1]);
  if (!username) return null;
  const user = await env.DB.prepare('SELECT username, name, role FROM users WHERE username = ?').bind(username).first();
  return user ? { u: user.username, name: user.name, role: user.role } : null;
}

// ---------- admin bootstrap (first run only) ----------
let adminEnsured = false;
async function ensureAdmin(env) {
  if (adminEnsured) return;
  const au = String(env.ADMIN_USER || 'administrator').trim().toLowerCase();
  const existing = await env.DB.prepare('SELECT username FROM users WHERE username = ?').bind(au).first();
  if (!existing) {
    const anyAdmin = await env.DB.prepare("SELECT username FROM users WHERE role = 'admin' LIMIT 1").first();
    if (!anyAdmin) {
      const pass = env.ADMIN_PASS || 'P@ssw0rd';
      const pw = await hashPw(pass);
      await env.DB.prepare(
        'INSERT OR IGNORE INTO users (username, name, role, pw, at) VALUES (?, ?, ?, ?, ?)'
      ).bind(au, 'Administrator', 'admin', pw, Date.now()).run();
      console.log(`Admin account created: ${au}${env.ADMIN_PASS ? '' : ' (default password, change it right away in the Account tab)'}`);
    }
  }
  adminEnsured = true;
}

// ---------- D1-backed rate limiting ----------
function ipOf(request) {
  return request.headers.get('cf-connecting-ip') || 'local';
}

async function isLoginBlocked(db, ip) {
  const row = await db.prepare('SELECT count, window_start FROM rate_limits WHERE key = ?').bind('login:' + ip).first();
  return Boolean(row && row.count >= 8 && Date.now() - row.window_start < 10 * 60e3);
}

async function recordLoginFail(db, ip) {
  const key = 'login:' + ip;
  const now = Date.now();
  const row = await db.prepare('SELECT count, window_start FROM rate_limits WHERE key = ?').bind(key).first();
  if (!row || now - row.window_start >= 10 * 60e3) {
    await db.prepare(
      'INSERT INTO rate_limits (key, count, window_start) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, window_start = excluded.window_start'
    ).bind(key, now).run();
  } else {
    await db.prepare('UPDATE rate_limits SET count = count + 1 WHERE key = ?').bind(key).run();
  }
}

async function clearLoginFail(db, ip) {
  await db.prepare('DELETE FROM rate_limits WHERE key = ?').bind('login:' + ip).run();
}

async function hitLimit(db, ip, prefix, max, winMs) {
  const key = `${prefix}:${ip}`;
  const now = Date.now();
  const row = await db.prepare('SELECT count, window_start FROM rate_limits WHERE key = ?').bind(key).first();
  if (!row || now - row.window_start >= winMs) {
    await db.prepare(
      'INSERT INTO rate_limits (key, count, window_start) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, window_start = excluded.window_start'
    ).bind(key, now).run();
    return false;
  }
  if (row.count >= max) return true;
  await db.prepare('UPDATE rate_limits SET count = count + 1 WHERE key = ?').bind(key).run();
  return false;
}

// ---------- application serialization ----------
function formatAppRow(row, unameMap) {
  let data = {};
  try {
    data = JSON.parse(row.data);
  } catch {
    data = {};
  }
  const obj = {
    ref: row.ref,
    u: row.u,
    type: row.type,
    data,
    status: row.status,
    note: row.note,
    at: row.at,
    upd: row.upd
  };
  if (unameMap) obj.uname = unameMap[row.u] || row.u;
  return obj;
}

// ---------- API router ----------
async function handleApi(request, env, url) {
  const m = request.method;
  const p = url.pathname;
  const secure = url.protocol === 'https:' || env.COOKIE_SECURE === '1';

  if (m !== 'GET' && !/^application\/json/i.test(request.headers.get('content-type') || '')) {
    return json(415, { error: 'Invalid request.' });
  }

  // --- login / logout ---
  if (m === 'POST' && p === '/api/login') {
    if (!env.SECRET) {
      console.error('Missing SECRET binding. Set it with: wrangler secret put SECRET (or in .dev.vars locally).');
      return json(500, { error: 'Server configuration error: SECRET is not set.' });
    }
    await ensureAdmin(env);
    const ip = ipOf(request);
    if (await isLoginBlocked(env.DB, ip)) {
      return json(429, { error: 'Too many failed attempts. Please wait 10 minutes.' });
    }
    const b = await readJsonBody(request);
    const u = String(b.username || '').trim().toLowerCase();
    const user = u ? await env.DB.prepare('SELECT username, name, role, pw FROM users WHERE username = ?').bind(u).first() : null;
    if (!user || !(await verifyPw(String(b.password || ''), user.pw))) {
      await recordLoginFail(env.DB, ip);
      return json(401, { error: 'Incorrect username or password.' });
    }
    await clearLoginFail(env.DB, ip);
    const token = await makeToken(env.SECRET, u);
    return json(200, { username: u, name: user.name, role: user.role }, {
      'Set-Cookie': makeCookie(token, SESSION_MAX_AGE, secure)
    });
  }

  if (m === 'POST' && p === '/api/logout') {
    return json(200, {}, { 'Set-Cookie': makeCookie('', 0, secure) });
  }

  // --- public: submit application ---
  if (m === 'POST' && p === '/api/applications') {
    if (await hitLimit(env.DB, ipOf(request), 'apply', 10, 3600e3)) {
      return json(429, { error: 'Too many applications from this device. Please try again later.' });
    }
    const b = await readJsonBody(request);
    if (b.website) return json(200, { ref: 'MJ-000000' }); // honeypot
    const d = cleanApp(b.data);
    const type = String(b.type || '').trim().slice(0, 80);
    if (!d || !type) return json(400, { error: 'The form is incomplete or has invalid entries.' });

    const now = Date.now();
    const dataJson = JSON.stringify(d);
    let ref = '';
    for (let i = 0; i < 8; i++) {
      const candidate = generateRef();
      try {
        await env.DB.prepare(
          'INSERT INTO applications (ref, u, type, data, status, note, at, upd) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        ).bind(candidate, '', type, dataJson, 'Received', '', now, now).run();
        ref = candidate;
        break;
      } catch (e) {
        if (!String(e && e.message).includes('UNIQUE')) throw e;
      }
    }
    if (!ref) return json(500, { error: 'Could not generate reference number. Please try again.' });
    return json(200, { ref });
  }

  // --- public: track application ---
  if (m === 'GET' && p.startsWith('/api/track/')) {
    if (await hitLimit(env.DB, ipOf(request), 'track', 30, 600e3)) {
      return json(429, { error: 'Too many attempts. Please wait a few minutes.' });
    }
    const tm = /^\/api\/track\/(MJ-[0-9A-F]{6})$/.exec(p);
    if (!tm) return json(404, { error: 'No application found for that reference number.' });
    const row = await env.DB.prepare('SELECT ref, type, status, note, at, data FROM applications WHERE ref = ?').bind(tm[1]).first();
    if (!row) return json(404, { error: 'No application found for that reference number.' });
    let first = '';
    try {
      first = JSON.parse(row.data).first || '';
    } catch {
      first = '';
    }
    return json(200, { ref: row.ref, type: row.type, status: row.status, note: row.note, at: row.at, name: first });
  }

  // --- protected routes ---
  const me = await getAuth(request, env);
  if (!me) return json(401, { error: 'Please log in first.' });
  const isAdmin = me.role === 'admin';

  if (m === 'GET' && p === '/api/me') {
    return json(200, { username: me.u, name: me.name, role: me.role });
  }

  if (m === 'POST' && p === '/api/password') {
    const b = await readJsonBody(request);
    const user = await env.DB.prepare('SELECT pw FROM users WHERE username = ?').bind(me.u).first();
    if (!user || !(await verifyPw(String(b.old || ''), user.pw))) {
      return json(400, { error: 'Current password is incorrect.' });
    }
    if (!pwOk(b.new)) return json(400, { error: 'New password must be at least 8 characters.' });
    const nextPw = await hashPw(b.new);
    await env.DB.prepare('UPDATE users SET pw = ? WHERE username = ?').bind(nextPw, me.u).run();
    return json(200, {});
  }

  if (m === 'GET' && p === '/api/applications') {
    if (!isAdmin) return json(403, { error: 'Admins only.' });
    const [appsRes, usersRes] = await Promise.all([
      env.DB.prepare('SELECT ref, u, type, data, status, note, at, upd FROM applications ORDER BY at DESC').all(),
      env.DB.prepare('SELECT username, name FROM users').all()
    ]);
    const unameMap = {};
    for (const u of usersRes.results || []) unameMap[u.username] = u.name;
    const list = (appsRes.results || []).map(row => formatAppRow(row, unameMap));
    return json(200, list);
  }

  const mm = /^\/api\/applications\/(MJ-[0-9A-F]{6})$/.exec(p);
  if (mm && m === 'DELETE') {
    if (!isAdmin) return json(403, { error: 'Admins only.' });
    const res = await env.DB.prepare('DELETE FROM applications WHERE ref = ?').bind(mm[1]).run();
    if (!res.meta || !res.meta.changes) return json(404, { error: 'Not found.' });
    return json(200, {});
  }

  if (mm && m === 'PATCH') {
    if (!isAdmin) return json(403, { error: 'Admins only.' });
    const row = await env.DB.prepare(
      'SELECT ref, u, type, data, status, note, at, upd FROM applications WHERE ref = ?'
    ).bind(mm[1]).first();
    if (!row) return json(404, { error: 'Not found.' });
    const b = await readJsonBody(request);
    let nextStatus = row.status;
    let nextNote = row.note;
    if (b.status !== undefined) {
      if (!STATUS.includes(b.status)) return json(400, { error: 'Invalid status.' });
      nextStatus = b.status;
    }
    if (b.note !== undefined) nextNote = String(b.note).slice(0, 300);
    const upd = Date.now();
    await env.DB.prepare('UPDATE applications SET status = ?, note = ?, upd = ? WHERE ref = ?')
      .bind(nextStatus, nextNote, upd, mm[1]).run();
    return json(200, formatAppRow({ ...row, status: nextStatus, note: nextNote, upd }));
  }

  return json(404, { error: 'Not found.' });
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      if (url.pathname.startsWith('/api/')) {
        return await handleApi(request, env, url);
      }
      return env.ASSETS.fetch(request);
    } catch (e) {
      if (e && (e.code === 400 || e.code === 413)) {
        return json(e.code, { error: 'Invalid request.' });
      }
      console.error(e);
      return json(500, { error: 'Server error.' });
    }
  }
};
