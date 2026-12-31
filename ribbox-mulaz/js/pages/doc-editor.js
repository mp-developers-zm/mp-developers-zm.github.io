// Create or edit a quotation, invoice, credit note, delivery note or purchase order.
import { list, get, save, remove, nextNumber, data } from '../core/store.js';
import { docTotals } from '../core/calc.js';
import { renderDoc, printHTML, TITLES } from '../core/docs.js';
import { field } from '../core/form.js';
import { toast, shake, swapText, confirmBox } from '../core/ui.js';
import { money, esc, today, addDays, uid } from '../core/util.js';
import { head, coOptions, defaultCo } from './kit.js';
import { docActions } from './doc-actions.js';
import { livePreview, viewToggle } from '../core/live-preview.js';
import { bankOptions, BANK_DOCS } from '../core/banks.js';
import { safePic } from '../core/docs.js';
import { company } from '../core/store.js';
import { stamp } from '../core/approve.js';
import { currentUser } from '../core/auth.js';
import { overLimit, ageing } from './credit.js';

const TERMS = {
  quote: 'Prices valid for 30 days. Delivery time confirmed on order.', invoice: 'Payment due within 30 days of invoice date.',
  credit: '', delivery: 'Goods received in good order and condition.', po: 'Please confirm delivery date and quote our PO number on your invoice.',
};

