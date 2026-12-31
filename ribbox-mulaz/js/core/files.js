// File store: uploaded files (slips, contracts, photos, drafts) live in the browser's IndexedDB,
// which holds far more than normal storage. The record keeps only the file's name, size and id.
import { uid } from './util.js';

const DB = 'ribbox-mulaz-files'; const STORE = 'blobs';
export const MAX_FILE = 10 * 1024 * 1024;
const OK_TYPES = /^(image\/(png|jpe?g|webp|gif|heic|heif)|application\/pdf|application\/msword|application\/vnd\.openxmlformats-officedocument\.|application\/vnd\.ms-excel|text\/(plain|csv))/;
let dbp = null;
const open = () => dbp || (dbp = new Promise((res, rej) => {
  if (!('indexedDB' in window)) { rej(new Error('This browser cannot keep files')); return; }
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE);
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
}));
const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction(STORE, mode); const out = fn(t.objectStore(STORE)); t.oncomplete = () => res(out?.result ?? out); t.onerror = () => rej(t.error); }); };

export function checkFile(file) {
  if (!file) return 'Choose a file first.';
  if (file.size > MAX_FILE) return `${file.name} is larger than 10 MB.`;
  if (file.type && !OK_TYPES.test(file.type)) return `${file.name} is not a picture, PDF, Word, Excel or text file.`;
  return '';
}
// Pictures are shrunk so a phone photo does not fill the device.
async function shrink(file) {
  if (!/^image\/(png|jpe?g|webp)$/.test(file.type) || file.size < 400 * 1024) return file;
  const img = await createImageBitmap(file).catch(() => null); if (!img) return file;
  const s = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob((b) => res(b ? new File([b], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file), 'image/jpeg', 0.8));
}
export async function putFile(file) {
  const err = checkFile(file); if (err) throw new Error(err);
  const f = await shrink(file); const id = uid('f');
  await tx('readwrite', (s) => s.put(f, id));
  return { id, name: f.name || file.name, type: f.type || file.type || 'application/octet-stream', size: f.size };
}
export const getFile = (id) => tx('readonly', (s) => s.get(id));
export const dropFile = (id) => tx('readwrite', (s) => s.delete(id)).catch(() => {});
export async function openFile(meta) {
  const blob = await getFile(meta.id);
  if (!blob) throw new Error('This file is not on this device. It may have been added on another device.');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = meta.name; a.rel = 'noopener';
  if (/^image\/|application\/pdf/.test(meta.type)) a.target = '_blank';
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
}
export const fileSize = (n) => (!n ? '' : n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

// Save any made file (PDF, Word, CSV) to the device. Phones get the share sheet where it works.
export async function saveBlob(name, blob) {
  const file = typeof File === 'function' ? new File([blob], name, { type: blob.type }) : null;
  if (matchMedia('(pointer:coarse)').matches && file && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e?.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
export const safeName = (...parts) => parts.filter((p) => p && p !== '—').join(' ').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 110) || 'Document';
