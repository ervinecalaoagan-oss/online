'use strict';
const nav = document.getElementById('nav'), app = document.getElementById('app');

function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const k in attrs || {}) {
    const v = attrs[k];
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  kids.flat().forEach(c => { if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c)); });
  return e;
}
async function api(method, url, body) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong. Please try again.'), { status: r.status });
  return j;
}
const fmt = t => new Date(t).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' });

const STATUSES = ['Received', 'Reviewing', 'Approved', 'Rejected'];
const STEPS = ['Personal', 'Contact', 'Review'];
const FIELDS = [
  [{ k: 'last', l: 'Last name', r: 1 }, { k: 'first', l: 'First name', r: 1 }, { k: 'mid', l: 'Middle name' }, { k: 'dob', l: 'Date of birth', t: 'date', r: 1 },
   { k: 'sex', l: 'Sex', s: ['Male', 'Female'], r: 1 }, { k: 'civil', l: 'Civil status', s: ['Single', 'Married', 'Widowed', 'Separated'], r: 1 }],
  [{ k: 'mobile', l: 'Mobile number', t: 'tel', r: 1, p: '09XXXXXXXXX', re: /^09[0-9]{9}$/, m: 'Must be 11 digits and start with 09.' },
   { k: 'email', l: 'Email', t: 'email', r: 1, re: /^[^@\s]+@[^@\s]+\.[^@\s]+$/, m: 'Enter a valid email address.' },
   { k: 'addr', l: 'Address (house no., street)', r: 1 }, { k: 'brgy', l: 'Barangay', r: 1 }, { k: 'city', l: 'City / Municipality', r: 1 }, { k: 'prov', l: 'Province', r: 1 }]
];
const LAB = {}; FIELDS.forEach(g => g.forEach(f => LAB[f.k] = f.l));

let me = null, view = '';
let LOGIN_LEAD = 'Log in with your account.';
function setView(v) { view = v; render(); }

// ---------- login ----------
function viewLogin() {
  const err = h('div', { class: 'err', role: 'alert' });
  const u = h('input', { id: 'u', autocomplete: 'username' }), p = h('input', { id: 'p', type: 'password', autocomplete: 'current-password' });
  app.append(
    h('h2', {}, 'Log in'),
    h('p', { class: 'lead' }, LOGIN_LEAD),
    h('form', { class: 'card narrow', novalidate: true, onsubmit: async e => {
      e.preventDefault(); err.textContent = '';
      try { me = await api('POST', '/api/login', { username: u.value, password: p.value }); view = ''; render(); } catch (x) { err.textContent = x.message; }
    } }, h('label', { for: 'u' }, 'Username'), u, h('label', { for: 'p' }, 'Password'), p, err,
      h('div', { class: 'actions end' }, h('button', { class: 'btn p', type: 'submit' }, 'Log in')))
  );
}
async function logout() { try { await api('POST', '/api/logout'); } catch (e) {} me = null; view = ''; render(); }

// ---------- account ----------
function viewAcct() {
  const o = h('input', { id: 'o', type: 'password', autocomplete: 'current-password' }), n = h('input', { id: 'n', type: 'password', autocomplete: 'new-password' });
  const msg = h('div', { class: 'err', role: 'alert' });
  app.append(h('h2', {}, 'Hello, ' + me.name + '!'), h('p', { class: 'lead' }, 'Username: ' + me.username),
    h('form', { class: 'card narrow', novalidate: true, onsubmit: async e => {
      e.preventDefault(); msg.className = 'err'; msg.textContent = '';
      try { await api('POST', '/api/password', { old: o.value, new: n.value }); msg.className = 'ok'; msg.textContent = 'Password changed.'; o.value = n.value = ''; }
      catch (x) { msg.textContent = x.message; }
    } }, h('h3', {}, 'Change password'), h('label', { for: 'o' }, 'Current password'), o,
      h('label', { for: 'n' }, 'New password (at least 8 characters)'), n, msg,
      h('div', { class: 'actions end' }, h('button', { class: 'btn p', type: 'submit' }, 'Save'))),
    h('button', { class: 'btn s', onclick: logout }, 'Log out'));
}
