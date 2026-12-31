// Download a document as an editable Word file (.docx). Works offline: the same sheet the print
// preview shows is read part by part (letterhead, details, item table, totals, terms, letter text,
// signatures, footer) and written as Word paragraphs and tables. The .docx zip is made here.
import { saveBlob } from './files.js';
import { toast } from './ui.js';

const enc = new TextEncoder();
const X = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const W = 10466; // text width in twentieths of a point (A4, 2 cm margins)
const clean = (t) => String(t || '').replace(/\s+/g, ' ').trim();
const hexOf = (c) => String(c || '').replace('#', '').slice(0, 6).toUpperCase() || '1D2B3F';

// ---------- zip (stored, no compression) ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function zip(files, type = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
  const parts = []; const dir = []; let off = 0;
  const u16 = (v) => [v & 255, (v >> 8) & 255]; const u32 = (v) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
  for (const [name, data] of files) {
    const nb = enc.encode(name); const d = typeof data === 'string' ? enc.encode(data) : data; const c = crc32(d);
    const h = new Uint8Array([0x50, 0x4b, 3, 4, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c), ...u32(d.length), ...u32(d.length), ...u16(nb.length), ...u16(0)]);
    parts.push(h, nb, d);
    dir.push(new Uint8Array([0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c), ...u32(d.length), ...u32(d.length), ...u16(nb.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), nb);
    off += h.length + nb.length + d.length;
  }
  const size = dir.reduce((s, p) => s + p.length, 0);
  const end = new Uint8Array([0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...u16(files.length), ...u16(files.length), ...u32(size), ...u32(off), 0, 0]);
  return new Blob([...parts, ...dir, end], { type });
}

// ---------- pictures become PNG ----------
const toPng = (src, maxW, maxH) => new Promise((res) => {
  const im = new Image();
  im.onload = () => { const k = Math.min(1, maxW / im.naturalWidth, maxH / im.naturalHeight); const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(im.naturalWidth * k * 2)); c.height = Math.max(1, Math.round(im.naturalHeight * k * 2));
    c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); c.toBlob((b) => (b ? b.arrayBuffer().then((a) => res({ bytes: new Uint8Array(a), w: c.width / 2, h: c.height / 2 })) : res(null)), 'image/png'); };
  im.onerror = () => res(null); im.src = src;
});

// ---------- Word building blocks ----------
function builder() {
  const media = []; let n = 0;
  const run = (t, o = {}) => `<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>${o.b ? '<w:b/>' : ''}${o.i ? '<w:i/>' : ''}<w:color w:val="${o.color || '1D2B3F'}"/><w:sz w:val="${o.sz || 20}"/></w:rPr>${String(t).split('\n').map((x, k) => `${k ? '<w:br/>' : ''}<w:t xml:space="preserve">${X(x)}</w:t>`).join('')}</w:r>`;
  const para = (runs, o = {}) => `<w:p><w:pPr><w:spacing w:before="${o.before || 0}" w:after="${o.after ?? 80}"/>${o.align ? `<w:jc w:val="${o.align}"/>` : ''}${o.shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.shade}"/>` : ''}${o.border ? `<w:pBdr><w:bottom w:val="single" w:sz="12" w:space="4" w:color="${o.border}"/></w:pBdr>` : ''}</w:pPr>${runs}</w:p>`;
  const p = (t, o = {}) => para(t ? run(t, o) : '', o);
  const pic = async (src, maxW, maxH) => {
    const img = src && (await toPng(src, maxW, maxH)); if (!img) return '';
    n += 1; const id = `rIdImg${n}`; media.push({ id, name: `image${n}.png`, bytes: img.bytes });
    const cx = Math.round(img.w * 9525); const cy = Math.round(img.h * 9525);
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Picture ${n}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="image${n}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  };
  // rows: array of arrays of cell XML (paragraphs). widths in twips.
  const table = (rows, widths, o = {}) => {
    const b = o.borders ? `<w:tblBorders><w:top w:val="single" w:sz="4" w:color="D5DCE4"/><w:bottom w:val="single" w:sz="4" w:color="D5DCE4"/><w:insideH w:val="single" w:sz="4" w:color="E3E8EE"/></w:tblBorders>` : '<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>';
    return `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a, c) => a + c, 0)}" w:type="dxa"/>${o.right ? '<w:jc w:val="right"/>' : ''}${b}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="50" w:type="dxa"/><w:left w:w="90" w:type="dxa"/><w:bottom w:w="50" w:type="dxa"/><w:right w:w="90" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rows.map((r, ri) => `<w:tr>${r.map((c, ci) => `<w:tc><w:tcPr><w:tcW w:w="${widths[ci]}" w:type="dxa"/>${o.head && ri === 0 ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.head}"/>` : ''}<w:vAlign w:val="${o.valign || 'top'}"/></w:tcPr>${c || '<w:p/>'}</w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`;
  };
  return { run, para, p, pic, table, media };
}

