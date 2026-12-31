// Download a real PDF file. Works offline: each A4 sheet is drawn with the bundled html2canvas
// (MIT licence, js/vendor), then the pages are placed in a small PDF written here.
import { saveBlob } from './files.js';
import { toast } from './ui.js';

const A4W = 595.28, A4H = 841.89, PXW = 794, PXH = 1123, SCALE = 2;
const enc = new TextEncoder();
let lib = null;
const loadLib = () => lib || (lib = new Promise((res, rej) => {
  if (window.html2canvas) { res(window.html2canvas); return; }
  const s = document.createElement('script'); s.src = new URL('../vendor/html2canvas.js', import.meta.url).href;
  s.onload = () => res(window.html2canvas); s.onerror = () => { lib = null; rej(new Error('PDF maker did not load')); };
  document.head.append(s);
}));

export function pdfBytes(pages) {
  const parts = []; const offs = []; let len = 0;
  const add = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (n, body) => { offs[n] = len; add(`${n} 0 obj\n`); body(); add('\nendobj\n'); };
  add('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  obj(1, () => add('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => add(`<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] /Count ${pages.length} >>`));
  pages.forEach((p, i) => {
    const n = 3 + i * 3; const h = (A4W * p.h) / p.w; const cs = `q ${A4W.toFixed(2)} 0 0 ${h.toFixed(2)} 0 ${(A4H - h).toFixed(2)} cm /Im0 Do Q`;
    obj(n, () => add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4W} ${A4H}] /Resources << /XObject << /Im0 ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`));
    obj(n + 1, () => add(`<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`));
    obj(n + 2, () => { add(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`); add(p.bytes); add('\nendstream'); });
  });
  const count = 3 + pages.length * 3; const xref = len;
  add(`xref\n0 ${count}\n0000000000 65535 f \n` + offs.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join(''));
  add(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
const jpeg = (c) => new Promise((res) => c.toBlob((b) => res(b), 'image/jpeg', 0.92)).then((b) => b.arrayBuffer()).then((a) => new Uint8Array(a));

// html: one or more .sheet elements (the same HTML the print preview shows).
export async function pdfOf(html) {
  const h2c = await loadLib();
  const box = document.createElement('div');
  box.className = 'pdfroot'; box.setAttribute('aria-hidden', 'true');
  box.style.cssText = `position:absolute;left:-${PXW * 3}px;top:0;width:${PXW}px;background:#fff;pointer-events:none`;
  box.innerHTML = html; document.body.append(box);
  plainColours(box);
  try {
    await Promise.all([...box.querySelectorAll('img')].map((i) => i.decode?.().catch(() => {})));
    if (document.fonts?.ready) await document.fonts.ready;
    const sheets = [...box.querySelectorAll('.sheet')]; const pages = [];
    for (const s of (sheets.length ? sheets : [box])) {
      s.style.margin = '0'; s.style.boxShadow = 'none';
      const c = await h2c(s, { scale: SCALE, backgroundColor: '#ffffff', logging: false, width: PXW, windowWidth: 1280, scrollX: 0, scrollY: 0,
        onclone: (cd) => { const st = cd.createElement('style'); st.textContent = '.pdfroot,.pdfroot *{font-feature-settings:normal!important;font-variant-ligatures:none!important;animation:none!important;transition:none!important}'; cd.head.append(st); } });
      const ph = Math.round((c.width * PXH) / PXW);
      for (let y = 0; y < c.height - 4; y += ph) {
        const h = Math.min(ph, c.height - y); const pc = document.createElement('canvas'); pc.width = c.width; pc.height = h;
        const g = pc.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, pc.width, h); g.drawImage(c, 0, y, c.width, h, 0, 0, c.width, h);
        pages.push({ bytes: await jpeg(pc), w: pc.width, h });
      }
    }
    return pdfBytes(pages);
  } finally { box.remove(); }
}

export async function downloadPDF(html, name) {
  toast('Making the PDF…', 'info');
  try { const blob = await pdfOf(html); await saveBlob(name.endsWith('.pdf') ? name : name + '.pdf', blob); }
  catch (e) { console.error(e); toast('The PDF could not be made. Use Print and choose Save as PDF.', 'err'); }
}

// html2canvas cannot read colours written as color(srgb ...), which browsers give for color-mix().
// Turn every such colour on the sheet into plain rgba() first.
const COLOUR_PROPS = ['color', 'background-color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'outline-color', 'text-decoration-color'];
const toRgba = (v) => v.replace(/color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)(?:\s*\/\s*([\d.e-]+))?\)/g, (m, r, g, b, a) => `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a == null ? 1 : +a})`);
function plainColours(root) {
  for (const el of [root, ...root.querySelectorAll('*')]) {
    const cs = getComputedStyle(el);
    for (const k of COLOUR_PROPS) { const v = cs.getPropertyValue(k); if (v.includes('color(')) el.style.setProperty(k, toRgba(v)); }
    for (const k of ['background-image', 'box-shadow']) { const v = cs.getPropertyValue(k); if (v.includes('color(')) el.style.setProperty(k, toRgba(v)); }
  }
}
