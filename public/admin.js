'use strict';
LOGIN_LEAD = 'Administrator access only.';

function render() {
  nav.replaceChildren(); app.replaceChildren();
  if (!me) return viewLogin();
  if (me.role !== 'admin') {
    app.append(h('h2', {}, 'This is not an admin account'), h('p', { class: 'lead' }, 'Applications are made on the main page.'),
      h('a', { class: 'btn p', href: '/' }, 'Go to the application page'), ' ', h('button', { class: 'btn s', onclick: logout }, 'Log out'));
    return;
  }
  const tabs = [['dash', 'Dashboard'], ['acct', 'Account']];
  if (!tabs.some(t => t[0] === view)) view = tabs[0][0];
  tabs.forEach(t => nav.append(h('button', { role: 'tab', 'aria-selected': String(view === t[0]), onclick: () => setView(t[0]) }, t[1])));
  ({ dash: viewDash, acct: viewAcct })[view]();
  window.scrollTo(0, 0);
}

// ---------- admin dashboard ----------
async function viewDash() {
  app.append(h('h2', {}, 'Dashboard'));
  const box = h('div', {}, 'Loading...'); app.append(box);
  let list; try { list = await api('GET', '/api/applications'); } catch (x) { box.textContent = x.message; return; }
  box.replaceChildren();
  const stats = h('div', { class: 'stats' }), tableBox = h('div', { class: 'scroll' });
  const q = h('input', { type: 'search', placeholder: 'Search by name, ref, service or mobile', 'aria-label': 'Search' });
  const sel = h('select', { 'aria-label': 'Filter by status' }, h('option', { value: '' }, 'All statuses'), STATUSES.map(s => h('option', { value: s }, s)));
  box.append(stats, h('div', { class: 'tools' }, q, sel), tableBox);
  const drawStats = () => {
    stats.replaceChildren(h('div', { class: 'stat' }, h('b', {}, String(list.length)), h('span', {}, 'Total applications')));
    STATUSES.forEach(s => stats.append(h('div', { class: 'stat' }, h('b', {}, String(list.filter(a => a.status === s).length)), h('span', {}, s))));
  };
  const patch = async (a, body, el) => {
    try { Object.assign(a, await api('PATCH', '/api/applications/' + a.ref, body)); drawStats(); return true; }
    catch (x) { alert(x.message); if (el && body.status) el.value = a.status; return false; }
  };
  const draw = () => {
    const t = q.value.trim().toLowerCase(), f = sel.value;
    const rows = list.filter(a => (!f || a.status === f) && (!t || [a.ref, a.type, a.data.first, a.data.last, a.data.mobile].join(' ').toLowerCase().includes(t)));
    const tb = h('tbody');
    rows.forEach(a => {
      const dr = h('tr', { class: 'detail', hidden: true }), rr = h('tr', { class: 'detail', hidden: true });
      const s = h('select', { 'aria-label': 'Status of ' + a.ref, onchange: () => patch(a, { status: s.value }, s) },
        STATUSES.map(o => h('option', { value: o, selected: o === a.status }, o)));
      const labMap = labelsFor(a.type);
      const dl = h('dl', { class: 'review' }); Object.keys(labMap).forEach(k => { if (a.data[k]) dl.append(h('dt', {}, labMap[k]), h('dd', {}, a.data[k])); });
      dr.append(h('td', { colspan: '6' }, dl));
      const note = h('textarea', { rows: '2', 'aria-label': 'Remarks', placeholder: 'Write a remark. The customer sees it when they track their application.' }, a.note || '');
      const ok = h('span', { class: 'ok' }), hint = h('div', { class: 'hint' });
      const showRemark = () => { hint.textContent = a.note ? 'Remarks: ' + a.note : ''; };
      showRemark();
      rr.append(h('td', { colspan: '6' }, h('label', {}, 'Remarks for ' + a.ref), note,
        h('div', { class: 'actions start' }, h('button', { class: 'go', type: 'button', onclick: async () => { ok.textContent = ''; if (await patch(a, { note: note.value })) { ok.textContent = 'Saved'; showRemark(); } } }, 'Save remarks'), ok)));
      const toggle = (row, other) => { other.hidden = true; row.hidden = !row.hidden; };
      tb.append(h('tr', {}, h('td', {}, h('b', {}, a.ref)), h('td', {}, (a.data.first || '') + ' ' + (a.data.last || ''), hint),
        h('td', {}, a.type), h('td', {}, a.data.mobile), h('td', {}, fmt(a.at)),
        h('td', {}, s, h('div', { class: 'btns' },
          h('button', { class: 'go alt', type: 'button', onclick: () => toggle(dr, rr) }, 'Details'),
          h('button', { class: 'go alt', type: 'button', onclick: () => { toggle(rr, dr); if (!rr.hidden) note.focus(); } }, 'Remarks'),
          h('button', { class: 'go danger', type: 'button', onclick: async () => {
            if (!confirm('Remove application ' + a.ref + ' (' + (a.data.first || '') + ' ' + (a.data.last || '') + ')? This cannot be undone.')) return;
            try { await api('DELETE', '/api/applications/' + a.ref); list = list.filter(x => x !== a); drawStats(); draw(); } catch (x) { alert(x.message); }
          } }, 'Remove')))), dr, rr);
    });
    tableBox.replaceChildren(h('table', {}, h('thead', {}, h('tr', {}, ['Ref', 'Name', 'Service', 'Mobile', 'Date', 'Status'].map(c => h('th', {}, c)))), tb));
    if (!rows.length) tableBox.append(h('p', { class: 'hint pad' }, list.length ? 'No applications match your search.' : 'No applications yet.'));
  };
  q.addEventListener('input', draw); sel.addEventListener('change', draw); drawStats(); draw();
}

(async () => { try { me = await api('GET', '/api/me'); } catch (e) { me = null; } render(); })();