// ---------- read a sheet and write it ----------
async function sheetXml(sheet, B) {
  const co = hexOf(getComputedStyle(sheet).getPropertyValue('--co').trim() || sheet.style.getPropertyValue('--co'));
  const ink = hexOf(sheet.style.getPropertyValue('--ink'));
  const out = [];
  const lh = sheet.querySelector('.lh');
  if (lh) {
    const logo = await B.pic(lh.querySelector('img')?.getAttribute('src'), 170, 70);
    const lines = [...lh.querySelectorAll('.lh-r > *')].map((e, i) => B.p(clean(e.textContent), { b: i === 0, sz: i === 0 ? 24 : 16, color: i === 0 ? ink : '5B6878', align: 'right', after: 20 })).join('');
    out.push(B.table([[B.para(logo), lines]], [3600, W - 3600], { valign: 'center' }));
    out.push(B.p('', { border: co, after: 160 }));
  }
  const title = sheet.querySelector('.sheet-title');
  if (title) out.push(B.p(clean(title.textContent).toUpperCase(), { b: true, sz: 32, color: ink, after: 160 }));
  const body = sheet.querySelector('.sheet-body') || sheet;
  for (const el of body.children) await block(el, out, B, { co, ink });
  const foot = sheet.querySelector('.lh-foot');
  if (foot) { out.push(B.p('', { border: co, before: 200, after: 60 })); out.push(B.p([...foot.children].map((e) => clean(e.textContent)).filter(Boolean).join('   ·   '), { sz: 15, color: '5B6878', align: 'center' })); }
  return out.join('');
}

async function block(el, out, B, c) {
  const cls = el.classList;
  if (cls.contains('meta')) {
    const left = el.children[0]; const right = el.querySelector('.meta-r');
    const lx = left ? [...left.children].map((e) => B.p(clean(e.textContent), { b: e.tagName === 'B', sz: e.classList.contains('k') ? 15 : 20, color: e.classList.contains('k') ? '7A8696' : '1D2B3F', after: 20 })).join('') : '';
    const rx = right ? [...right.children].map((s) => { const i = s.querySelector('i'); const k = clean(i?.textContent); const v = clean(s.textContent.replace(i?.textContent || '', '')); return B.para(B.run(k ? k + ':  ' : '', { sz: 16, color: '7A8696' }) + B.run(v, { b: true, sz: 20 }), { align: 'right', after: 30 }); }).join('') : '';
    out.push(B.table([[lx, rx]], [W / 2, W / 2])); out.push(B.p('', { after: 120 })); return;
  }
  if (el.tagName === 'TABLE' || cls.contains('slip')) {
    for (const t of (el.tagName === 'TABLE' ? [el] : el.querySelectorAll('table'))) {
      const rows = [...t.querySelectorAll('tr')]; if (!rows.length) continue;
      const cols = Math.max(...rows.map((r) => r.children.length));
      const widths = cols === 1 ? [W] : cols === 2 ? [Math.round(W * 0.62), Math.round(W * 0.38)] : (() => { const first = cols >= 6 ? 500 : 0; const desc = cols >= 4 ? Math.round(W * 0.42) : Math.round(W / cols); const rest = Math.round((W - first - desc) / (cols - (first ? 2 : 1))); return Array.from({ length: cols }, (_, i) => (first && i === 0 ? first : i === (first ? 1 : 0) ? desc : rest)); })();
      const xr = await Promise.all(rows.map(async (r) => { const cells = [...r.children]; while (cells.length < cols) cells.push(null);
        return Promise.all(cells.map(async (td) => (td ? (await cellXml(B, td)) || B.p(clean(td.textContent), { b: td.tagName === 'TH', sz: td.tagName === 'TH' ? 16 : 18, color: td.tagName === 'TH' ? 'FFFFFF' : '1D2B3F', align: td.classList.contains('r') ? 'right' : undefined, after: 0 }) : ''))); }));
      out.push(B.table(xr, widths, { borders: true, head: t.querySelector('th') ? c.ink : '' })); out.push(B.p('', { after: 100 }));
    }
    return;
  }
  if (cls.contains('totals')) {
    const kids = [...el.children]; const rows = [];
    for (let i = 0; i < kids.length; i += 2) { const g = kids[i].classList.contains('grand'); rows.push([B.p(clean(kids[i].textContent), { b: g, sz: g ? 22 : 18, color: g ? c.ink : '5B6878', after: 0 }), B.p(clean(kids[i + 1]?.textContent), { b: true, sz: g ? 24 : 18, color: g ? c.ink : '1D2B3F', align: 'right', after: 0 })]); }
    out.push(B.table(rows, [2600, 2400], { right: true })); out.push(B.p('', { after: 120 })); return;
  }
  if (cls.contains('receipt-amt')) { out.push(B.p(clean(el.children[0]?.textContent), { sz: 16, color: '7A8696', after: 20 })); out.push(B.p(clean(el.children[1]?.textContent), { b: true, sz: 36, color: c.ink, after: 160 })); return; }
  if (cls.contains('terms')) { out.push(B.p(clean(el.querySelector('.k')?.textContent), { b: true, sz: 16, color: '7A8696', before: 80, after: 20 })); el.querySelectorAll('p').forEach((p) => out.push(B.p(p.innerText || p.textContent, { sz: 18 }))); return; }
  if (cls.contains('signs')) {
    const cells = await Promise.all([...el.children].map(async (d) => { const img = d.querySelector('img'); const pic = img ? await B.pic(img.getAttribute('src'), 160, 60) : '';
      const txt = [...d.childNodes].filter((n) => !(n.nodeType === 1 && n.tagName === 'IMG')).map((n) => (n.nodeType === 1 ? n.innerText || n.textContent : n.textContent)).join('\n').split('\n').map(clean).filter(Boolean);
      return (pic ? B.para(pic, { after: 0 }) : B.p('', { before: 500, after: 0 })) + B.p('______________________________', { color: '9AA4B1', after: 20 }) + txt.map((t, i) => B.p(t, { b: i === 0 && !!img, sz: 16, color: '5B6878', after: 0 })).join(''); }));
    out.push(B.p('', { after: 200 })); out.push(B.table([cells], cells.map(() => Math.round(W / cells.length)))); return;
  }
  if (cls.contains('letter')) {
    for (const p of el.querySelectorAll(':scope > p, :scope > div')) {
      if (p.classList.contains('signs') || p.querySelector('img')) { await block(p.classList.contains('signs') ? p : Object.assign(document.createElement('div'), { className: 'signs', innerHTML: p.outerHTML }), out, B, c); continue; }
      const t = p.innerText || p.textContent; out.push(B.p(t, { b: p.classList.contains('subj'), sz: 20, after: p.classList.contains('ld') ? 20 : 160, color: p.classList.contains('subj') ? c.ink : '1D2B3F' }));
    }
    return;
  }
  if (el.querySelector && el.querySelector('table, .totals, .signs, .meta')) { for (const k of el.children) await block(k, out, B, c); return; }
  const t = el.innerText || el.textContent; if (clean(t)) out.push(B.p(t, { sz: cls.contains('small') || cls.contains('note') ? 16 : 19, color: cls.contains('small') ? '5B6878' : '1D2B3F' }));
}

