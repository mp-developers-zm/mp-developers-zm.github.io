// Sign-in, like the Bandachi system: tap your name, then type your 5-digit PIN on the keypad.
// The very first time, the setup code creates the admin account. After 15 quiet minutes the
// screen locks and asks for the PIN again (checked on the device, so it works offline).
import { signIn, bootstrap, currentUser } from '../core/auth.js';
import { cachedPeople, fetchPeople, checkPinHere } from '../core/cloud.js';
import { shake, successCheck } from '../core/ui.js';
import { esc } from '../core/util.js';
import { pinPad, tooEasy } from './pin-pad.js';

const initials = (n) => String(n || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const first = (n) => String(n || '').split(' ')[0];

function gate() {
  const wrap = document.createElement('div');
  wrap.className = 'gate-wrap';
  wrap.innerHTML = `<div class="gate-field" aria-hidden="true"><i></i><i></i><i></i></div><div class="gate"><div class="gate-panel">
    <div class="gate-logos"><img src="assets/ribbox_dark.png" alt="Ribbox Medicals and Equipment"><span></span><img src="assets/mulaz_dark.png" alt="Mulaz WoodCraft"></div>
    <p class="gate-tag">Medical supplies and fine woodcraft, run from one place.</p><div class="gate-step"></div>
    <p class="gate-credit">Developed by <img src="assets/isell_logo.webp" alt="iSell"> Powered by <img src="assets/mp_logo.webp" alt="M&amp;P Developers"></p></div></div>`;
  document.body.appendChild(wrap);
  return { wrap, step: wrap.querySelector('.gate-step') };
}
const leave = (wrap, then) => { wrap.classList.add('out'); setTimeout(() => { wrap.remove(); then(); }, 320); };

// A setup link (#setup=CODE&n=NAME&u=PHONE) opens setup already filled in. It sits after the #,
// so it never reaches a server, and it is wiped from the address at once.
function setupFromLink() {
  if (!/^#setup=/.test(location.hash)) return null;
  const q = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, '', location.pathname + location.search);
  const code = (q.get('setup') || '').toUpperCase();
  return /^[A-Z0-9-]{8,24}$/.test(code) ? { code, name: (q.get('n') || '').slice(0, 120), login: (q.get('u') || '').slice(0, 200) } : null;
}

export function showSignIn(onDone, notice = '') {
  const { wrap, step } = gate();
  const link = setupFromLink();
  let people = cachedPeople(); let loaded = false;

  const pick = (msg = notice) => {
    notice = '';
    if (!people.length) {
      step.innerHTML = loaded ? '<h1>Welcome</h1><p class="muted">No one has an account yet. The owner sets up the system first.</p>'
        : `<h1>Sign in</h1><p class="muted">${navigator.onLine ? 'Getting the list of people…' : 'Connect to the internet to sign in.'}</p><div class="gate-spin" aria-hidden="true"></div>`;
      step.innerHTML += `
        <button class="link-btn gate-setup" type="button">First time? Set up the system</button>`;
    } else {
      step.innerHTML = `<h1>Who is signing in?</h1><p class="muted">Tap your name, then type your 5-digit PIN.</p>${msg ? `<p class="gate-msg">${esc(msg)}</p>` : ''}
        <div class="gate-people">${people.map((p, i) => `<button class="gate-person" style="--i:${i}" data-u="${esc(p.id)}"><span class="av">${esc(initials(p.name))}</span><b>${esc(p.name)}</b><small>${esc(p.role || '')}</small></button>`).join('')}</div>`;
      step.querySelectorAll('.gate-person').forEach((b) => (b.onclick = () => who(people.find((p) => p.id === b.dataset.u))));
    }
    step.querySelector('.gate-setup')?.addEventListener('click', () => setup({ code: '', name: '', login: '' }));
  };

  const who = (p) => {
    // An account that has never chosen a PIN goes to setup once; after that the PIN is kept on the server for good.
    if (p.setup) { setup({ code: '', name: p.name, login: '' }, `${first(p.name)}, you haven't chosen your PIN yet. Enter the setup code and your phone number to choose it. You only do this once.`); return; }
    const pad = pinPad(step, { title: `Welcome, ${first(p.name)}`, sub: 'Type your 5-digit PIN.', onBack: () => pick(),
      onPin: async (pin) => {
        pad.say('<span class="shimmer-text">Checking…</span>', true);
        const r = await signIn(p.id, pin);
        if (!r.ok) return r.msg;
        pad.say(`${successCheck(26)} Signed in`, true);
        setTimeout(() => leave(wrap, () => onDone(r)), 450);
        return '';
      } });
  };

  // First admin: name and phone, then choose a PIN twice.
  const setup = (pre, note = '') => {
    step.innerHTML = `<button class="btn ghost sm gate-back" type="button">← Back</button><h1>${note ? 'Choose your PIN' : 'Set up the system'}</h1><p class="muted">${esc(note) || (pre.code ? 'Your details are filled in. Check them, then choose your PIN.' : 'Use the one-time setup code to create the admin account.')}</p>
      <form class="gate-form" novalidate>
        <div class="fld" id="f-code"><label for="g-code">Setup code</label><input id="g-code" autocomplete="off" autocapitalize="characters" maxlength="24" placeholder="RM-XXXX-XXXX-XXXX" value="${esc(pre.code)}"></div>
        <div class="fld" id="f-name"><label for="g-name">Full name</label><input id="g-name" autocomplete="name" maxlength="120" value="${esc(pre.name)}"></div>
        <div class="fld" id="f-login"><label for="g-login">Phone number</label><input id="g-login" type="tel" inputmode="tel" autocomplete="tel" maxlength="40" placeholder="097 000 0000" value="${esc(pre.login)}"></div>
        <p class="gate-msg" aria-live="polite"></p><button class="btn">Choose my PIN</button></form>`;
    step.querySelector('.gate-back').onclick = () => pick();
    const f = step.querySelector('form'); const val = (id) => f.querySelector('#' + id).value.trim(); const msg = f.querySelector('.gate-msg');
    const bad = (id, t) => { shake(f.querySelector('#f-' + id)); msg.textContent = t; };
    f.onsubmit = (e) => {
      e.preventDefault();
      if (!val('g-code')) return bad('code', 'Enter the setup code.');
      if (val('g-name').length < 2) return bad('name', 'Enter the full name.');
      if (val('g-login').replace(/\D/g, '').length < 9 && !val('g-login').includes('@')) return bad('login', 'Enter the phone number.');
      choosePin({ code: val('g-code'), name: val('g-name'), login: val('g-login') });
    };
  };
  const choosePin = (who0) => {
    let firstPin = '';
    const pad = pinPad(step, { title: `${first(who0.name)}, choose your PIN`, sub: 'Five digits only you know. You will type it each time you sign in.', onBack: () => setup(who0),
      onPin: async (pin) => {
        if (!firstPin) { if (tooEasy(pin)) return 'Too easy to guess. Pick another five digits.'; firstPin = pin; pad.title('Type it once more'); return ''; }
        if (pin !== firstPin) { firstPin = ''; pad.title(`${first(who0.name)}, choose your PIN`); return 'Those did not match. Start again.'; }
        pad.say('<span class="shimmer-text">Setting up…</span>', true);
        const made = await bootstrap({ ...who0, pin });
        if (!made.ok) { firstPin = ''; pad.title(`${first(who0.name)}, choose your PIN`); return made.msg; }
        const r = await signIn(made.id, pin);
        if (!r.ok) return r.msg;
        pad.say(`${successCheck(26)} You're in`, true);
        setTimeout(() => leave(wrap, () => onDone(r)), 450);
        return '';
      } });
  };

  if (link) setup(link); else pick();
  fetchPeople().then((fresh) => {
    if (!fresh) return;
    const changed = JSON.stringify(fresh) !== JSON.stringify(people) || !loaded; people = fresh; loaded = true;
    if (changed && !link && wrap.isConnected && !step.querySelector('.pad-keys, form')) pick();
  });
}

// Screen lock after 15 quiet minutes.
export function showLock(onUnlock, onSignOut) {
  const u = currentUser();
  const { wrap, step } = gate();
  let wrong = 0;
  pinPad(step, { title: `Welcome back, ${first(u.name)}`, sub: 'The screen locked after 15 quiet minutes. Type your PIN.', backLabel: 'Not you? Sign out', onBack: () => { wrap.remove(); onSignOut(); },
    onPin: async (pin) => {
      let ok = await checkPinHere(pin);
      if (!ok && navigator.onLine) ok = (await signIn(u.id, pin)).ok;
      if (!ok) { wrong += 1; if (wrong >= 5) { wrap.remove(); onSignOut(); return ''; } return 'That PIN is not right.'; }
      leave(wrap, onUnlock); return '';
    } });
}
