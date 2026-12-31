// Bank accounts per company. A company can hold several accounts; each quotation, invoice
// and receipt picks which ones to print: one account, all of them, or none.
import { uid } from './util.js';

const nameOf = (text) => (String(text || '').split(/[·,\n]/)[0] || 'Bank').replace(/\s*Bank.*$/i, '').trim() || 'Bank';

// Older data keeps one bank line on the company. Turn it into the first account in the list.
export function ensureBanks(db) {
  for (const c of db.companies || []) {
    if (Array.isArray(c.banks)) continue;
    c.banks = c.bank ? [{ id: uid('bk'), name: nameOf(c.bank), details: c.bank }] : [];
  }
}

// The company's accounts; older data keeps one bank line, which counts as the first account.
export const banksOf = (c) => (Array.isArray(c?.banks) ? c.banks : c?.bank ? [{ id: 'bk_main', name: nameOf(c.bank), details: c.bank }] : []);

export const BANK_DOCS = ['quote', 'invoice', 'receipt'];
// doc.bank: an account id, 'all' or 'none'. Records without a choice print every account.
export function chosenBanks(c, rec) {
  const list = banksOf(c);
  const pick = rec?.bank || 'all';
  if (pick === 'none') return [];
  if (pick === 'all') return list;
  const one = list.find((b) => b.id === pick);
  return one ? [one] : list;
}
export function bankOptions(c) {
  const list = banksOf(c);
  const opts = list.map((b) => [b.id, b.name]);
  if (list.length > 1) opts.push(['all', list.length === 2 ? `Both (${list.map((b) => b.name).join(' and ')})` : 'All of them']);
  opts.push(['none', 'None']);
  return opts;
}
// The short line used in the letterhead footer: the first line of each account.
export const bankLine = (banks) => banks.map((b) => String(b.details || '').split('\n')[0]).filter(Boolean).join('   |   ');