export async function docxOf(html) {
  const box = document.createElement('div');
  box.style.cssText = 'position:absolute;left:-4000px;top:0;width:794px;pointer-events:none'; box.setAttribute('aria-hidden', 'true');
  box.innerHTML = html; document.body.append(box);
  try {
    const B = builder();
    const sheets = [...box.querySelectorAll('.sheet')];
    const parts = []; for (const s of sheets) parts.push(await sheetXml(s, B));
    const body = parts.join('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1000" w:right="720" w:bottom="900" w:left="720" w:header="400" w:footer="400" w:gutter="0"/></w:sectPr></w:body></w:document>`;
    const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${B.media.map((m) => `<Relationship Id="${m.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${m.name}"/>`).join('')}</Relationships>`;
    return zip([
      ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
      ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
      ['word/document.xml', doc], ['word/_rels/document.xml.rels', rels], ...B.media.map((m) => [`word/media/${m.name}`, m.bytes]),
    ]);
  } finally { box.remove(); }
}

export async function downloadWord(html, name) {
  toast('Making the Word file…', 'info');
  try { const blob = await docxOf(html); await saveBlob(name.endsWith('.docx') ? name : name + '.docx', blob); }
  catch (e) { console.error(e); toast('The Word file could not be made. Try again.', 'err'); }
}

// An item cell with a description note: the item on its own line, then each note line smaller and grey.
async function cellXml(B, td) {
  const note = td.querySelector('.ln-note'); const img = td.querySelector('img.ln-img'); if (!note && !img) return '';
  const pic = img ? await B.pic(img.getAttribute('src'), 110, 110) : '';
  const main = clean(img ? img.nextElementSibling?.childNodes[0]?.textContent : [...td.childNodes].filter((n) => n !== note).map((n) => n.textContent).join(' '));
  return (pic ? B.para(pic, { after: 40 }) : '') + B.p(main, { sz: 18, color: '1D2B3F', after: 20 }) + (note ?  String(note.textContent || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => B.p(l, { sz: 15, color: '6B7787', after: 0 })).join('') : '');
}
