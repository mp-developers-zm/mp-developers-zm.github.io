// Credit control: who owes what and how late, each customer's credit limit, and a statement of account
// on the letterhead with a ready reminder message.
import { data, list, save, get, company } from '../core/store.js';
import { invoiceBalance, toZMW, docTotals } from '../core/calc.js';
import { modal, toast, dropdown } from '../core/ui.js';
import { formGrid, table } from '../core/form.js';
import { formData, esc, today, addDays, money, fdate, sum, daysBetween } from '../core/util.js';
import { letterhead, printHTML } from '../core/docs.js';
import { chosenBanks } from '../core/banks.js';
import { head, stat, popAll, coChip } from './kit.js';

export const AGES = [['now', 'Not due yet'], ['d30', '1 to 30 days late'], ['d60', '31 to 60'], ['d90', '61 to 90'], ['old', 'Over 90 days']];
export function ageing(customerId, co = null) {
  const out = { now: 0, d30: 0, d60: 0, d90: 0, old: 0, total: 0, oldest: 0, invoices: [] };
  list('documents').filter((d) => d.type === 'invoice' && d.partyId === customerId && d.status !== 'draft' && d.status !== 'void' && (!co || d.company === co)).forEach((d) => {
    const bal = toZMW(invoiceBalance(d), d.currency); if (bal <= 0.005) return;
    const late = d.due ? daysBetween(d.due, today()) : 0;
    const k = late <= 0 ? 'now' : late <= 30 ? 'd30' : late <= 60 ? 'd60' : late <= 90 ? 'd90' : 'old';
    out[k] += bal; out.total += bal; out.oldest = Math.max(out.oldest, late); out.invoices.push({ d, bal, late });
  });
  return out;
}
export const overLimit = (c, extra = 0) => +c.creditLimit > 0 && ageing(c.id).total + extra > +c.creditLimit;

