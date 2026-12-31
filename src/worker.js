// Mary Jane's Assistance - Cloudflare Worker (D1 + Workers Static Assets)
// Local Node.js server remains in ../server.js for offline/desktop use.

const STATUS = ['Received', 'Reviewing', 'Approved', 'Rejected'];
const REQ = ['last', 'first', 'dob', 'sex', 'civil', 'mobile', 'email', 'addr', 'brgy', 'city', 'prov'];
const OPT = ['mid'];
const SEX_OPTS = ['Male', 'Female'];
const CIVIL_OPTS = ['Single', 'Married', 'Widowed', 'Separated'];
const WEAK_PASSWORDS = new Set(['p@ssw0rd', 'password', 'password1', 'password123', '12345678', '123456789', 'qwerty123', 'administrator', 'admin123']);
const PBKDF2_ITERATIONS = 100000; // Cloudflare Workers Web Crypto max
const SESSION_TTL_MS = 7 * 864e5;
const SESSION_MAX_AGE = 604800;
const MAX_BODY_BYTES = 100000;
const DUMMY_PW_HASH = 'pbkdf2$100000$00112233445566778899aabbccddeeff$0000000000000000000000000000000000000000000000000000000000000000';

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
function withSecurityHeaders(headers = new Headers(), isAdminPath = false) {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('X-Permitted-Cross-Domain-Policies', 'none');
  headers.set('Referrer-Policy', 'same-origin');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  headers.set('Cache-Control', 'no-store');
  headers.set('Content-Security-Policy', CSP);
  if (isAdminPath) headers.set('X-Robots-Tag', 'noindex, nofollow');
  return headers;
}

function json(status, obj, extraHeaders) {
  const headers = withSecurityHeaders(new Headers(extraHeaders));
  headers.set('Content-Type', 'application/json; charset=utf-8');
  return new Response(JSON.stringify(obj), { status, headers });
}

function cookieName(secure) {
  return secure ? '__Host-mj' : 'mj';
}

