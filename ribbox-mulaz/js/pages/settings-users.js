// Settings tabs that talk to the server: worker accounts (admin) and "My PIN" (everyone).
import { ROLES, listUsers, createUser, resetPin, setActive, updateUser, currentUser, changeMyPin } from '../core/auth.js';
import { tooEasy } from './pin-pad.js';
import { shownLogin } from '../core/cloud.js';
import { formGrid, readCompanies, validate, table } from '../core/form.js';
import { modal, toast, shake, dropdown, skeleton, successCheck } from '../core/ui.js';
import { formData, esc } from '../core/util.js';
import { coChip } from './kit.js';

const offline = () => { if (navigator.onLine) return false; toast('You need internet to manage accounts', 'err'); return true; };
const pinField = (name, label, hint = 'Five digits. Tell the worker privately; they can change it in Settings.') => ({ name, label, type: 'password', required: true, hint });
// PIN boxes open the number keyboard on phones and take 5 digits only.
const pinify = (root) => root.querySelectorAll('input[type=password]').forEach((i) => { i.inputMode = 'numeric'; i.maxLength = 5; i.autocomplete = 'off'; i.addEventListener('input', () => { i.value = i.value.replace(/\D/g, '').slice(0, 5); }); });
const pinBad = (pin) => (!/^\d{5}$/.test(pin) ? 'The PIN must be 5 digits' : tooEasy(pin) ? 'Too easy to guess. Pick another five digits' : '');