export function render(el, { args }) {
  const [type, id] = args;
  const isNew = !id || id === 'new';
  const co = defaultCo();
  const d = isNew ? { id: uid('doc'), company: co, type, number: '', date: today(), due: addDays(today(), 30), partyId: '', currency: 'ZMW', vat: false, ref: '',
    status: 'draft', lines: [{ itemId: '', desc: '', qty: 1, price: 0, disc: 0 }], notes: '', terms: TERMS[type], vatMode: 'add', preparedBy: data().companies.find((c) => c.id === co)?.issuer || currentUser()?.name || '' } : structuredClone(get('documents', id));
  if (!d) { el.innerHTML = '<p>Document not found.</p>'; return; }
  const parties = () => (type === 'po' ? list('suppliers') : list('customers')).filter((p) => !p.companies || p.companies.includes(d.company));
  const items = () => list('items').filter((i) => i.company === d.company);

  el.innerHTML = `${head(isNew ? `New ${TITLES[type].toLowerCase()}` : `${TITLES[type]} ${d.number}`, isNew ? 'The number is given when you save.' : `Last saved on this device`,
    `<a class="btn ghost" href="#${type === 'delivery' ? 'deliveries' : type + 's'}">Back</a>${isNew ? '' : '<button class="btn ghost" id="del">Delete</button>'}<button class="btn" id="save"><span class="swap">Save</span></button>`)}
  <div class="editor">
    <form class="card pad ed-main" id="f" novalidate>
      <div class="grid-form">
        <div class="fld full"><label>Which company is this ${TITLES[type].toLowerCase()} from?</label><div class="co-pick">${data().companies.map((c) => `<label style="--c:${c.color}"><input type="radio" name="company" value="${c.id}"${c.id === d.company ? ' checked' : ''}><img src="${c.logo}" alt="${esc(c.short)}"></label>`).join('')}</div></div>
        <div id="party-wrap">${field({ name: 'partyId', label: type === 'po' ? 'Supplier' : 'Customer', type: 'select', blank: true, options: () => parties().map((p) => [p.id, p.name]), required: true }, d.partyId)}</div>
        ${field({ name: 'date', label: 'Date', type: 'date', required: true }, d.date)}
        ${type !== 'delivery' ? field({ name: 'due', label: type === 'quote' ? 'Valid until' : type === 'po' ? 'Deliver by' : 'Due date', type: 'date' }, d.due) : ''}
        ${field({ name: 'currency', label: 'Currency', type: 'select', options: [['ZMW', 'Kwacha (ZMW)'], ['USD', 'US dollar (USD)']] }, d.currency)}
        ${field({ name: 'ref', label: 'Reference', placeholder: 'Tender no., LPO, order no.' }, d.ref)}
        ${field({ name: 'number', label: 'Number', placeholder: 'Given on save', hint: isNew ? 'Leave empty for the next number, or type your own' : 'You can change it; it must not be used already' }, d.number)}
        ${field({ name: 'preparedBy', label: 'Prepared by', hint: 'Printed on the document' }, d.preparedBy)}
        ${type !== 'delivery' ? field({ name: 'vat', label: `VAT (${data().settings.vatRate}%)`, type: 'check' }, d.vat) : ''}
        ${type !== 'delivery' ? `<div class="fld" id="vm"${d.vat ? '' : ' hidden'}>${field({ name: 'vatMode', label: 'Prices', type: 'select', options: [['add', 'Add VAT on top of the prices'], ['incl', 'Prices already include VAT']] }, d.vatMode || 'add').replace(/^<div class="fld">|<\/div>$/g, '')}</div>` : ''}
        ${BANK_DOCS.includes(type) ? `<div id="bank-wrap">${bankField(d.company, d.bank)}</div>` : ''}
        <p class="full credit-warn" id="cw" hidden></p>
      </div>
      ${type === 'po' ? `<h3 class="ed-h">Where it comes from</h3><div class="grid-form">${field({ name: 'origin', label: 'Bought', type: 'select', options: [['local', 'In Zambia'], ['import', 'Imported']] }, d.origin || 'local')}
        <div class="imp grid-form full"${d.origin === 'import' ? '' : ' hidden'}>${field({ name: 'country', label: 'From which country' }, d.country)}${field({ name: 'shipVia', label: 'Shipped by', type: 'select', options: ['Sea', 'Air', 'Road', 'Courier'] }, d.shipVia)}${field({ name: 'incoterm', label: 'Terms (e.g. FOB, CIF)' }, d.incoterm)}
          ${field({ name: 'eta', label: 'Expected arrival', type: 'date' }, d.eta)}${field({ name: 'tracking', label: 'Tracking or bill of lading no.' }, d.tracking)}${field({ name: 'agent', label: 'Clearing agent' }, d.agent)}
          ${field({ name: 'freight', label: 'Freight (ZMW)', type: 'number' }, d.freight)}${field({ name: 'duty', label: 'Duty and VAT at the border (ZMW)', type: 'number' }, d.duty)}${field({ name: 'clearing', label: 'Clearing fees (ZMW)', type: 'number' }, d.clearing)}
          <p class="full note" id="landed"></p></div></div>` : ''}
      <h3 class="ed-h">Items</h3>
      <div class="lines-ed" id="lines"></div>
      <button type="button" class="btn ghost sm" id="add">＋ Add line</button>
      <div class="grid-form" style="margin-top:18px">${field({ name: 'terms', label: 'Terms', type: 'textarea', full: true, rows: 2 }, d.terms)}${field({ name: 'notes', label: 'Notes', type: 'textarea', full: true, rows: 2 }, d.notes)}</div>
    </form>
    <aside class="ed-side"><div class="grad-card"><span class="dt-k">Total</span><b class="ed-total" id="tot"></b><div id="totrows" class="ed-rows"></div>${isNew ? '' : '<div class="dt-act" id="acts"></div>'}</div>
      <div id="lp"></div></aside>
  </div>
  <datalist id="item-list">${items().map((i) => `<option value="${esc(i.name)}">`).join('')}</datalist>`;

  const f = el.querySelector('#f');
  const editor = el.querySelector('.editor');
  editor.after(viewToggle(editor, { floating: true }));
  // The preview shows the document as it will print: blank lines left out, number given on save.
  const lp = livePreview(el.querySelector('#lp'), () => renderDoc({ ...d, number: d.number || 'Given on save',
    lines: d.lines.some((l) => l.desc) ? d.lines.filter((l) => l.desc) : [{ desc: 'Your first item appears here', qty: 1, price: 0 }] }));
  const drawLines = () => {
    el.querySelector('#lines').innerHTML = `<div class="ln ln-h"><span>Description</span><span>Qty</span>${type !== 'delivery' ? '<span>Unit price</span><span>Disc %</span><span class="r">Amount</span>' : ''}<span></span></div>` + d.lines.map((l, i) => `<div class="ln" data-i="${i}">
      <input name="desc" list="item-list" value="${esc(l.desc)}" placeholder="Item or service" aria-label="Description">
      <input name="qty" type="number" step="any" value="${esc(l.qty)}" aria-label="Quantity">
      ${type !== 'delivery' ? `<input name="price" type="number" step="any" value="${esc(l.price)}" aria-label="Unit price"><input name="disc" type="number" step="any" value="${esc(l.disc || '')}" placeholder="0" aria-label="Discount"><b class="r">${money(l.qty * l.price * (1 - (l.disc || 0) / 100), d.currency)}</b>` : ''}
      <button type="button" class="icon-btn sm-x" aria-label="Remove line">×</button>${type === 'quote' ? picRow(l) : ''}</div>`).join('');
  };
  const totals = () => {
    const t = docTotals(d);
    el.querySelector('#tot').textContent = money(t.total, d.currency);
    el.querySelector('#totrows').innerHTML = `<span>Subtotal</span><b>${money(t.sub, d.currency)}</b>${d.vat ? `<span>VAT</span><b>${money(t.vat, d.currency)}</b>` : ''}<span>Lines</span><b>${d.lines.length}</b>`;

    lp.update();
  };
  const syncHead = () => {
    const v = Object.fromEntries(new FormData(f));
    Object.assign(d, { company: v.company, partyId: v.partyId, date: v.date, due: v.due || '', currency: v.currency, ref: v.ref, terms: v.terms, notes: v.notes, vat: !!f.elements.vat?.checked, vatMode: v.vatMode || 'add', number: (v.number || '').trim(), preparedBy: v.preparedBy, ...(BANK_DOCS.includes(type) ? { bank: v.bank || 'all' } : {}) });
    if (type === 'po') { Object.assign(d, { origin: v.origin, country: v.country, shipVia: v.shipVia, incoterm: v.incoterm, eta: v.eta, tracking: v.tracking, agent: v.agent, freight: +v.freight || 0, duty: +v.duty || 0, clearing: +v.clearing || 0 });
      const imp = el.querySelector('.imp'); if (imp) imp.hidden = v.origin !== 'import';
      const extra = (+v.freight || 0) + (+v.duty || 0) + (+v.clearing || 0); const goods = docTotals(d).total;
      const lc = el.querySelector('#landed'); if (lc) lc.textContent = extra ? `Landed cost: ${money(goods, d.currency)} goods + ${money(extra)} freight, duty and clearing. When the goods arrive, each item’s cost is updated to include its share.` : 'Add freight, duty and clearing to see the landed cost.'; }
    const vm = el.querySelector('#vm'); if (vm) vm.hidden = !d.vat;
    const cw = el.querySelector('#cw'); const cust = type === 'invoice' && get('customers', d.partyId);
    if (cw) { const over = cust && overLimit(cust, isNew ? docTotals(d).total : 0); cw.hidden = !over; if (over) cw.textContent = `${cust.name} already owes ${money(ageing(cust.id).total)} against a credit limit of ${money(cust.creditLimit)}. Check before you send this invoice.`; }
  };

  el.querySelector('#lines').addEventListener('input', (e) => {
    const row = e.target.closest('.ln'); if (!row || e.target.type === 'file') return;
    const l = d.lines[row.dataset.i]; const k = e.target.name;
    l[k] = k === 'desc' ? e.target.value : Number(e.target.value) || 0;
    if (k === 'desc') { const it = items().find((x) => x.name === e.target.value); if (it) { l.itemId = it.id; l.price = type === 'po' ? it.cost : it.price; drawLines(); } }
    const amt = row.querySelector('b.r'); if (amt) amt.textContent = money(l.qty * l.price * (1 - (l.disc || 0) / 100), d.currency);
    totals();
  });
  el.querySelector('#lines').addEventListener('click', (e) => { if (e.target.closest('.sm-x')) { d.lines.splice(e.target.closest('.ln').dataset.i, 1); if (!d.lines.length) d.lines.push({ desc: '', qty: 1, price: 0 }); drawLines(); totals(); } });
  // Item pictures on quotations: optional, shrunk on this device before they are kept.
  el.querySelector('#lines').addEventListener('change', async (e) => {
    if (!e.target.matches('input[data-pic]')) return; const file = e.target.files[0]; if (!file) return;
    const l = d.lines[e.target.closest('.ln').dataset.i];
    try { l.img = await pictureOf(file); drawLines(); lp.update(); toast('Picture added to the item'); } catch (err) { toast(err.message, 'err'); }
  });
  el.querySelector('#lines').addEventListener('click', (e) => { if (e.target.closest('[data-unpic]')) { delete d.lines[e.target.closest('.ln').dataset.i].img; drawLines(); lp.update(); } });
  el.querySelector('#add').onclick = () => { d.lines.push({ itemId: '', desc: '', qty: 1, price: 0, disc: 0 }); drawLines(); el.querySelector('.ln:last-child input').focus(); };
  f.addEventListener('input', (e) => { if (!e.target.closest('#lines')) { syncHead(); lp.update(); } });
  f.addEventListener('change', (e) => {
    syncHead();
    if (e.target.name === 'company') {
      el.querySelector('#party-wrap').innerHTML = field({ name: 'partyId', label: type === 'po' ? 'Supplier' : 'Customer', type: 'select', blank: true, options: () => parties().map((p) => [p.id, p.name]), required: true }, '');
      el.querySelector('#item-list').innerHTML = items().map((i) => `<option value="${esc(i.name)}">`).join('');
      const bw = el.querySelector('#bank-wrap'); if (bw) { d.bank = 'all'; bw.innerHTML = bankField(d.company, 'all'); lp.update(); }
    }
    totals();
  });

  el.querySelector('#save').onclick = async (e) => {
    syncHead();
    const btn = e.currentTarget;
    if (!d.partyId) { shake(el.querySelector('#party-wrap .fld'), `Choose a ${type === 'po' ? 'supplier' : 'customer'}`); return; }
    if (!d.lines.some((l) => l.desc)) { shake(el.querySelector('#lines'), 'Add at least one item'); return; }
    d.lines = d.lines.filter((l) => l.desc);
    if (d.number && list('documents').some((x) => x.id !== d.id && x.company === d.company && x.number === d.number)) { shake(f.elements.number.closest('.fld'), `${d.number} is already used. Pick another number or leave it empty.`); return; }
    if (!d.number) d.number = nextNumber(d.company, type);
    swapText(btn, 'Saving…');
    await stamp(d);
    save('documents', d, TITLES[type]);
    setTimeout(() => { swapText(btn, 'Saved'); toast(`${TITLES[type]} ${d.number} saved`); }, 260);
    setTimeout(() => { if (isNew) location.hash = `#doc-${type}-${d.id}`; else swapText(btn, 'Save'); }, 1100);
  };
  el.querySelector('#del')?.addEventListener('click', async () => { if (await confirmBox(`Delete ${d.number}? This cannot be undone.`)) { remove('documents', d.id, TITLES[type]); toast('Deleted'); history.back(); } });
  if (!isNew) docActions(el.querySelector('#acts'), get('documents', d.id), () => render(el, { args }));
  drawLines(); totals();
}
export { renderDoc, printHTML };

