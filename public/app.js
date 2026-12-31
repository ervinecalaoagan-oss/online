'use strict';
const SV = [
  ['SSS', ['New Registration', 'SSS # Verify'], '#2f6fd6'],
  ['Pag-IBIG', ['New Registration', 'Pag-IBIG # Verify', 'MDF Form'], '#e0a800'],
  ['PhilHealth', ['New Member', 'PH # Verify', 'PH Contributions'], '#2e9e5b'],
  ['PSA', ['Birth Certificate', 'Marriage Certificate', 'CENOMAR', 'Death Certificate', 'Pasilip'], '#9b4fd0'],
  ['TIN (BIR)', ['TIN New Member with ID', 'TIN Number', 'TIN # Verify', 'TIN Updating'], '#1f9d7a'],
  ['NBI / Police', ['NBI / Police Clearance'], '#7a3fc4'],
  ['DTI', ['DTI Permit'], '#2f9fd6']
];
let fs = { type: '', step: 0, data: {} }, doneRef = '', trackPrefill = '';
view = 'svc';

function render() {
  nav.replaceChildren(); app.replaceChildren();
  const hl = view === 'form' || view === 'done' ? 'svc' : view;
  [['svc', 'Services'], ['track', 'Track my application']].forEach(t =>
    nav.append(h('button', { role: 'tab', 'aria-selected': String(hl === t[0]), onclick: () => setView(t[0]) }, t[1])));
  ({ svc: viewSvc, track: viewTrack, form: viewForm, done: viewDone })[view]();
  window.scrollTo(0, 0);
}

// ---------- services ----------
function viewSvc() {
  app.append(h('h2', {}, 'Choose a service'), h('p', { class: 'lead' }, 'Click “Click me” on the service you need. You will fill out a short form in three steps and receive a reference number.'));
  const box = h('div', { class: 'svc' });
  SV.forEach(s => {
    const c = h('div', { class: 'svcc' }, h('h3', {}, s[0]));
    c.style.setProperty('--c', s[2]);
    s[1].forEach(i => c.append(h('div', { class: 'item' }, h('span', {}, i),
      h('button', { class: 'go', type: 'button', onclick: () => { fs = { type: s[0] + ' - ' + i, step: 0, data: {} }; setView('form'); } }, 'Click me'))));
    box.append(c);
  });
  app.append(box);
}