export async function users(box, redraw) {
  box.innerHTML = `<section class="card pad">${skeleton(5)}</section>`;
  let rows = [];
  try { rows = await listUsers(); } catch { box.innerHTML = '<section class="card pad"><p>Could not load accounts. Check the internet and open this tab again.</p></section>'; return; }
  box.innerHTML = `<section class="card pad"><div class="card-h"><h2>Worker accounts</h2><button class="btn sm" id="add">＋ Create account</button></div>
    ${table([{ key: 'name', label: 'Name' }, { key: (u) => shownLogin(u.email), label: 'Phone' }, { key: 'role', label: 'Role' }, { key: (u) => u.companies.map(coChip).join(' '), label: 'Companies', html: true },
      { key: (u) => (u.active ? '<span class="badge green">Active</span>' : '<span class="badge grey">Turned off</span>'), label: 'Status', html: true }], rows, { rowAttr: (u) => `data-open="${u.id}"` })}</section>
    <section class="card pad" style="margin-top:14px"><div class="card-h"><h2>What each role can open</h2></div><div class="roles">${Object.entries(ROLES).map(([, r]) => `<div><b>${esc(r.label)}</b><small>${r.pages === '*' ? 'Every screen, plus users and settings' : r.pages.filter((p) => !['doc', 'tender'].includes(p)).join(', ')}</small></div>`).join('')}</div>
    <p class="note" style="margin-top:12px">The database checks these rules on every save, so a worker cannot see salaries or another company's records even with technical tricks.</p></section>`;
  box.querySelector('#add').onclick = () => edit({});
  box.querySelector('tbody')?.addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-open]'); if (!tr) return; const u = rows.find((x) => x.id === tr.dataset.open);
    dropdown(tr.querySelector('td:last-child'), [{ label: 'Edit role and companies', run: () => edit(u) }, { label: 'Set a new PIN', run: () => reset(u) },
      { label: u.active ? 'Turn off account' : 'Turn on account', run: () => toggle(u) }]);
  });

  async function toggle(u) {
    if (offline()) return;
    if (u.id === currentUser().id) { toast('You cannot turn off your own account', 'err'); return; }
    const r = await setActive(u.id, !u.active);
    if (!r.ok) { toast(r.msg, 'err'); return; }
    toast(`${u.name} ${u.active ? 'turned off' : 'turned on'}`); redraw();
  }
  function reset(u) {
    const dlg = modal({ title: `New PIN for ${u.name}`, body: formGrid([pinField('pin', 'New PIN')]), actions: '<button class="btn ghost" value="cancel">Cancel</button><button class="btn" value="ok" id="ok"><span class="swap">Save PIN</span></button>' });
    pinify(dlg);
    dlg.querySelector('#ok').addEventListener('click', async (e) => {
      e.preventDefault(); if (offline()) return;
      const f = dlg.querySelector('form'); const pin = f.elements.pin.value; const bad = pinBad(pin);
      if (bad) { shake(f.querySelector('.fld'), bad); return; }
      const r = await resetPin(u.id, pin);
      if (!r.ok) { shake(f.querySelector('.fld'), r.msg); return; }
      dlg.close(); toast(`New PIN saved. Tell ${u.name.split(' ')[0]} privately.`);
    });
  }
  function edit(u) {
    const isNew = !u.id;
    const fields = [{ name: 'name', label: 'Full name', required: true }, ...(isNew ? [{ name: 'login', label: 'Phone number', required: true, hint: 'Their account is tied to this number.' }] : []),
      { name: 'role', label: 'Role', type: 'select', options: Object.entries(ROLES).map(([k, r]) => [k, r.label]) }, { name: 'companies', label: 'Can work on', type: 'companies' }, ...(isNew ? [pinField('pin', 'Starting PIN')] : [])];
    const dlg = modal({ title: isNew ? 'Create a worker account' : `Edit ${u.name}`, body: formGrid(fields, isNew ? { role: 'Sales', companies: ['rbx'] } : u),
      actions: `<button class="btn ghost" value="cancel">Cancel</button><button class="btn" value="ok" id="ok"><span class="swap">${isNew ? 'Create account' : 'Save'}</span></button>` });
    pinify(dlg);
    dlg.querySelector('#ok').addEventListener('click', async (e) => {
      e.preventDefault(); if (offline()) return;
      const f = dlg.querySelector('form'); if (!validate(f, shake)) return;
      const v = formData(f); v.companies = readCompanies(f);
      if (!v.companies.length) { shake(f.querySelector('fieldset'), 'Pick at least one company'); return; }
      const btn = dlg.querySelector('#ok'); btn.disabled = true;
      if (isNew) {
        const bad = pinBad(v.pin || ''); if (bad) { btn.disabled = false; shake(f.elements.pin.closest('.fld'), bad); return; }
        const r = await createUser({ name: v.name, login: v.login, pin: v.pin, role: v.role, companies: v.companies });
        btn.disabled = false;
        if (!r.ok) { shake(f.querySelector('.fld'), r.msg); return; }
        dlg.close(); toast(`Account ready. ${v.name} taps their name on the sign-in screen and types the PIN.`); redraw(); return;
      }
      if (u.id === currentUser().id && v.role !== 'Admin') { btn.disabled = false; toast('Keep your own account as Admin', 'err'); return; }
      try { await updateUser(u.id, { name: v.name, role: v.role, companies: v.companies }); } catch { btn.disabled = false; toast('Could not save. Check the internet.', 'err'); return; }
      dlg.close(); toast('Account saved'); redraw();
    });
  }
}

export function myPin(box) {
  box.innerHTML = `<form class="card pad" novalidate><div class="card-h"><h2>Change my PIN</h2></div>${formGrid([pinField('cur', 'Current PIN', ''), pinField('pin', 'New PIN', 'Five digits only you know.'), pinField('pin2', 'Type the new PIN again', '')])}
    <p class="si-msg" id="pmsg" aria-live="polite"></p><button class="btn" style="margin-top:8px">Change PIN</button></form>`;
  const f = box.querySelector('form'); pinify(f);
  f.onsubmit = async (e) => {
    e.preventDefault(); if (offline()) return;
    const pin = f.elements.pin.value; const bad = pinBad(pin);
    if (!/^\d{5}$/.test(f.elements.cur.value)) { shake(f.elements.cur.closest('.fld'), 'Type your current 5-digit PIN'); return; }
    if (bad) { shake(f.elements.pin.closest('.fld'), bad); return; }
    if (pin !== f.elements.pin2.value) { shake(f.elements.pin2.closest('.fld'), 'The two PINs do not match'); return; }
    const r = await changeMyPin(f.elements.cur.value, pin);
    if (!r.ok) { shake(f.elements.cur.closest('.fld'), r.msg); return; }
    f.reset(); box.querySelector('#pmsg').innerHTML = `${successCheck(24)} PIN changed. Use it next time you sign in.`;
  };
}
