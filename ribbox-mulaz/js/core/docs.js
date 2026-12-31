// Printable documents on each company's letterhead: quotations, invoices, receipts,
// credit notes, delivery notes, purchase orders, letters and payslips.
import { company, get, data } from './store.js';
import { docTotals, invoiceBalance } from './calc.js';
import { esc, money, fdate, monthLabel } from './util.js';
import { signed, required, state, signers, letterSig, letterState } from './approve.js';
import { downloadPDF } from './pdf.js';
import { downloadWord } from './docx.js';
import { safeName } from './files.js';
import { chosenBanks, bankLine, BANK_DOCS } from './banks.js';

export const TITLES = { quote: 'Quotation', invoice: 'Invoice', credit: 'Credit Note', delivery: 'Delivery Note', po: 'Purchase Order', receipt: 'Receipt' };

export function letterhead(c, body, title = '', mark = '', rec = null) {
  const foot = bankLine(chosenBanks(c, rec));
  return `<article class="sheet${mark ? ' marked' : ''}" data-co="${c.id}" style="--co:${c.color};--ink:${c.ink}">${mark ? `<span class="sheet-mark" aria-hidden="true">${esc(mark)}</span>` : ''}
    <header class="lh"><img src="${c.logo}" alt="${esc(c.short)}"><div class="lh-r"><b>${esc(c.name)}</b><span>${esc(c.address)}</span><span>${esc(c.phone)} · ${esc(c.email)}</span><span>${esc(c.regNo)}${c.tpin ? ' · TPIN ' + esc(c.tpin) : ''}</span></div></header>
    <div class="lh-bar"></div>
    ${title ? `<h1 class="sheet-title">${esc(title)}</h1>` : ''}
    <div class="sheet-body">${body}</div>
    <footer class="lh-foot"><span>${esc(c.footer || c.tagline)}</span><span>${esc(foot)}</span></footer>
  </article>`;
}

// A signature line: the approver's signature, name, title and date once approved, otherwise a blank line.
// The payment details block on quotations, invoices and receipts, with the accounts picked on the record.
const payBlock = (c, rec, label = 'Payment details') => { const list = chosenBanks(c, rec); return list.length ? `<div class="terms pay"><span class="k">${esc(label)}</span>${list.map((b) => `<p>${esc(b.details)}</p>`).join('')}</div>` : ''; };
const sigBox = (label, sig, fallbackName = '') => sig
  ? `<div class="sig-on">${sig.img ? `<img class="sig-img" src="${sig.img}" alt="Signature">` : '<span class="sig-blank"></span>'}<b>${esc(sig.name || fallbackName)}</b>${sig.title ? `<small>${esc(sig.title)}</small>` : ''}<small>${esc(label)} · ${esc(sig.date)}</small></div>`
  : `<div>${esc(label)}${fallbackName ? `<small class="sig-name">${esc(fallbackName)}</small>` : ''}</div>`;
export const draftMark = (rec, kind = 'doc') => (required() && (kind === 'letter' ? letterState(rec) : state(rec)) !== 'approved' ? 'Draft · not approved' : '');
const party = (doc) => (doc.type === 'po' ? get('suppliers', doc.partyId) : get('customers', doc.partyId)) || { name: '—' };

// Only pictures this system made (small JPEG or PNG data) are printed, never a link to elsewhere.
export const safePic = (src) => (typeof src === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(src) ? src : '');
const itemText = (l) => `${esc(l.desc)}${l.note ? `<small class="ln-note">${esc(l.note)}</small>` : ''}`;
const itemCell = (l) => (safePic(l.img) ? `<div class="ln-item"><img class="ln-img" src="${safePic(l.img)}" alt="${esc(l.desc)}"><div>${itemText(l)}</div></div>` : itemText(l));

