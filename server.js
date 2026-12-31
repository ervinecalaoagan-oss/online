'use strict';
// Mary Jane's Assistance - walang kailangang i-install (Node 18+ lang).
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');

const PORT = +process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PUB = path.join(__dirname, 'public');
const SECURE = process.env.COOKIE_SECURE === '1';   // ilagay sa 1 kapag may HTTPS
const TRUST = process.env.TRUST_PROXY === '1';      // ilagay sa 1 kapag nasa likod ng proxy
const STATUS = ['Received', 'Reviewing', 'Approved', 'Rejected'];
fs.mkdirSync(DATA_DIR, { recursive: true });

// ---------- secret para sa login cookie ----------
let SECRET = process.env.SECRET;
if (!SECRET) {
  const f = path.join(DATA_DIR, 'secret.txt');
  try { SECRET = fs.readFileSync(f, 'utf8').trim(); } catch (e) {}
  if (!SECRET) { SECRET = crypto.randomBytes(32).toString('hex'); fs.writeFileSync(f, SECRET, { mode: 0o600 }); }
}

// ---------- database (JSON file) ----------
let db = { users: {}, applications: {} };
try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch (e) {}
db.users = db.users || {}; db.applications = db.applications || {};
function save() { const t = DB_FILE + '.tmp'; fs.writeFileSync(t, JSON.stringify(db)); fs.renameSync(t, DB_FILE); }

// ---------- lumang Filipino status -> English ----------
const MIG = { Natanggap: 'Received', Sinusuri: 'Reviewing', Aprubado: 'Approved', Tinanggihan: 'Rejected' };
let migrated = false;
Object.values(db.applications).forEach(a => { if (MIG[a.status]) { a.status = MIG[a.status]; migrated = true; } });
if (migrated) save();

