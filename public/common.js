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

const FULL_REG_TYPES = new Set(['SSS - New Registration', 'Pag-IBIG - New Registration']);
function isFullReg(type) { return FULL_REG_TYPES.has(type); }
const SSS_STEPS = ['Personal', 'Parents', 'Beneficiaries & Purpose', 'Review'];
const SSS_SECTIONS = [
  [
    {
      title: 'Personal Information',
      fields: [
        { k: 'last', l: 'Last Name', r: 1 },
        { k: 'first', l: 'First Name', r: 1 },
        { k: 'mid', l: 'Middle Name' },
        { k: 'dob', l: 'Bday (Date of Birth)', t: 'date', r: 1 },
        { k: 'sex', l: 'Gender', s: ['Male', 'Female'], r: 1 },
        { k: 'civil', l: 'Status', s: ['Single', 'Married', 'Widowed', 'Separated'], r: 1 },
        { k: 'nationality', l: 'Nationality', r: 1, p: 'e.g. Filipino' },
        { k: 'religion', l: 'Religion', r: 1 },
        { k: 'height', l: 'Height', r: 1, p: 'e.g. 165 cm or 5\'5"' },
        { k: 'weight', l: 'Weight', r: 1, p: 'e.g. 60 kg' },
        { k: 'pob', l: 'Place of Birth', r: 1 },
        { k: 'addr', l: 'Address with Brgy', r: 1, p: 'House no., Street, Barangay, City, Province' },
        { k: 'mobile', l: 'Cel / Tel No.', t: 'tel', r: 1, p: '09XXXXXXXXX or landline', re: /^[0-9+\-\s()]{7,20}$/, m: 'Enter a valid cellphone or telephone number.' },
        { k: 'email', l: 'Email', t: 'email', r: 1, re: /^[^@\s]+@[^@\s]+\.[^@\s]+$/, m: 'Enter a valid email address.' }
      ]
    }
  ],
  [
    {
      title: 'Complete Name of Father',
      fields: [
        { k: 'father_last', l: 'Father Last Name', r: 1 },
        { k: 'father_first', l: 'Father First Name', r: 1 },
        { k: 'father_mid', l: 'Father Middle Name' },
        { k: 'father_suffix', l: 'Father Suffix (Jr., Sr., etc.)', p: 'Optional' },
        { k: 'father_dob', l: 'Father Bdate', t: 'date', r: 1 }
      ]
    },
    {
      title: 'Complete Maiden Name of Mother',
      fields: [
        { k: 'mother_last', l: 'Mother Last Name', r: 1 },
        { k: 'mother_first', l: 'Mother First Name', r: 1 },
        { k: 'mother_mid', l: 'Mother Middle Name' },
        { k: 'mother_suffix', l: 'Mother Suffix (Jr., Sr., etc.)', p: 'Optional' },
        { k: 'mother_dob', l: 'Mother Bdate', t: 'date', r: 1 }
      ]
    }
  ],
  [
    {
      title: 'Beneficiaries',
      fields: [
        { k: 'spouse_name', l: 'Maiden Name ng Asawa (kung kasal)', p: 'Optional' },
        { k: 'spouse_dob', l: 'Asawa Bday', t: 'date' }
      ]
    },
    {
      title: 'Mga Anak at Bday',
      fields: [
        { k: 'child_1', l: '1. Anak at Bday', p: 'Full name - YYYY-MM-DD (optional)' },
        { k: 'child_2', l: '2. Anak at Bday', p: 'Full name - YYYY-MM-DD (optional)' },
        { k: 'child_3', l: '3. Anak at Bday', p: 'Full name - YYYY-MM-DD (optional)' }
      ]
    },
    {
      title: 'Mga Kapatid at Bday (18 below)',
      fields: [
        { k: 'sibling_1', l: '1. Kapatid at Bday', p: 'Full name - YYYY-MM-DD (optional)' },
        { k: 'sibling_2', l: '2. Kapatid at Bday', p: 'Full name - YYYY-MM-DD (optional)' }
      ]
    },
    {
      title: 'Purpose of Application?',
      fields: [
        { k: 'purpose', l: 'Purpose of Application', radio: ['For Employment', 'Self Employed'], r: 1 },
        { k: 'business', l: 'Business (If Self-Employed)', showWhen: { k: 'purpose', v: 'Self Employed' }, rWhen: 1 },
        { k: 'monthly_income', l: 'Estimated Monthly Income (If Self-Employed)', p: 'e.g. PHP 15,000', showWhen: { k: 'purpose', v: 'Self Employed' }, rWhen: 1 }
      ]
    }
  ]
];

const TIN_TYPE = 'TIN (BIR) - TIN New Member with ID';
const TIN_STEPS = ['Personal', 'Family & Contact', 'Review'];
const TIN_SECTIONS = [
  [
    {
      title: 'Personal Information',
      fields: [
        { k: 'last', l: 'Last Name', r: 1 },
        { k: 'first', l: 'First Name', r: 1 },
        { k: 'mid', l: 'Middle Name' },
        { k: 'dob', l: 'Birthdate', t: 'date', r: 1 },
        { k: 'civil', l: 'Status', s: ['Single', 'Married', 'Widowed', 'Separated'], r: 1 },
        { k: 'sex', l: 'Gender', s: ['Male', 'Female'], r: 1 },
        { k: 'pob', l: 'Birthplace', r: 1 }
      ]
    }
  ],
  [
    {
      title: 'Family & Contact',
      fields: [
        { k: 'father_name', l: "Father's Name", r: 1 },
        { k: 'mother_name', l: "Mother's Name", r: 1 },
        { k: 'spouse_name', l: 'Spouse Name', p: 'Optional (if married)' },
        { k: 'mobile', l: 'CP Number', t: 'tel', r: 1, p: '09XXXXXXXXX', re: /^[0-9+\-\s()]{7,20}$/, m: 'Enter a valid cellphone number.' },
        { k: 'email', l: 'Email', t: 'email', r: 1, re: /^[^@\s]+@[^@\s]+\.[^@\s]+$/, m: 'Enter a valid email address.' },
        { k: 'addr', l: 'Complete Address', r: 1, p: 'House no., Street, Barangay, City, Province' }
      ]
    }
  ]
];

