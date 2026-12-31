// Approvals and signatures. Documents that leave the company (quotations, invoices, receipts, credit and
// delivery notes, purchase orders, letters) carry the approver's signature only once an admin approves
// them. An approval keeps a SHA-256 fingerprint of the document as it was approved, so any later change
// puts it back to "needs approval". Letters can have two signers, each approving from their own account.
import { data, persist, log } from './store.js';
import { currentUser, isAdmin } from './auth.js';
import { fdate } from './util.js';

const SKIP = new Set(['status', 'approval', 'approvalAsk', 'signoffs', 'fp', 'created', 'refId', 'history', 'files', 'payments']);
const enc = new TextEncoder();
const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.keys(v).sort().reduce((o, k) => { if (!SKIP.has(k)) o[k] = canon(v[k]); return o; }, {}) : v);
export async function fingerprint(rec) {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(JSON.stringify(canon(rec))));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
// Call before saving a document so its fingerprint is current.
export async function stamp(rec) { rec.fp = await fingerprint(rec); return rec; }

// On the live system approvals stay off until an admin turns them on.
export const required = () => data().settings.approvals?.required === true;
const user = (id) => (data().users || []).find((u) => u.id === id) || (currentUser()?.id === id ? currentUser() : null);

// One approver (documents and receipts).
export function state(rec) {
  if (rec.approval && rec.approval.fp && rec.approval.fp === rec.fp) return 'approved';
  if (rec.approval) return 'changed';
  if (rec.approvalAsk) return 'asked';
  return 'none';
}
export const STATE_LABEL = { approved: ['Approved', 'green'], changed: ['Changed since approval', 'amber'], asked: ['Waiting for approval', 'blue'], none: ['Not approved yet', 'grey'] };

export async function approve(rec) {
  const u = currentUser(); if (!isAdmin()) throw new Error('Only an admin can approve');
  if (!rec.fp) await stamp(rec);
  rec.approval = { by: u.id, name: u.name, title: u.title || u.role, at: new Date().toISOString(), fp: rec.fp };
  delete rec.approvalAsk; log('Approved', rec.number || rec.ref || rec.subject || rec.id); persist();
}
export function unapprove(rec) { delete rec.approval; log('Approval removed', rec.number || rec.ref || rec.id); persist(); }
export function ask(rec) { const u = currentUser(); rec.approvalAsk = { by: u.id, name: u.name, at: new Date().toISOString() }; log('Asked for approval', rec.number || rec.ref || rec.id); persist(); }

// The signature block for a printed document, or null when not approved.
export function signed(rec) {
  if (state(rec) !== 'approved') return null;
  const a = rec.approval; const u = user(a.by);
  return { img: u?.signature || '', name: a.name, title: a.title || '', date: fdate(a.at.slice(0, 10)) };
}

// Letters: up to two signers, each one linked to an account.
export function signers(l) {
  const one = { user: l.signUser || '', name: l.signName || '', title: l.signTitle || '' };
  const two = l.sign2Name || l.sign2User ? { user: l.sign2User || '', name: l.sign2Name || '', title: l.sign2Title || '' } : null;
  const list = two ? [one, two] : [one];
  return l.signFirst === '2' && two ? [two, one] : list;
}
export function signoff(l, userId) { const s = l.signoffs?.[userId]; return s && s.fp === l.fp ? s : null; }
export function letterState(l) {
  const linked = signers(l).filter((s) => s.user);
  if (!linked.length) return state(l);
  const done = linked.filter((s) => signoff(l, s.user)).length;
  if (done === linked.length) return 'approved';
  if (Object.keys(l.signoffs || {}).length) return done ? 'partly' : 'changed';
  return l.approvalAsk ? 'asked' : 'none';
}
STATE_LABEL.partly = ['Signed by one of two', 'blue'];
export async function signLetter(l) {
  const u = currentUser(); if (!signers(l).some((s) => s.user === u.id)) throw new Error('You are not a signer on this letter');
  if (!l.fp) await stamp(l);
  l.signoffs = { ...(l.signoffs || {}), [u.id]: { at: new Date().toISOString(), fp: l.fp } };
  delete l.approvalAsk; log('Signed letter', l.ref || l.subject); persist();
}
export function letterSig(l, s) {
  if (s.user) { const so = signoff(l, s.user); const u = user(s.user); return so ? { img: u?.signature || '', date: fdate(so.at.slice(0, 10)) } : null; }
  const a = signed(l); return a ? { img: a.img, date: a.date } : null;
}

// May the person print, download or send this record now?
export function canRelease(rec, kind = 'doc') {
  if (!required() || isAdmin()) return true;
  return (kind === 'letter' ? letterState(rec) : state(rec)) === 'approved';
}
// Everything waiting for the signed-in person's approval or signature.
export function waiting() {
  const d = data(); const me = currentUser(); const out = [];
  if (isAdmin()) {
    d.documents.filter((x) => x.status !== 'void' && ['asked', 'changed'].includes(state(x))).forEach((x) => out.push({ kind: 'doc', rec: x }));
    d.receipts.filter((x) => ['asked', 'changed'].includes(state(x))).forEach((x) => out.push({ kind: 'receipt', rec: x }));
  }
  d.letters.forEach((l) => { const mine = signers(l).some((s) => s.user === me?.id) && !signoff(l, me.id);
    const noLinked = !signers(l).some((s) => s.user) && isAdmin() && ['asked', 'changed'].includes(state(l));
    if (mine || noLinked) out.push({ kind: 'letter', rec: l }); });
  return out;
}