// ---------- password ----------
function hashPw(p) { const s = crypto.randomBytes(16).toString('hex'); return s + ':' + crypto.scryptSync(p, s, 32).toString('hex'); }
function verifyPw(p, stored) {
  const [s, h] = String(stored).split(':'); if (!s || !h) return false;
  const a = crypto.scryptSync(p, s, 32), b = Buffer.from(h, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---------- admin account (unang takbo lang) ----------
const AU = (process.env.ADMIN_USER || 'administrator').toLowerCase();
if (!db.users[AU]) {
  const old = db.users['adminstrator'];   // lumang spelling ng default admin: ilipat sa bagong username
  if (old && old.role === 'admin' && AU !== 'adminstrator') { db.users[AU] = old; delete db.users['adminstrator']; save(); console.log('Admin username changed to: ' + AU); }
  else {
    db.users[AU] = { name: 'Administrator', role: 'admin', pw: hashPw(process.env.ADMIN_PASS || 'P@ssw0rd'), at: Date.now() };
    save();
    console.log('Admin account created: ' + AU + (process.env.ADMIN_PASS ? '' : '  (default password, change it right away in the Account tab)'));
  }
}

// ---------- login token ----------
const sign = s => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
function makeToken(u) { const b = Buffer.from(JSON.stringify({ u, e: Date.now() + 7 * 864e5 })).toString('base64url'); return b + '.' + sign(b); }
function readToken(t) {
  const [b, s] = String(t || '').split('.'); if (!b || !s) return null;
  const good = Buffer.from(sign(b)), got = Buffer.from(s);
  if (good.length !== got.length || !crypto.timingSafeEqual(good, got)) return null;
  try { const o = JSON.parse(Buffer.from(b, 'base64url')); return o.e > Date.now() ? o.u : null; } catch (e) { return null; }
}
function auth(req) {
  const m = /(?:^|;\s*)mj=([^;]+)/.exec(req.headers.cookie || ''); if (!m) return null;
  const u = readToken(m[1]); const user = u && db.users[u];
  return user ? { u, name: user.name, role: user.role } : null;
}
function setCookie(res, v, age) {
  res.setHeader('Set-Cookie', 'mj=' + v + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + age + (SECURE ? '; Secure' : ''));
}

// ---------- limitahan ng maling login ----------
const tries = new Map();
const ipOf = req => (TRUST && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress;
const blocked = ip => { const t = tries.get(ip); return t && t.n >= 8 && Date.now() - t.t < 10 * 60e3; };
function fail(ip) { const t = tries.get(ip); if (!t || Date.now() - t.t > 10 * 60e3) tries.set(ip, { n: 1, t: Date.now() }); else t.n++; }

const hits = new Map();
function limit(ip, k, max, win) {
  const key = k + ip, now = Date.now(), a = (hits.get(key) || []).filter(t => now - t < win);
  if (a.length >= max) { hits.set(key, a); return true; }
  a.push(now); hits.set(key, a); return false;
}

// ---------- helpers ----------
function send(res, code, obj) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); }
function body(req) {
  return new Promise((ok, no) => {
    let n = 0; const c = [];
    req.on('data', d => { n += d.length; if (n > 1e5) { no(Object.assign(new Error('x'), { code: 413 })); req.destroy(); } else c.push(d); });
    req.on('end', () => { try { ok(c.length ? JSON.parse(Buffer.concat(c)) : {}); } catch (e) { no(Object.assign(new Error('x'), { code: 400 })); } });
    req.on('error', no);
  });
}
const REQ = ['last', 'first', 'dob', 'sex', 'civil', 'mobile', 'email', 'addr', 'brgy', 'city', 'prov'];
const OPT = ['mid'];
function cleanApp(src) {
  const d = {}; src = src || {};
  for (const k of REQ.concat(OPT)) {
    const v = String(src[k] == null ? '' : src[k]).trim().slice(0, 150);
    if (!v && REQ.includes(k)) return null;
    if (v) d[k] = v;
  }
  if (!/^09[0-9]{9}$/.test(d.mobile) || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) return null;
  return d;
}
const userOk = u => /^[a-z0-9_.]{4,30}$/.test(u);
const pwOk = p => typeof p === 'string' && p.length >= 8 && p.length <= 100;
const cleanName = n => String(n || '').replace(/[<>]/g, '').trim().slice(0, 80);

// ---------- API ----------
async function api(req, res, url) {
  const m = req.method, p = url.pathname;
  if (m !== 'GET' && !/^application\/json/.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'Invalid request.' });

  if (m === 'POST' && p === '/api/login') {
    const ip = ipOf(req);
    if (blocked(ip)) return send(res, 429, { error: 'Too many failed attempts. Please wait 10 minutes.' });
    const b = await body(req), u = String(b.username || '').trim().toLowerCase(), user = db.users[u];
    if (!user || !verifyPw(String(b.password || ''), user.pw)) { fail(ip); return send(res, 401, { error: 'Incorrect username or password.' }); }
    tries.delete(ip); setCookie(res, makeToken(u), 604800);
    return send(res, 200, { username: u, name: user.name, role: user.role });
  }
  if (m === 'POST' && p === '/api/logout') { setCookie(res, '', 0); return send(res, 200, {}); }

  // ---------- PUBLIC: walang login ----------
  if (m === 'POST' && p === '/api/applications') {
    if (limit(ipOf(req), 'apply', 10, 3600e3)) return send(res, 429, { error: 'Too many applications from this device. Please try again later.' });
    const b = await body(req);
    if (b.website) return send(res, 200, { ref: 'MJ-000000' });   // honeypot laban sa bot
    const d = cleanApp(b.data), type = String(b.type || '').trim().slice(0, 80);
    if (!d || !type) return send(res, 400, { error: 'The form is incomplete or has invalid entries.' });
    let ref; do { ref = 'MJ-' + crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 6); } while (db.applications[ref]);
    db.applications[ref] = { ref, u: '', type, data: d, status: 'Received', note: '', at: Date.now(), upd: Date.now() };
    save(); return send(res, 200, { ref });
  }
  const tm = /^\/api\/track\/(MJ-[0-9A-F]{6})$/.exec(p);
  if (m === 'GET' && p.startsWith('/api/track/')) {
    if (limit(ipOf(req), 'track', 30, 600e3)) return send(res, 429, { error: 'Too many attempts. Please wait a few minutes.' });
    const a = tm && db.applications[tm[1]];
    if (!a) return send(res, 404, { error: 'No application found for that reference number.' });
    return send(res, 200, { ref: a.ref, type: a.type, status: a.status, note: a.note, at: a.at, name: a.data.first });
  }

  const me = auth(req);
  if (!me) return send(res, 401, { error: 'Please log in first.' });
  const isAdmin = me.role === 'admin';

  if (m === 'GET' && p === '/api/me') return send(res, 200, { username: me.u, name: me.name, role: me.role });

  if (m === 'POST' && p === '/api/password') {
    const b = await body(req), user = db.users[me.u];
    if (!verifyPw(String(b.old || ''), user.pw)) return send(res, 400, { error: 'Current password is incorrect.' });
    if (!pwOk(b.new)) return send(res, 400, { error: 'New password must be at least 8 characters.' });
    user.pw = hashPw(b.new); save(); return send(res, 200, {});
  }

  // --- applications ---
  if (m === 'GET' && p === '/api/applications') {
    let list = Object.values(db.applications);
    if (!isAdmin) return send(res, 403, { error: 'Admins only.' });
    list = list.sort((a, b) => b.at - a.at).map(a => Object.assign({}, a, { uname: (db.users[a.u] || {}).name || a.u }));
    return send(res, 200, list);
  }
  let mm = /^\/api\/applications\/(MJ-[0-9A-F]{6})$/.exec(p);
  if (mm && m === 'DELETE') {
    if (!isAdmin) return send(res, 403, { error: 'Admins only.' });
    if (!db.applications[mm[1]]) return send(res, 404, { error: 'Not found.' });
    delete db.applications[mm[1]]; save(); return send(res, 200, {});
  }
  if (mm && m === 'PATCH') {
    if (!isAdmin) return send(res, 403, { error: 'Admins only.' });
    const a = db.applications[mm[1]]; if (!a) return send(res, 404, { error: 'Not found.' });
    const b = await body(req);
    if (b.status !== undefined) { if (!STATUS.includes(b.status)) return send(res, 400, { error: 'Invalid status.' }); a.status = b.status; }
    if (b.note !== undefined) a.note = String(b.note).slice(0, 300);
    a.upd = Date.now(); save(); return send(res, 200, a);
  }

  return send(res, 404, { error: 'Not found.' });
}

// ---------- static files ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
function serveStatic(req, res, url) {
  if (req.method !== 'GET') { res.writeHead(405); return res.end(); }
  let rel; try { rel = decodeURIComponent(url.pathname); } catch (e) { res.writeHead(400); return res.end(); }
  if (rel === '/admin' || rel === '/admin/') rel = '/admin.html';
  const f = path.join(PUB, path.normalize(rel === '/' ? '/index.html' : rel));
  if (!f.startsWith(PUB + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(buf);
  });
}

process.on('uncaughtException', e => {
  if (e && e.code === 'EADDRINUSE') { console.error('Port ' + PORT + ' is already in use (the system may already be running).'); process.exit(1); }
  console.error('Error:', e);
});
process.on('unhandledRejection', e => console.error('Error:', e));

http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    serveStatic(req, res, url);
  } catch (e) {
    if (e && (e.code === 400 || e.code === 413)) return send(res, e.code, { error: 'Invalid request.' });
    console.error(e); send(res, 500, { error: 'Server error.' });
  }
}).listen(PORT, () => console.log('Running at http://localhost:' + PORT));
