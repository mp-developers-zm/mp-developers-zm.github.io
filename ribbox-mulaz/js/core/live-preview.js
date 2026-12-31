// Live preview: the printed document sits beside the form and redraws as you type.
// On narrow screens a Details / Preview switch swaps between the form and the page.
import { printHTML } from './docs.js';

const A4 = 793.7; // 210mm in CSS pixels

// pane: empty element to fill. render: () => sheet HTML. full: show a "Full size" button.
export function livePreview(pane, render, { label = 'Live preview', full = true } = {}) {
  pane.classList.add('lp-pane');
  pane.innerHTML = `<div class="lp-bar"><span class="lp-live" aria-hidden="true"></span><b>${label}</b><span class="lp-hint">Updates as you type</span>${full ? '<button type="button" class="btn ghost sm lp-full">Full size</button>' : ''}</div>
    <div class="lp-stage"><div class="lp-scale" aria-live="off"></div></div>`;
  const stage = pane.querySelector('.lp-stage');
  const box = pane.querySelector('.lp-scale');
  let raf = 0; let last = '';
  const fit = () => {
    const w = stage.clientWidth; if (!w) return;
    const s = Math.min(1, w / A4);
    box.style.transform = `scale(${s})`;
    stage.style.height = `${Math.ceil((box.firstElementChild?.offsetHeight || 1123) * s)}px`;
  };
  const draw = () => {
    raf = 0;
    const html = render();
    if (html === last) return;
    last = html; box.innerHTML = html; fit();
    pane.classList.remove('lp-tick'); void pane.offsetWidth; pane.classList.add('lp-tick');
  };
  const update = () => { if (!raf) raf = requestAnimationFrame(draw); };
  new ResizeObserver(fit).observe(stage);
  pane.querySelector('.lp-full')?.addEventListener('click', () => printHTML(render()));
  draw();
  return { update, now: draw };
}

// A Details / Preview switch for phones. root gets data-view="form" or "preview".
export function viewToggle(root, { floating = false } = {}) {
  root.dataset.view = 'form';
  const t = document.createElement('div');
  t.className = `lp-toggle${floating ? ' float' : ''}`;
  t.setAttribute('role', 'tablist'); t.setAttribute('aria-label', 'Show');
  t.dataset.v = 'form';
  t.innerHTML = '<span class="lp-thumb" aria-hidden="true"></span><button type="button" role="tab" aria-selected="true" data-v="form">Details</button><button type="button" role="tab" aria-selected="false" data-v="preview">Preview</button>';
  t.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || b.dataset.v === t.dataset.v) return;
    root.dataset.view = t.dataset.v = b.dataset.v;
    t.querySelectorAll('button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
  });
  return t;
}