function makeCookie(value, maxAge, secure) {
  return `${cookieName(secure)}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

function clearCookies(secure) {
  const headers = new Headers();
  headers.append('Set-Cookie', makeCookie('', 0, secure));
  if (secure) headers.append('Set-Cookie', 'mj=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Secure');
  return headers;
}

function isSameOriginRequest(request, url) {
  const secFetchSite = request.headers.get('sec-fetch-site');
  if (secFetchSite === 'cross-site') return false;
  const origin = request.headers.get('origin');
  if (origin) {
    return origin === url.origin;
  }
  const referer = request.headers.get('referer');
  if (referer) {
    try {
      return new URL(referer).origin === url.origin;
    } catch {
      return false;
    }
  }
  return true;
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
    const parsed = JSON.parse(decoder.decode(buf));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      const err = new Error('Invalid JSON object');
      err.code = 400;
      throw err;
    }
    return parsed;
  } catch (e) {
    if (e && e.code) throw e;
    const err = new Error('Invalid JSON');
    err.code = 400;
    throw err;
  }
}

// ---------- validation ----------
function stripCtrl(s) {
  return s.replace(/[\u0000-\u001f\u007f]/g, '');
}

const FULL_REG_TYPES = new Set(['SSS - New Registration', 'Pag-IBIG - New Registration']);
const TIN_TYPE = 'TIN (BIR) - TIN New Member with ID';
const TIN_REQ = ['last', 'first', 'dob', 'civil', 'sex', 'pob', 'father_name', 'mother_name', 'mobile', 'email', 'addr'];
const TIN_OPT = ['mid', 'spouse_name'];
const PH_TYPE = 'PhilHealth - New Member';
const PH_REQ = [
  'last', 'first', 'dob', 'pob', 'sex', 'civil', 'mobile',
  'house_purok', 'brgy', 'city', 'prov', 'zipcode',
  'mother_last', 'mother_first',
  'father_last', 'father_first'
];
const PH_OPT = ['suffix', 'mid', 'street', 'subdivision', 'mother_mid', 'father_mid'];
const VERIFY_TYPES = new Set(['SSS - SSS # Verify']);
const VERIFY_REQ = ['first', 'last', 'dob'];
const VERIFY_OPT = ['mid'];
const SSS_REQ = [
  'last', 'first', 'dob', 'sex', 'civil', 'nationality', 'religion', 'height', 'weight', 'pob', 'addr', 'mobile', 'email',
  'father_last', 'father_first', 'father_dob',
  'mother_last', 'mother_first', 'mother_dob',
  'purpose'
];
const SSS_OPT = [
  'mid', 'father_mid', 'father_suffix', 'mother_mid', 'mother_suffix',
  'spouse_name', 'spouse_dob',
  'child_1', 'child_2', 'child_3',
  'sibling_1', 'sibling_2',
  'business', 'monthly_income'
];
const PURPOSE_OPTS = ['For Employment', 'Self Employed'];

function cleanApp(src, type) {
  if (!src || typeof src !== 'object' || Array.isArray(src)) return null;
  if (FULL_REG_TYPES.has(type)) {
    const d = {};
    for (const k of SSS_REQ.concat(SSS_OPT)) {
      const v = stripCtrl(String(src[k] == null ? '' : src[k])).trim().slice(0, 150);
      if (!v && SSS_REQ.includes(k)) return null;
      if (v) d[k] = v;
    }
    if (!/^[0-9+\-\s()]{7,20}$/.test(d.mobile)) return null;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.dob)) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.father_dob)) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.mother_dob)) return null;
    if (d.spouse_dob && !/^\d{4}-\d{2}-\d{2}$/.test(d.spouse_dob)) return null;
    if (!SEX_OPTS.includes(d.sex)) return null;
    if (!CIVIL_OPTS.includes(d.civil)) return null;
    if (!PURPOSE_OPTS.includes(d.purpose)) return null;
    if (d.purpose === 'Self Employed' && (!d.business || !d.monthly_income)) return null;
    return d;
  }
  if (type === TIN_TYPE) {
    const d = {};
    for (const k of TIN_REQ.concat(TIN_OPT)) {
      const v = stripCtrl(String(src[k] == null ? '' : src[k])).trim().slice(0, 150);
      if (!v && TIN_REQ.includes(k)) return null;
      if (v) d[k] = v;
    }
    if (!/^[0-9+\-\s()]{7,20}$/.test(d.mobile)) return null;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.dob)) return null;
    if (!SEX_OPTS.includes(d.sex)) return null;
    if (!CIVIL_OPTS.includes(d.civil)) return null;
    return d;
  }
  if (type === PH_TYPE) {
    const d = {};
    for (const k of PH_REQ.concat(PH_OPT)) {
      const v = stripCtrl(String(src[k] == null ? '' : src[k])).trim().slice(0, 150);
      if (!v && PH_REQ.includes(k)) return null;
      if (v) d[k] = v;
    }
    if (!/^[0-9+\-\s()]{7,20}$/.test(d.mobile)) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.dob)) return null;
    if (!/^[0-9]{4}$/.test(d.zipcode)) return null;
    if (!SEX_OPTS.includes(d.sex)) return null;
    if (!CIVIL_OPTS.includes(d.civil)) return null;
    return d;
  }
  if (VERIFY_TYPES.has(type)) {
    const d = {};
    for (const k of VERIFY_REQ.concat(VERIFY_OPT)) {
      const v = stripCtrl(String(src[k] == null ? '' : src[k])).trim().slice(0, 150);
      if (!v && VERIFY_REQ.includes(k)) return null;
      if (v) d[k] = v;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.dob)) return null;
    return d;
  }
  const d = {};
  for (const k of REQ.concat(OPT)) {
    const v = stripCtrl(String(src[k] == null ? '' : src[k])).trim().slice(0, 150);
    if (!v && REQ.includes(k)) return null;
    if (v) d[k] = v;
  }
  if (!/^09[0-9]{9}$/.test(d.mobile)) return null;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.dob)) return null;
  if (!SEX_OPTS.includes(d.sex)) return null;
  if (!CIVIL_OPTS.includes(d.civil)) return null;
  return d;
}

function pwError(p, username) {
  if (typeof p !== 'string' || p.length < 8 || p.length > 100) {
    return 'New password must be at least 8 characters.';
  }
  const low = p.trim().toLowerCase();
  if (WEAK_PASSWORDS.has(low) || (username && low === username.toLowerCase())) {
    return 'Please choose a stronger password that is not easy to guess.';
  }
  return '';
}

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

// ---------- session tokens (HMAC-SHA256 + token_ver revocation) ----------
async function importHmacKey(secret) {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}

async function signPayload(secret, payloadB64) {
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(payloadB64));
  return toBase64Url(new Uint8Array(sig));
}

async function makeToken(secret, username, tokenVer) {
  const payload = JSON.stringify({ u: username, v: Number(tokenVer) || 0, e: Date.now() + SESSION_TTL_MS });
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
    if (!obj || typeof obj.u !== 'string' || obj.e <= Date.now()) return null;
    return { u: obj.u, v: Number(obj.v) || 0 };
  } catch {
    return null;
  }
}

async function getAuth(request, env, secure) {
  if (!env.SECRET) return null;
  const cookie = request.headers.get('cookie') || '';
  const name = cookieName(secure).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(cookie);
  if (!m) return null;
  const parsed = await readToken(env.SECRET, m[1]);
  if (!parsed) return null;
  const user = await env.DB.prepare('SELECT username, name, role, token_ver FROM users WHERE username = ?')
    .bind(parsed.u).first();
  if (!user || (Number(user.token_ver) || 0) !== parsed.v) return null;
  return { u: user.username, name: user.name, role: user.role, token_ver: Number(user.token_ver) || 0 };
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
        'INSERT OR IGNORE INTO users (username, name, role, pw, at, token_ver) VALUES (?, ?, ?, ?, ?, 0)'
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

async function pruneOldRateLimits(db) {
  if (Math.random() < 0.05) {
    await db.prepare('DELETE FROM rate_limits WHERE window_start < ?').bind(Date.now() - 24 * 3600e3).run();
  }
}

async function isBlocked(db, key, max, winMs) {
  const row = await db.prepare('SELECT count, window_start FROM rate_limits WHERE key = ?').bind(key).first();
  return Boolean(row && row.count >= max && Date.now() - row.window_start < winMs);
}

async function recordHit(db, key, winMs) {
  const now = Date.now();
  const row = await db.prepare('SELECT count, window_start FROM rate_limits WHERE key = ?').bind(key).first();
  if (!row || now - row.window_start >= winMs) {
    await db.prepare(
      'INSERT INTO rate_limits (key, count, window_start) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, window_start = excluded.window_start'
    ).bind(key, now).run();
  } else {
    await db.prepare('UPDATE rate_limits SET count = count + 1 WHERE key = ?').bind(key).run();
  }
  await pruneOldRateLimits(db);
}

async function clearKey(db, key) {
  await db.prepare('DELETE FROM rate_limits WHERE key = ?').bind(key).run();
}

async function hitLimit(db, key, max, winMs) {
  const now = Date.now();
  const row = await db.prepare('SELECT count, window_start FROM rate_limits WHERE key = ?').bind(key).first();
  if (!row || now - row.window_start >= winMs) {
    await db.prepare(
      'INSERT INTO rate_limits (key, count, window_start) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, window_start = excluded.window_start'
    ).bind(key, now).run();
    await pruneOldRateLimits(db);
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

  if (m !== 'GET') {
    if (!isSameOriginRequest(request, url)) {
      return json(403, { error: 'Cross-site requests are blocked.' });
    }
    if (!/^application\/json/i.test(request.headers.get('content-type') || '')) {
      return json(415, { error: 'Invalid request.' });
    }
  }

  // --- login / logout ---
  if (m === 'POST' && p === '/api/login') {
    if (!env.SECRET) {
      console.error('Missing SECRET binding. Set it with: wrangler secret put SECRET (or in .dev.vars locally).');
      return json(500, { error: 'Server configuration error: SECRET is not set.' });
    }
    await ensureAdmin(env);
    const ip = ipOf(request);
    const ipKey = `login-ip:${ip}`;
    if (await isBlocked(env.DB, ipKey, 8, 10 * 60e3)) {
      return json(429, { error: 'Too many failed attempts. Please wait 10 minutes.' });
    }
    const b = await readJsonBody(request);
    const u = String(b.username || '').trim().toLowerCase().slice(0, 60);
    const userKey = `login-user:${u || 'unknown'}`;
    if (u && (await isBlocked(env.DB, userKey, 12, 10 * 60e3))) {
      return json(429, { error: 'Account temporarily locked due to too many failed attempts. Please wait 10 minutes.' });
    }
    const user = u
      ? await env.DB.prepare('SELECT username, name, role, pw, token_ver FROM users WHERE username = ?').bind(u).first()
      : null;
    const ok = await verifyPw(String(b.password || ''), user ? user.pw : DUMMY_PW_HASH);
    if (!user || !ok) {
      await recordHit(env.DB, ipKey, 10 * 60e3);
      if (u) await recordHit(env.DB, userKey, 10 * 60e3);
      return json(401, { error: 'Incorrect username or password.' });
    }
    await Promise.all([clearKey(env.DB, ipKey), clearKey(env.DB, userKey)]);
    const token = await makeToken(env.SECRET, u, user.token_ver);
    return json(200, { username: u, name: user.name, role: user.role }, {
      'Set-Cookie': makeCookie(token, SESSION_MAX_AGE, secure)
    });
  }

  if (m === 'POST' && p === '/api/logout') {
    return json(200, {}, clearCookies(secure));
  }

  // --- public: submit application ---
  if (m === 'POST' && p === '/api/applications') {
    if (await hitLimit(env.DB, `apply:${ipOf(request)}`, 10, 3600e3)) {
      return json(429, { error: 'Too many applications from this device. Please try again later.' });
    }
    const b = await readJsonBody(request);
    if (b.website) return json(200, { ref: 'MJ-000000' }); // honeypot
    const type = stripCtrl(String(b.type || '')).trim().slice(0, 80);
    const d = cleanApp(b.data, type);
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
    if (await hitLimit(env.DB, `track:${ipOf(request)}`, 30, 600e3)) {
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
  const me = await getAuth(request, env, secure);
  if (!me) return json(401, { error: 'Please log in first.' });
  const isAdmin = me.role === 'admin';

  if (m === 'GET' && p === '/api/me') {
    return json(200, { username: me.u, name: me.name, role: me.role });
  }

  if (m === 'POST' && p === '/api/password') {
    if (await hitLimit(env.DB, `pw:${ipOf(request)}`, 10, 600e3)) {
      return json(429, { error: 'Too many attempts. Please wait a few minutes.' });
    }
    const b = await readJsonBody(request);
    const user = await env.DB.prepare('SELECT pw, token_ver FROM users WHERE username = ?').bind(me.u).first();
    if (!user || !(await verifyPw(String(b.old || ''), user.pw))) {
      return json(400, { error: 'Current password is incorrect.' });
    }
    const pErr = pwError(b.new, me.u);
    if (pErr) return json(400, { error: pErr });
    const nextPw = await hashPw(b.new);
    const nextVer = (Number(user.token_ver) || 0) + 1;
    await env.DB.prepare('UPDATE users SET pw = ?, token_ver = ? WHERE username = ?').bind(nextPw, nextVer, me.u).run();
    const freshToken = await makeToken(env.SECRET, me.u, nextVer);
    return json(200, {}, { 'Set-Cookie': makeCookie(freshToken, SESSION_MAX_AGE, secure) });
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
    if (b.note !== undefined) nextNote = stripCtrl(String(b.note)).slice(0, 300);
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
