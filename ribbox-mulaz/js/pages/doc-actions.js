// Actions on a document: print on letterhead, mark sent, record payment, convert quote → invoice,
// invoice → delivery note or credit note, WhatsApp/email share text.
import { save, get, nextNumber, data } from '../core/store.js';
import { docTotals, invoiceBalance } from '../core/calc.js';
import { renderDoc, renderReceipt, printHTML, TITLES, savePDF, saveWord } from '../core/docs.js';
import { state, approve, ask, unapprove, canRelease, STATE_LABEL, stamp } from '../core/approve.js';
import { isAdmin, currentUser } from '../core/auth.js';
import { modal, toast, dropdown, confetti, successCheck } from '../core/ui.js';
import { formGrid, validate } from '../core/form.js';
import { shake } from '../core/ui.js';
import { money, today, formData, uid } from '../core/util.js';

export function copyDoc(d, type, extra = {}) {
  const n = { ...structuredClone(d), id: uid('doc'), type, number: nextNumber(d.company, type), date: today(), status: type === 'invoice' ? 'sent' : 'draft', refId: d.id, ...extra };
  ['created', 'approval', 'approvalAsk', 'fp', 'signoffs'].forEach((k) => delete n[k]); n.preparedBy = currentUser()?.name || n.preparedBy;
  stamp(n).then(() => save('documents', { id: n.id, fp: n.fp }));
  return save('documents', n, TITLES[type]);
}

export function recordPayment(inv, done) {
  const bal = invoiceBalance(inv);
  const dlg = modal({ title: `Record payment for ${inv.number}`, body: formGrid([
    { name: 'date', label: 'Date received', type: 'date', default: today(), required: true },
    { name: 'amount', label: `Amount (${inv.currency})`, type: 'number', default: bal, required: true },
    { name: 'method', label: 'Method', type: 'select', options: ['Bank transfer', 'Cash', 'Mobile money', 'Cheque', 'Card'] },
    { name: 'ref', label: 'Reference', placeholder: 'e.g. bank ref or cheque no.' }]),
  actions: '<button class="btn ghost" value="cancel">Cancel</button><button class="btn" value="ok" id="ok"><span class="swap">Save receipt</span></button>' });
  dlg.querySelector('#ok').addEventListener('click', (e) => {
    const f = dlg.querySelector('form');
    if (!validate(f, shake)) { e.preventDefault(); return; }
    const v = formData(f);
    if (!(v.amount > 0)) { e.preventDefault(); shake(f.elements.amount.closest('.fld'), 'Enter an amount above zero'); return; }
    const r = save('receipts', { company: inv.company, number: nextNumber(inv.company, 'receipt'), invoiceId: inv.id, partyId: inv.partyId, currency: inv.currency, preparedBy: currentUser()?.name || '', ...v }, 'Receipt');
    stamp(r).then(() => save('receipts', { id: r.id, fp: r.fp }));
    confetti(e.currentTarget);
    toast(`Receipt ${r.number} saved. Balance now ${money(invoiceBalance(inv), inv.currency)}`);
    if (invoiceBalance(inv) <= 0) setTimeout(() => toast('Invoice fully paid'), 400);
    done?.(r);
  });
}

export function shareText(d) {
  const c = data().companies.find((x) => x.id === d.company);
  const t = docTotals(d);
  return `Hello, please find ${TITLES[d.type].toLowerCase()} ${d.number} from ${c.name} for ${money(t.total, d.currency)}${d.due ? `, ${d.type === 'quote' ? 'valid until' : 'due'} ${d.due}` : ''}. Thank you.`;
}

// Print and download, or (for staff, when approval is needed) ask the admin to approve first.
export function releaseItems(rec, html, kind, refresh) {
  const st = state(rec); const out = [];
  if (canRelease(rec, kind)) out.push({ label: 'Print or preview', run: () => printHTML(html()) }, { label: 'Download PDF', run: () => savePDF(html()) }, { label: 'Download Word (editable)', run: () => saveWord(html()) });
  if (isAdmin() && st !== 'approved') out.push({ label: 'Approve and sign', run: async () => { await approve(rec); toast('Approved. Your signature is on it now.'); refresh(); } });
  if (isAdmin() && st === 'approved') out.push({ label: 'Remove approval', run: () => { unapprove(rec); toast('Approval removed'); refresh(); } });
  if (!isAdmin() && st !== 'approved') out.push({ label: st === 'asked' ? 'Approval already asked' : 'Ask the admin to approve', run: () => { if (st !== 'asked') { ask(rec); toast('Sent to the admin for approval'); refresh(); } } });
  return out;
}