const PH_TYPE = 'PhilHealth - New Member';
const PH_STEPS = ['Personal', 'Address', 'Parents', 'Review'];
const PH_SECTIONS = [
  [
    {
      title: 'Personal Information',
      fields: [
        { k: 'last', l: 'Last Name', r: 1 },
        { k: 'first', l: 'First Name', r: 1 },
        { k: 'suffix', l: 'Suffix', p: 'Jr., Sr., III (optional)' },
        { k: 'mid', l: 'Middle Name' },
        { k: 'dob', l: 'Bday', t: 'date', r: 1 },
        { k: 'pob', l: 'Bplace', r: 1 },
        { k: 'sex', l: 'Sex', s: ['Male', 'Female'], r: 1 },
        { k: 'civil', l: 'Status', s: ['Single', 'Married', 'Widowed', 'Separated'], r: 1 },
        { k: 'mobile', l: 'CP #', t: 'tel', r: 1, p: '09XXXXXXXXX', re: /^[0-9+\-\s()]{7,20}$/, m: 'Enter a valid cellphone number.' }
      ]
    }
  ],
  [
    {
      title: 'Complete Address',
      fields: [
        { k: 'house_purok', l: 'House # / Purok', r: 1 },
        { k: 'street', l: 'Street', p: 'Optional' },
        { k: 'subdivision', l: 'Subdivision', p: 'Optional' },
        { k: 'brgy', l: 'Barangay', r: 1 },
        { k: 'city', l: 'Municipality', r: 1 },
        { k: 'prov', l: 'City / Province', r: 1 },
        { k: 'zipcode', l: 'Zipcode', r: 1, p: 'e.g. 1000', re: /^[0-9]{4}$/, m: 'Enter a 4-digit zipcode.' }
      ]
    }
  ],
  [
    {
      title: 'Mother Maiden Info',
      fields: [
        { k: 'mother_last', l: 'Mother Last Name', r: 1 },
        { k: 'mother_first', l: 'Mother First Name', r: 1 },
        { k: 'mother_mid', l: 'Mother Middle Name' }
      ]
    },
    {
      title: 'Father Info',
      fields: [
        { k: 'father_last', l: 'Father Last Name', r: 1 },
        { k: 'father_first', l: 'Father First Name', r: 1 },
        { k: 'father_mid', l: 'Father Middle Name' }
      ]
    }
  ]
];

const VERIFY_TYPES = new Set(['SSS - SSS # Verify']);
const VERIFY_STEPS = ['Details', 'Review'];
const VERIFY_SECTIONS = [
  [
    {
      title: 'Verification Details',
      fields: [
        { k: 'first', l: 'First Name', r: 1 },
        { k: 'mid', l: 'Middle Name' },
        { k: 'last', l: 'Last Name', r: 1 },
        { k: 'dob', l: 'Birthdate', t: 'date', r: 1 }
      ]
    }
  ]
];

const LAB = {};
FIELDS.forEach(g => g.forEach(f => LAB[f.k] = f.l));
const SSS_LAB = {};
SSS_SECTIONS.forEach(step => step.forEach(sec => sec.fields.forEach(f => SSS_LAB[f.k] = f.l)));
const TIN_LAB = {};
TIN_SECTIONS.forEach(step => step.forEach(sec => sec.fields.forEach(f => TIN_LAB[f.k] = f.l)));
const PH_LAB = {};
PH_SECTIONS.forEach(step => step.forEach(sec => sec.fields.forEach(f => PH_LAB[f.k] = f.l)));
const VERIFY_LAB = {};
VERIFY_SECTIONS.forEach(step => step.forEach(sec => sec.fields.forEach(f => VERIFY_LAB[f.k] = f.l)));
function labelsFor(type) {
  if (isFullReg(type)) return SSS_LAB;
  if (type === TIN_TYPE) return TIN_LAB;
  if (type === PH_TYPE) return PH_LAB;
  if (VERIFY_TYPES.has(type)) return VERIFY_LAB;
  return LAB;
}
function formConfigFor(type) {
  if (isFullReg(type)) return { steps: SSS_STEPS, sections: SSS_SECTIONS, lead: 'FILL OUT FORM CORRECTLY — Fields marked * are required.' };
  if (type === TIN_TYPE) return { steps: TIN_STEPS, sections: TIN_SECTIONS, lead: 'Fields marked * are required.' };
  if (type === PH_TYPE) return { steps: PH_STEPS, sections: PH_SECTIONS, lead: 'Fields marked * are required.' };
  if (VERIFY_TYPES.has(type)) return { steps: VERIFY_STEPS, sections: VERIFY_SECTIONS, lead: 'Fields marked * are required.' };
  return { steps: STEPS, sections: FIELDS.map(fsList => [{ title: '', fields: fsList }]), lead: 'Fields marked * are required.' };
}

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