export function renderDoc(doc) {
  const c = company(doc.company); const p = party(doc); const t = docTotals(doc);
  const showPrice = doc.type !== 'delivery';
  const rows = doc.lines.map((l, i) => `<tr><td>${i + 1}</td><td>${itemCell(l)}</td><td class="r">${esc(l.qty)}</td>${showPrice ? `<td class="r">${money(l.price, doc.currency)}</td><td class="r">${l.disc ? esc(l.disc) + '%' : ''}</td><td class="r">${money(l.qty * l.price * (1 - (l.disc || 0) / 100), doc.currency)}</td>` : ''}</tr>`).join('');
  const bal = doc.type === 'invoice' ? invoiceBalance(doc) : null;
  const body = `
    <div class="meta"><div><span class="k">${doc.type === 'po' ? 'Supplier' : 'Bill to'}</span><b>${esc(p.name)}</b><span>${esc(p.address || '')}</span>${p.tpin ? `<span>TPIN ${esc(p.tpin)}</span>` : ''}</div>
      <div class="meta-r"><span><i>Number</i>${esc(doc.number)}</span><span><i>Date</i>${fdate(doc.date)}</span>${doc.due ? `<span><i>${doc.type === 'quote' ? 'Valid until' : doc.type === 'po' ? 'Deliver by' : 'Due'}</i>${fdate(doc.due)}</span>` : ''}${doc.ref ? `<span><i>Reference</i>${esc(doc.ref)}</span>` : ''}</div></div>
    <table class="lines"><thead><tr><th>#</th><th>Description</th><th class="r">Qty</th>${showPrice ? '<th class="r">Unit price</th><th class="r">Disc.</th><th class="r">Amount</th>' : ''}</tr></thead><tbody>${rows}</tbody></table>
    ${showPrice ? `<div class="totals">${t.incl ? `<span>Amount before VAT</span><b>${money(t.sub, doc.currency)}</b><span>VAT ${data().settings.vatRate}% (included)</span><b>${money(t.vat, doc.currency)}</b><span class="grand">Total (VAT inclusive)</span>` : `<span>Subtotal</span><b>${money(t.sub, doc.currency)}</b>${doc.vat ? `<span>VAT ${data().settings.vatRate}%</span><b>${money(t.vat, doc.currency)}</b>` : ''}<span class="grand">Total</span>`}<b class="grand">${money(t.total, doc.currency)}</b>${bal != null && bal !== t.total ? `<span>Balance due</span><b>${money(bal, doc.currency)}</b>` : ''}</div>` : ''}
    ${doc.type === 'po' && doc.origin === 'import' ? `<div class="terms"><span class="k">Shipping</span><p>${esc([doc.country && `From ${doc.country}`, doc.shipVia && `by ${doc.shipVia}`, doc.eta && `expected ${fdate(doc.eta)}`, doc.incoterm].filter(Boolean).join(', '))}</p></div>` : ''}
    ${doc.terms ? `<div class="terms"><span class="k">Terms</span><p>${esc(doc.terms)}</p></div>` : ''}
    ${doc.notes ? `<div class="terms"><span class="k">Notes</span><p>${esc(doc.notes)}</p></div>` : ''}
    ${BANK_DOCS.includes(doc.type) ? payBlock(c, doc) : ''}
    <div class="signs">${sigBox('Prepared by', null, doc.preparedBy || '')}${doc.type === 'delivery' ? '<div>Received by (name, signature, date)</div>' : ''}${sigBox('Authorised signature', signed(doc))}</div>`;
  return letterhead(c, body, TITLES[doc.type], draftMark(doc), BANK_DOCS.includes(doc.type) ? doc : null);
}

// pending: the receipt is not saved yet (live preview), so take its amount off the balance here.
export function renderReceipt(r, { pending = false } = {}) {
  const c = company(r.company); const p = get('customers', r.partyId) || { name: r.payer || '—' };
  const inv = r.invoiceId ? get('documents', r.invoiceId) : null;
  const quote = r.quoteId ? get('documents', r.quoteId) : null;
  // A part payment on a quotation or an order: show the order total and what is left after this payment.
  const orderTotal = !inv && (+r.orderTotal || (quote ? docTotals(quote).total : 0));
  const earlier = orderTotal && quote ? data().receipts.filter((x) => x.quoteId === quote.id && x.id !== r.id && (x.date < r.date || (x.date === r.date && (x.number || '') < (r.number || '')))).reduce((s, x) => s + (+x.amount || 0), 0) : 0;
  const body = `<div class="meta"><div><span class="k">Received from</span><b>${esc(p.name)}</b></div><div class="meta-r"><span><i>Receipt no.</i>${esc(r.number)}</span><span><i>Date</i>${fdate(r.date)}</span></div></div>
    <div class="receipt-amt"><span>Amount received</span><b>${money(r.amount, r.currency)}</b></div>
    <table class="lines"><tbody>${r.method ? `<tr><td>Payment method</td><td>${esc(r.method)}</td></tr>` : ''}<tr><td>For</td><td>${inv ? 'Invoice ' + esc(inv.number) : esc(r.desc || (quote ? 'Quotation ' + quote.number : '') || r.ref || 'Payment')}</td></tr>
    ${orderTotal ? `<tr><td>Order total</td><td>${money(orderTotal, r.currency)}</td></tr><tr><td>Balance due after this payment</td><td>${money(orderTotal - earlier - (Number(r.amount) || 0), r.currency)}</td></tr>` : ''}
    ${inv ? `<tr><td>Balance after this payment</td><td>${money(invoiceBalance(inv) - (pending ? Number(r.amount) || 0 : 0), inv.currency)}</td></tr>` : ''}${r.ref && (inv || r.desc) ? `<tr><td>Reference</td><td>${esc(r.ref)}</td></tr>` : ''}</tbody></table>
    ${payBlock(c, r, orderTotal || inv ? 'Pay the balance to' : 'Payment details')}
    <div class="signs">${sigBox('Received by', signed(r), r.preparedBy || '')}<div>Customer signature</div></div>`;
  return letterhead(c, body, 'Receipt', draftMark(r), r);
}