export function docActions(host, d, refresh) {
  const items = releaseItems(d, () => renderDoc(d), 'doc', refresh);
  if (d.status === 'draft') items.push({ label: 'Mark as sent', run: () => { save('documents', { id: d.id, status: d.type === 'po' ? 'ordered' : 'sent' }); toast('Marked as sent'); refresh(); } });
  if (d.type === 'quote') {
    items.push({ label: 'Mark as accepted', run: () => { save('documents', { id: d.id, status: 'accepted' }); toast('Quotation accepted'); refresh(); } });
    items.push({ label: 'Convert to invoice', run: () => { const n = copyDoc(d, 'invoice', { due: today() }); save('documents', { id: d.id, status: 'converted' }); toast(`Invoice ${n.number} created`); location.hash = `#doc-invoice-${n.id}`; } });
  }
  if (d.type === 'invoice') {
    items.push({ label: 'Create delivery note', run: () => { const n = copyDoc(d, 'delivery', { status: 'open' }); toast(`Delivery note ${n.number} created`); location.hash = `#doc-delivery-${n.id}`; } });
    items.push({ label: 'Issue credit note', run: () => { const n = copyDoc(d, 'credit', { status: 'draft' }); toast(`Credit note ${n.number} created as draft`); location.hash = `#doc-credit-${n.id}`; } });
  }
  if (d.type === 'delivery') items.push({ label: 'Mark as delivered', run: () => { save('documents', { id: d.id, status: 'delivered' }); toast('Marked as delivered'); refresh(); } });
  if (d.type === 'po') items.push({ label: 'Mark goods received', run: () => receivePO(d, refresh) });
  items.push({ label: 'Copy message for WhatsApp or email', run: async () => { try { await navigator.clipboard.writeText(shareText(d)); toast('Message copied'); } catch { toast(shareText(d), 'info'); } } });
  items.push({ label: 'Duplicate', run: () => { const n = copyDoc(d, d.type, { status: 'draft', refId: '' }); toast(`${n.number} created`); location.hash = `#doc-${d.type}-${n.id}`; } });

  const st = state(d);
  host.innerHTML = `<span class="badge ${STATE_LABEL[st][1]} appr-badge">${STATE_LABEL[st][0]}${d.approval && st === 'approved' ? ` · ${d.approval.name}` : ''}</span>${isAdmin() && st !== 'approved' ? '<button class="btn white" id="appr">Approve</button>' : ''}${d.type === 'invoice' && invoiceBalance(d) > 0 && d.status !== 'draft' ? '<button class="btn white" id="pay">Record payment</button>' : ''}<button class="icon-btn glass-btn" id="print" aria-label="Print"><svg class="ic" viewBox="0 0 24 24"><path d="M7 9V3h10v6M7 17H4v-6h16v6h-3M7 14h10v7H7z"/></svg></button><button class="icon-btn glass-btn" id="more" aria-label="More actions"><svg class="ic" viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg></button>`;
  host.querySelector('#print').onclick = () => { if (canRelease(d)) printHTML(renderDoc(d)); else toast('Ask the admin to approve it first. Use the ⋯ menu.', 'info'); };
  host.querySelector('#appr')?.addEventListener('click', async (e) => { await approve(d); confetti(e.currentTarget); toast('Approved. Your signature is on it now.'); refresh(); });
  host.querySelector('#more').onclick = (e) => dropdown(e.currentTarget, items);
  host.querySelector('#pay')?.addEventListener('click', () => recordPayment(d, refresh));
}

function receivePO(d, refresh) {
  // Goods received: add quantities to stock for catalogue items and log a bill to pay.
  // Imported goods: freight, duty and clearing are shared across the lines by value, so each item's cost is the landed cost.
  const extra = (+d.freight || 0) + (+d.duty || 0) + (+d.clearing || 0); const goods = docTotals(d).sub || 1;
  d.lines.forEach((l) => { const it = l.itemId && get('items', l.itemId); if (!it) return; const each = (+l.price || 0) + (extra && l.qty ? ((+l.price * +l.qty) / goods) * extra / +l.qty : 0);
    save('items', { id: it.id, stock: (+it.stock || 0) + (+l.qty || 0), ...(extra ? { cost: Math.round(each * 100) / 100 } : {}) }, 'Stock'); });
  if (extra) save('bills', { company: d.company, supplierId: '', ref: d.number, date: today(), due: today(), category: 'Cost of sales', desc: `Freight, duty and clearing on ${d.number}${d.agent ? ' (' + d.agent + ')' : ''}`, amount: extra, currency: 'ZMW', payments: [] }, 'Bill');
  save('bills', { company: d.company, supplierId: d.partyId, ref: d.number, date: today(), due: today(), category: 'Cost of sales', desc: `Goods on ${d.number}`, amount: docTotals(d).total, currency: d.currency, payments: [] }, 'Bill');
  save('documents', { id: d.id, status: 'received' });
  toast('Stock updated and bill added to Bills to pay');
  refresh();
}
export { successCheck, renderReceipt };
