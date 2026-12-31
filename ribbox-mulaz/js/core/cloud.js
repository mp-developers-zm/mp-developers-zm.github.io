// Sign-in and worker profiles on the live database. The signed-in profile is kept on the
// device so the system still opens without internet after the first sign-in.
import { SUPABASE_URL, SUPABASE_KEY, LOGIN_DOMAIN } from './config.js';

export const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'rm-auth', detectSessionInUrl: false },
});

const PKEY = 'rm-profile';
const LOCAL_KEYS = ['rm-live-data', 'rm-shadow', 'rm-outbox', 'rm-cursor', 'rm-audit-out', 'rm-pin', PKEY];
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } };

let prof = read(PKEY);
export const profile = () => prof;

// Phone numbers become a private login name, so workers without email can sign in.
// Zambian numbers are stored one way (260...), so 097..., +260 97... and 97... all match.
export function phoneDigits(v) {
  let d = String(v).replace(/\D/g, '');
  if (d.length === 10 && d.startsWith('0')) d = '260' + d.slice(1);
  else if (d.length === 9) d = '260' + d;
  return d;
}
export function loginEmail(v) {
  const s = String(v || '').trim().toLowerCase();
  return /^\+?[\d\s()-]{9,18}$/.test(s) ? `${phoneDigits(s)}@${LOGIN_DOMAIN}` : s;
}
export const shownLogin = (email) => (email || '').endsWith('@' + LOGIN_DOMAIN) ? '+' + email.split('@')[0] : email;

export function clearDevice() { LOCAL_KEYS.forEach((k) => { try { localStorage.removeItem(k); } catch { /* blocked */ } }); prof = null; }

async function fetchProfile(id) {
  const { data, error } = await client.from('profiles').select('id, name, email, role, companies, active').eq('id', id).maybeSingle();
  if (error) throw error;
  return data;
}

// Sign in with a name picked from the list and a 5-digit PIN. The server checks the PIN,
// locks the account after 5 wrong tries, and hands back a session.
export async function signIn(userId, pin) {
  if (!navigator.onLine) return { ok: false, msg: 'No internet. Connect to sign in.' };
  const r = await manage({ action: 'login', user_id: userId, pin });
  if (!r.ok) return { ok: false, msg: r.msg };
  const { error } = await client.auth.setSession({ access_token: r.access_token, refresh_token: r.refresh_token });
  if (error) return { ok: false, msg: 'Could not sign in. Try again.' };
  let p = null;
  try { p = await fetchProfile(userId); } catch { /* handled below */ }
  if (!p || !p.active) { await client.auth.signOut(); return { ok: false, msg: 'This account has no access. Ask the admin.' }; }
  const fresh = !prof || prof.id !== p.id;
  if (fresh) clearDevice(); // start clean: nobody else's data stays on this device
  prof = p; write(PKEY, p);
  await rememberPin(p.id, pin);
  return { ok: true, user: p, fresh };
}

// The screen lock after 15 quiet minutes checks the PIN on the device, so it works offline too.
const enc = new TextEncoder();
async function pinHash(id, pin) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('rm-lock:' + id), iterations: 210000 }, key, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function rememberPin(id, pin) { write('rm-pin', { id, h: await pinHash(id, pin) }); }
export async function checkPinHere(pin) {
  const saved = read('rm-pin');
  return !!(saved && prof && saved.id === prof.id && saved.h === (await pinHash(prof.id, pin)));
}

// Names for the sign-in screen, kept on the device for when the internet is down.
export const cachedPeople = () => read('rm-people') || [];
export async function fetchPeople() {
  const r = await manage({ action: 'people' });
  if (r.ok && Array.isArray(r.people)) { write('rm-people', r.people); return r.people; }
  return null;
}

// Called in the background: picks up role changes, and signs out disabled accounts.
export async function refreshProfile() {
  if (!prof || !navigator.onLine) return prof;
  const { data } = await client.auth.getSession();
  if (!data.session) return prof;
  try {
    const p = await fetchProfile(prof.id);
    if (!p || !p.active) { forcedOut('Your account was turned off by the admin.'); return null; }
    const changed = JSON.stringify(p) !== JSON.stringify(prof);
    prof = p; write(PKEY, p);
    return changed ? 'changed' : prof;
  } catch { return prof; }
}

let onForcedOut = () => {};
export const whenForcedOut = (f) => { onForcedOut = f; };
function forcedOut(msg) { client.auth.signOut().catch(() => {}); clearDevice(); onForcedOut(msg); }
client.auth.onAuthStateChange((evt) => { if (evt === 'SIGNED_OUT' && prof) forcedOut('You were signed out. Please sign in again.'); });

export async function signOut() { const p = prof; prof = null; clearDevice(); if (p) await client.auth.signOut().catch(() => {}); }

export async function hasSession() { const { data } = await client.auth.getSession(); return !!data.session; }

// Account management goes through the server function, which holds the admin key.
export async function manage(body) {
  const { data, error } = await client.functions.invoke('manage-users', { body });
  if (error) {
    let msg = 'Could not reach the server. Check the internet.';
    try { const j = await error.context.json(); if (j?.error) msg = j.error; } catch { /* keep default */ }
    return { ok: false, msg };
  }
  return { ok: true, ...data };
}

export async function listProfiles() {
  const { data, error } = await client.from('profiles').select('id, name, email, role, companies, active, created_at').order('created_at');
  if (error) throw error;
  return data;
}
export async function updateProfile(id, patch) {
  const { error } = await client.from('profiles').update(patch).eq('id', id);
  if (error) throw error;
}
export async function changePin(current, pin) {
  const r = await manage({ action: 'set_pin', current, pin });
  if (r.ok) await rememberPin(prof.id, pin);
  return r;
}