export function renderLetter(l) {
  const c = company(l.company);
  const body = `<div class="letter"><p class="ld">${fdate(l.date)}</p>${l.ref ? `<p class="ld">Our ref: ${esc(l.ref)}</p>` : ''}
    <p class="to">${esc(l.to).replace(/\n/g, '<br>')}</p><p class="subj">${esc(l.subject)}</p>
    ${esc(l.body).split(/\n{2,}/).map((para) => `<p>${para.replace(/\n/g, '<br>')}</p>`).join('')}
    <p class="sig-lead">Yours faithfully,</p><div class="signs letter-signs">${signers(l).map((s) => { const g = letterSig(l, s);
      return g ? `<div class="sig-on">${g.img ? `<img class="sig-img" src="${g.img}" alt="Signature">` : '<span class="sig-blank"></span>'}<b>${esc(s.name)}</b><small>${esc(s.title)}</small></div>` : `<div class="sig-off"><span class="sig-blank"></span><b>${esc(s.name)}</b><small>${esc(s.title)}</small></div>`; }).join('')}</div></div>`;
  return letterhead(c, body, '', draftMark(l, 'letter'));
}

export function renderPayslip(pr, line) {
  const c = company(pr.company);
  const row = (k, v) => `<tr><td>${k}</td><td class="r">${money(v)}</td></tr>`;
  const body = `<div class="meta"><div><span class="k">Employee</span><b>${esc(line.name)}</b><span>${esc(line.position || '')}</span></div><div class="meta-r"><span><i>Pay period</i>${monthLabel(pr.period)}</span><span><i>Paid on</i>${fdate(pr.date)}</span></div></div>
    <div class="slip"><table class="lines"><thead><tr><th>Earnings</th><th class="r">Amount</th></tr></thead><tbody>${row('Gross pay', line.gross)}</tbody></table>
    <table class="lines"><thead><tr><th>Deductions</th><th class="r">Amount</th></tr></thead><tbody>${row('PAYE', line.paye)}${row('NAPSA (5%)', line.napsa)}${row('NHIMA (1%)', line.nhima)}${line.advance ? row('Salary advance', line.advance) : ''}</tbody></table></div>
    <div class="receipt-amt"><span>Net pay</span><b>${money(line.net)}</b></div>
    <p class="small">Employer contributions: NAPSA ${money(line.empNapsa)} · NHIMA ${money(line.empNhima)} · Skills levy ${money(line.sdl)}</p>`;
  return letterhead(c, body, 'Payslip');
}

// Opens a full-screen preview of the document(s); the Print button sends them to the printer or PDF.
// A file name from the sheet itself, e.g. "Invoice RBX-INV-0007 Ministry of Health".
export function nameFor(html) {
  const t = document.createElement('div'); t.innerHTML = html;
  const title = t.querySelector('.sheet-title')?.textContent || (t.querySelector('.letter .subj') ? 'Letter' : 'Document');
  const no = t.querySelector('.meta-r span')?.textContent.replace(/^(Number|Receipt no\.|Date)/, '').trim();
  const who = t.querySelector('.meta b')?.textContent || t.querySelector('.letter .subj')?.textContent.slice(0, 60);
  return safeName(title, no, who);
}
export const savePDF = (html, name) => downloadPDF(html, name || nameFor(html));
export const saveWord = (html, name) => downloadWord(html, name || nameFor(html));

export function printHTML(html, { name = '' } = {}) {
  const root = document.getElementById('print-root');
  root.innerHTML = `<div class="pp-bar"><b>Preview</b><span class="pp-hint">Download it, or print it on the letterhead.</span><button class="btn ghost-w" id="pp-pdf">Download PDF</button><button class="btn ghost-w" id="pp-word">Download Word</button><button class="btn white" id="pp-print">Print</button><button class="icon-btn" id="pp-close" aria-label="Close preview">×</button></div><div class="pp-pages">${html}</div>`;
  root.querySelector('#pp-pdf').onclick = () => savePDF(html, name);
  root.querySelector('#pp-word').onclick = () => saveWord(html, name);
  root.classList.add('open'); document.body.classList.add('previewing');
  const close = () => { root.classList.remove('open'); document.body.classList.remove('previewing'); root.innerHTML = ''; removeEventListener('keydown', esc); };
  const esc = (e) => { if (e.key === 'Escape') close(); };
  addEventListener('keydown', esc);
  root.querySelector('#pp-close').onclick = close;
  root.querySelector('#pp-print').onclick = () => { try { window.print(); } catch { /* printing blocked by the host page */ } };
}