// ---------- form ----------
function viewForm() {
  const st = fs, isSSS = st.type === SSS_TYPE;
  const steps = isSSS ? SSS_STEPS : STEPS;
  const stepSections = isSSS ? SSS_SECTIONS : FIELDS.map(fsList => [{ title: '', fields: fsList }]);
  const labMap = labelsFor(st.type);
  const ins = {}, errs = {}, wrappers = {}, last = steps.length - 1;
  app.append(h('h2', {}, st.type), h('p', { class: 'lead' }, isSSS ? 'FILL OUT FORM CORRECTLY — Fields marked * are required.' : 'Fields marked * are required.'),
    h('ol', { class: 'steps' }, steps.map((s, i) => h('li', { class: i < st.step ? 'done' : i === st.step ? 'now' : '' }, h('span', {}, s)))));
  const form = h('form', { class: 'card', novalidate: true }), msg = h('div', { class: 'err', role: 'alert' }),
    hp = h('input', { class: 'hp', name: 'website', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' });
  let agree = null;
  const activeFields = [];
  const getVal = k => {
    const inp = ins[k];
    if (!inp) return st.data[k] || '';
    if (Array.isArray(inp)) { const ck = inp.find(el => el.checked); return ck ? ck.value : ''; }
    return inp.value.trim();
  };
  const syncConditional = () => {
    activeFields.forEach(f => {
      if (!f.showWhen) return;
      const show = getVal(f.showWhen.k) === f.showWhen.v;
      wrappers[f.k].hidden = !show;
      if (!show && ins[f.k]) { ins[f.k].value = ''; errs[f.k].textContent = ''; ins[f.k].classList.remove('invalid'); }
    });
  };
  if (st.step < last) {
    stepSections[st.step].forEach((sec, si) => {
      if (sec.title) form.append(h('h3', { class: si === 0 ? 'fsec first' : 'fsec' }, sec.title));
      const g = h('div', { class: 'grid' });
      sec.fields.forEach(f => {
        activeFields.push(f);
        const id = 'f_' + f.k, v = st.data[f.k] || '';
        errs[f.k] = h('div', { class: 'err' });
        let wrap;
        if (f.radio) {
          const radios = [];
          const box = h('div', { class: 'radios', role: 'radiogroup', 'aria-label': f.l }, f.radio.map(opt => {
            const rid = id + '_' + opt.replace(/\W+/g, '_').toLowerCase();
            const r = h('input', { id: rid, type: 'radio', name: f.k, value: opt, checked: opt === v, onchange: syncConditional });
            radios.push(r);
            return h('label', { class: 'radio', for: rid }, r, h('span', {}, opt));
          }));
          ins[f.k] = radios;
          wrap = h('div', { class: 'span2' }, h('label', {}, f.l + (f.r ? ' *' : '')), box, errs[f.k]);
        } else {
          const inp = f.s ? h('select', { id }, h('option', { value: '' }, 'Select'), f.s.map(o => h('option', { value: o, selected: o === v }, o)))
            : h('input', { id, type: f.t || 'text', value: v, placeholder: f.p });
          ins[f.k] = inp;
          wrap = h('div', { class: f.showWhen ? 'subbox' : '' }, h('label', { for: id }, f.l + ((f.r || f.rWhen) ? ' *' : '')), inp, errs[f.k]);
        }
        wrappers[f.k] = wrap;
        g.append(wrap);
      });
      form.append(g);
    });
    syncConditional();
  } else {
    const dl = h('dl', { class: 'review' });
    Object.keys(labMap).forEach(k => { if (st.data[k]) dl.append(h('dt', {}, labMap[k]), h('dd', {}, st.data[k])); });
    agree = h('input', { type: 'checkbox', id: 'agree' });
    form.append(dl, h('label', { class: 'check', for: 'agree' }, agree, h('span', {}, 'I confirm that all the information I provided is true and complete. I understand that giving false information may have legal consequences.')));
  }
  const collect = () => { activeFields.forEach(f => { st.data[f.k] = getVal(f.k); }); };
  form.append(msg, hp, h('div', { class: 'actions' },
    h('button', { class: 'btn s', type: 'button', onclick: () => { collect(); if (st.step === 0) setView('svc'); else { st.step--; render(); } } }, st.step === 0 ? 'Cancel' : 'Back'),
    h('button', { class: 'btn p', type: 'submit' }, st.step === last ? 'Submit application' : 'Next')));
  form.addEventListener('submit', async e => {
    e.preventDefault(); msg.textContent = '';
    if (st.step < last) {
      collect(); let first = null;
      activeFields.forEach(f => {
        if (f.showWhen && getVal(f.showWhen.k) !== f.showWhen.v) { errs[f.k].textContent = ''; return; }
        const v = st.data[f.k] || ''; let m = '';
        const req = f.r || (f.rWhen && f.showWhen && getVal(f.showWhen.k) === f.showWhen.v);
        if (req && !v) m = 'This field is required.'; else if (v && f.re && !f.re.test(v)) m = f.m;
        errs[f.k].textContent = m;
        if (!Array.isArray(ins[f.k])) ins[f.k].classList.toggle('invalid', !!m);
        if (m && !first) first = Array.isArray(ins[f.k]) ? ins[f.k][0] : ins[f.k];
      });
      if (first) return first.focus();
      st.step++; render();
    } else {
      if (!agree.checked) { msg.textContent = 'Please tick the box to continue.'; return; }
      try { const r = await api('POST', '/api/applications', { type: st.type, data: st.data, website: hp.value }); doneRef = r.ref; fs = { type: '', step: 0, data: {} }; setView('done'); }
      catch (x) { msg.textContent = x.message; }
    }
  });
  app.append(form);
}
function viewDone() {
  app.append(h('div', { class: 'card' }, h('h2', {}, 'Your application has been sent'),
    h('p', { class: 'lead' }, 'Save this reference number. Use it in “Track my application” to check your status.'),
    h('div', { class: 'ref' }, doneRef),
    h('div', { class: 'actions start' }, h('button', { class: 'btn p', onclick: () => { trackPrefill = doneRef; setView('track'); } }, 'Check status'), h('button', { class: 'btn s', onclick: () => setView('svc') }, 'Apply for another service'))));
}

// ---------- track by reference number ----------
function viewTrack() {
  app.append(h('h2', {}, 'Track my application'), h('p', { class: 'lead' }, 'Enter the reference number you received after applying.'));
  const q = h('input', { id: 'q', placeholder: 'e.g. MJ-1A2B3C', autocomplete: 'off', value: trackPrefill });
  const out = h('div', {}), err = h('div', { class: 'err', role: 'alert' });
  const go = async () => {
    err.textContent = ''; out.replaceChildren();
    const ref = q.value.trim().toUpperCase();
    if (!ref) { err.textContent = 'Enter your reference number.'; return; }
    try {
      const a = await api('GET', '/api/track/' + encodeURIComponent(ref)), order = ['Received', 'Reviewing', 'Approved'], idx = order.indexOf(a.status);
      out.append(h('div', { class: 'card' },
        h('div', { class: 'item' }, h('b', {}, a.ref), h('span', { class: 'badge s-' + a.status }, a.status)),
        h('div', {}, a.type), h('div', { class: 'hint' }, 'Applicant: ' + (a.name || '') + ' | Submitted: ' + fmt(a.at)),
        idx >= 0 ? h('ol', { class: 'tl' }, order.map((s, i) => h('li', { class: i <= idx ? 'done' : '' }, s))) : null,
        a.note ? h('p', {}, 'Remarks from Mary Jane: ' + a.note) : null));
    } catch (x) { err.textContent = x.message; }
  };
  app.append(h('form', { class: 'card narrow', novalidate: true, onsubmit: e => { e.preventDefault(); go(); } },
    h('label', { for: 'q' }, 'Reference number'), q, err, h('div', { class: 'actions end' }, h('button', { class: 'btn p', type: 'submit' }, 'Search'))), out);
  if (trackPrefill) { go(); trackPrefill = ''; }
}

render();