export function render(el) {
  let sort = 'owed';
  const co = data().settings.scope === 'all' ? null : data().settings.scope;
  const draw = () => {
    const rows = list('customers').filter((c) => !co || (c.companies || []).includes(co)).map((c) => ({ c, a: ageing(c.id, co) })).filter((x) => x.a.total > 0 || +x.c.creditLimit > 0);
    rows.sort((x, y) => (sort === 'late' ? y.a.oldest - x.a.oldest : y.a.total - x.a.total));
    const tot = (k) => sum(rows, (x) => x.a[k]);
    el.innerHTML = `${head('Credit control', 'Who owes you, how late it is, and each customer’s credit limit. Send a statement with one tap.')}
      <section class="stats">${stat('Customers owe', money(tot('total')), `${rows.filter((x) => x.a.total > 0).length} customers`)}${stat('Past due', money(tot('total') - tot('now')), 'Late invoices', tot('total') - tot('now') > 0 ? 'warn' : '')}${stat('Over 90 days', money(tot('old')), 'Hardest to collect', tot('old') > 0 ? 'bad' : '')}${stat('Over their limit', String(rows.filter((x) => overLimit(x.c)).length), 'Customers above the agreed limit')}</section>
      <section class="card pad"><div class="age-bar">${AGES.map(([k, l]) => { const v = tot(k); const w = tot('total') ? (v / tot('total')) * 100 : 0; return w ? `<span class="age-${k}" style="--w:${w}%" title="${esc(l)}: ${money(v)}"></span>` : ''; }).join('')}</div>
        <div class="legend age-leg">${AGES.map(([k, l]) => `<span class="age-${k}">${esc(l)} ${money(tot(k))}</span>`).join('')}</div></section>
      <div class="filters"><span class="lbl">Sort by</span><div class="seg" id="sort">${[['owed', 'Most owed'], ['late', 'Most late']].map(([k, l]) => `<button data-s="${k}" class="${sort === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <section class="card pad">${table([{ key: (x) => x.c.name, label: 'Customer' }, ...AGES.map(([k, l]) => ({ key: (x) => (x.a[k] ? money(x.a[k]) : '—'), label: l, cls: 'r' })), { key: (x) => money(x.a.total), label: 'Total', cls: 'r' },
        { key: (x) => (+x.c.creditLimit > 0 ? `${money(x.c.creditLimit)} ${overLimit(x.c) ? '<span class="badge red">Over</span>' : ''}` : '<span class="muted">No limit</span>'), label: 'Credit limit', html: true, cls: 'r' }],
      rows, { rowAttr: (x) => `data-id="${x.c.id}"`, emptyText: 'Nobody owes you anything right now.' })}</section>`;
    popAll(el);
    el.querySelector('#sort').onclick = (e) => { const b = e.target.closest('button'); if (b) { sort = b.dataset.s; draw(); } };
    el.querySelector('tbody')?.addEventListener('click', (e) => { const tr = e.target.closest('tr[data-id]'); if (!tr) return; const c = get('customers', tr.dataset.id);
      dropdown(tr.querySelector('td:last-child'), [{ label: 'Statement of account', run: () => statement(c, co) }, { label: 'Copy reminder message', run: () => copyReminder(c, co) }, { label: 'Set credit limit', run: () => setLimit(c, draw) }]); });
  };
  draw();
}

function setLimit(c, redraw) {
  const dlg = modal({ title: `Credit limit for ${c.name}`, body: formGrid([{ name: 'creditLimit', label: 'Most they may owe at one time (ZMW)', type: 'number', hint: 'Leave at 0 for no limit. New invoices warn you when this is passed.' }, { name: 'creditDays', label: 'Days to pay', type: 'number', hint: 'Used as the due date on new invoices' }], c),
    actions: '<button class="btn ghost" value="cancel">Cancel</button><button class="btn" value="ok" id="ok">Save</button>' });
  dlg.querySelector('#ok').addEventListener('click', () => { const v = formData(dlg.querySelector('form')); save('customers', { id: c.id, creditLimit: +v.creditLimit || 0, creditDays: +v.creditDays || '' }, 'Credit limit'); toast('Credit limit saved'); redraw(); });
}
function reminder(c, a, co) {
  const cp = company(co || (c.companies || ['rbx'])[0]);
  return `Good day ${c.contact || c.name},\n\nPlease find your statement from ${cp.name}. The balance is ${money(a.total)}${a.total - a.now > 0 ? `, of which ${money(a.total - a.now)} is past due` : ''}.\n\nPayment can be made to ${chosenBanks(cp).map((b) => b.details.replace(/\n/g, ', ')).join(' or ')}. If you have already paid, kindly share the proof of payment so we can update our records.\n\nThank you for your business.\n${data().settings.user.name}\n${cp.name}`;
}
async function copyReminder(c, co) { const t = reminder(c, ageing(c.id, co), co); try { await navigator.clipboard.writeText(t); toast('Reminder copied. Paste it into WhatsApp or an email.'); } catch { modal({ title: 'Reminder message', body: `<textarea rows="10" class="full" readonly>${esc(t)}</textarea>` }); } }
export function statement(c, co, from = addDays(today(), -180)) {
  const cp = company(co || (c.companies || ['rbx'])[0]);
  const inv = list('documents').filter((d) => d.type === 'invoice' && d.partyId === c.id && d.company === cp.id && d.status !== 'draft' && d.date >= from).sort((a, b) => (a.date > b.date ? 1 : -1));
  const recs = list('receipts').filter((r) => r.partyId === c.id && r.company === cp.id && r.date >= from);
  const lines = [...inv.map((d) => ({ date: d.date, what: `Invoice ${d.number}`, debit: toZMW(docTotals(d).total, d.currency), credit: 0 })), ...recs.map((r) => ({ date: r.date, what: `Payment ${r.number}`, debit: 0, credit: toZMW(r.amount, r.currency) }))].sort((a, b) => (a.date > b.date ? 1 : -1));
  let bal = 0; const a = ageing(c.id, cp.id);
  printHTML(letterhead(cp, `<div class="meta"><div><span class="k">Statement for</span><b>${esc(c.name)}</b><span>${esc(c.address || '')}</span></div><div class="meta-r"><span><i>Date</i>${fdate(today())}</span><span><i>From</i>${fdate(from)}</span></div></div>
    <table class="lines"><thead><tr><th>Date</th><th>Details</th><th class="r">Charged</th><th class="r">Paid</th><th class="r">Balance</th></tr></thead><tbody>${lines.map((l) => { bal += l.debit - l.credit; return `<tr><td>${fdate(l.date)}</td><td>${esc(l.what)}</td><td class="r">${l.debit ? money(l.debit) : ''}</td><td class="r">${l.credit ? money(l.credit) : ''}</td><td class="r">${money(bal)}</td></tr>`; }).join('') || '<tr><td colspan="5">Nothing in this period</td></tr>'}</tbody></table>
    <table class="lines"><thead><tr>${AGES.map(([, l]) => `<th class="r">${esc(l)}</th>`).join('')}<th class="r">Total owed</th></tr></thead><tbody><tr>${AGES.map(([k]) => `<td class="r">${money(a[k])}</td>`).join('')}<td class="r">${money(a.total)}</td></tr></tbody></table>
    <div class="totals"><span class="grand">Amount due</span><b class="grand">${money(a.total)}</b></div><div class="terms"><span class="k">How to pay</span>${chosenBanks(cp).map((b) => `<p>${esc(b.details)}</p>`).join('')}</div>`, 'Statement of Account'), { name: `Statement ${c.name} ${today()}` });
}
