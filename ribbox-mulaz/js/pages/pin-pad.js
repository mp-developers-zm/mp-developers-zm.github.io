// The 5-digit PIN keypad (same feel as the Bandachi system): five dots, big round keys,
// and the computer keyboard works too. onPin returns an error message, or '' when done.
import { shake } from '../core/ui.js';
import { esc } from '../core/util.js';

export const PIN_LEN = 5;
export const tooEasy = (p) => /^(\d)\1{4}$/.test(p) || '0123456789'.includes(p) || '9876543210'.includes(p);
let activeKeys = null;
addEventListener('keydown', (e) => activeKeys?.(e));

export function pinPad(host, { title, sub, onPin, onBack, backLabel = '← Back' }) {
  let pin = ''; let busy = false;
  host.innerHTML = `<button class="btn ghost sm gate-back" type="button">${esc(backLabel)}</button><h1 class="pad-title">${esc(title)}</h1><p class="muted">${esc(sub)}</p>
    <div class="dots" role="img" aria-label="PIN entered: 0 of ${PIN_LEN} digits">${'<i></i>'.repeat(PIN_LEN)}</div><p class="gate-msg" aria-live="polite"></p>
    <div class="pad-keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" data-n="${n}">${n}</button>`).join('')}<span></span><button type="button" data-n="0">0</button>
    <button type="button" class="fn" data-n="del" aria-label="Delete"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 5H8l-6 7 6 7h13z"/><path d="M17 9l-6 6M11 9l6 6"/></svg></button></div>`;
  const dots = [...host.querySelectorAll('.dots i')]; const dotsBox = host.querySelector('.dots'); const msg = host.querySelector('.gate-msg');
  const draw = () => { dots.forEach((d, i) => d.classList.toggle('on', i < pin.length)); dotsBox.setAttribute('aria-label', `PIN entered: ${pin.length} of ${PIN_LEN} digits`); };
  const key = (k) => {
    if (busy) return;
    if (k === 'del') pin = pin.slice(0, -1); else if (/^\d$/.test(k) && pin.length < PIN_LEN) pin += k;
    draw();
    if (pin.length === PIN_LEN) {
      const p = pin; busy = true;
      setTimeout(async () => {
        let err = '';
        try { err = await onPin(p); } catch { err = 'Something went wrong. Try again.'; }
        busy = false;
        if (err) { msg.textContent = err; shake(dotsBox); }
        if (host.contains(dotsBox)) { pin = ''; draw(); }
      }, 140);
    }
  };
  host.querySelectorAll('.pad-keys button').forEach((b) => (b.onclick = () => key(b.dataset.n)));
  host.querySelector('.gate-back').onclick = () => { activeKeys = null; onBack(); };
  activeKeys = (e) => {
    if (!host.isConnected || !host.contains(dotsBox)) { activeKeys = null; return; }
    if (/^\d$/.test(e.key)) key(e.key); else if (e.key === 'Backspace') key('del'); else if (e.key === 'Escape') { activeKeys = null; onBack(); }
  };
  return {
    say: (t, html = false) => { if (html) msg.innerHTML = t; else msg.textContent = t; },
    title: (t) => { host.querySelector('.pad-title').textContent = t; msg.textContent = ''; },
  };
}