// Which of the company's bank accounts to print: one, both (all) or none.
function bankField(co, value) {
  const opts = bankOptions(company(co));
  const v = opts.some(([k]) => k === value) ? value : (opts.some(([k]) => k === 'all') ? 'all' : opts[0]?.[0]);
  return field({ name: 'bank', label: 'Bank details to show', type: 'select', options: opts, hint: 'Add or edit accounts in Settings › Companies' }, v);
}

const picRow = (l) => `<div class="ln-pic">${safePic(l.img) ? `<img src="${safePic(l.img)}" alt="">` : ''}<label class="btn ghost sm">${l.img ? 'Change picture' : 'Add picture'}<input type="file" accept="image/png,image/jpeg,image/webp" data-pic hidden></label>${l.img ? '<button type="button" class="btn ghost sm" data-unpic>Remove picture</button>' : '<small>Optional. Shows next to the item on the quotation.</small>'}</div>`;

// A picture of the item, made small (about 600 px) so quotations stay light on the device.
async function pictureOf(file) {
  if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) throw new Error('Choose a JPG, PNG or WebP picture');
  if (file.size > 15 * 1024 * 1024) throw new Error('That picture is over 15 MB');
  const img = await createImageBitmap(file).catch(() => null); if (!img) throw new Error('That picture could not be opened');
  const sc = Math.min(1, 600 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.78);
}
