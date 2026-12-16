// Read-only: every staff profile (users) next to its login (Firebase Auth),
// what each one owns, and which names appear more than once.
// Used to sort out duplicate staff entries before merging or switching
// anything off. Changes nothing. Emails are shortened in the output.
//   GOOGLE_APPLICATION_CREDENTIALS=key.json FIREBASE_PROJECT=<project> node scripts/staff-logins.mjs
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

const projectId = process.env.FIREBASE_PROJECT || 'unacademy-nashik-erp';
initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId } : { credential: applicationDefault(), projectId });
const db = getFirestore();
const auth = getAuth();

const mask = (e) => {
  if (!e) return '-';
  const [u, d] = String(e).split('@');
  // Company addresses all start "con-", so keep enough to tell them apart.
  return `${u.slice(0, /unacademy/i.test(d || '') ? 12 : 5)}…@${d || ''}`;
};
const day = (t) => {
  if (!t) return '-';
  const d = t.toDate ? t.toDate() : new Date(t);
  return isNaN(d) ? '-' : d.toISOString().slice(0, 10);
};
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '');

// Logins
const logins = new Map();
let next;
do {
  const page = await auth.listUsers(1000, next);
  page.users.forEach(u => logins.set(u.uid, u));
  next = page.pageToken;
} while (next);

// Profiles
const users = (await db.collection('users').get()).docs
  .filter(d => d.id !== 'metadata_bde_list')
  .map(d => ({ id: d.id, ...d.data() }));

// What each uid owns
const own = new Map();
const bump = (uid, k) => { if (!uid) return; const r = own.get(uid) || {}; r[k] = (r[k] || 0) + 1; own.set(uid, r); };
// The names written on records, per uid (to name ids that lost their profile)
const seen = new Map();
const saw = (uid, name) => { if (!uid || !name) return; const m = seen.get(uid) || new Map(); m.set(name, (m.get(name) || 0) + 1); seen.set(uid, m); };
const namesOf = (uid) => [...(seen.get(uid) || new Map())].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n, c]) => `${n} x${c}`).join(', ') || '?';
(await db.collection('admissions').get()).docs.forEach(d => {
  const a = d.data();
  bump(a.counsellorId, 'adm'); saw(a.counsellorId, a.counsellorName);
  if (a.bookedById && a.bookedById !== a.counsellorId) bump(a.bookedById, 'booked');
});
(await db.collection('leads').get()).docs.forEach(d => { const x = d.data(); bump(x.assignedTo, 'leads'); saw(x.assignedTo, x.assignedToName); });
// Last time each uid made an admission
const lastAdm = new Map();
(await db.collection('admissions').get()).docs.forEach(d => {
  const a = d.data(); const t = a.createdAt?.toDate?.() || (a.createdAt ? new Date(a.createdAt) : null);
  if (a.counsellorId && t && !isNaN(t) && (!lastAdm.has(a.counsellorId) || lastAdm.get(a.counsellorId) < t)) lastAdm.set(a.counsellorId, t);
});
(await db.collection('tele_leads').get()).docs.forEach(d => bump(d.data().assignedTo, 'tele'));
(await db.collection('calls').get()).docs.forEach(d => bump(d.data().byUid, 'calls'));

// Last ERP login per uid
const last = new Map();
(await db.collection('login_audit_logs').get()).docs.forEach(d => {
  const x = d.data(); const t = x.timestamp?.toDate?.();
  if (x.uid && t && (!last.has(x.uid) || last.get(x.uid) < t)) last.set(x.uid, t);
});

const line = (u) => {
  const l = logins.get(u.id);
  const o = own.get(u.id) || {};
  const state = [
    u.verified === false ? 'PENDING' : 'verified',
    u.isActive === false ? 'OFF' : 'on',
    !l ? 'NO LOGIN' : l.disabled ? 'login DISABLED' : 'login ok',
  ].join(', ');
  const providers = l ? l.providerData.map(p => p.providerId.replace('.com', '')).join('+') || 'password?' : '-';
  return [
    `  ${String(u.name || '(no name)').slice(0, 26).padEnd(26)}`,
    `${String(u.role || '-').padEnd(11)}`,
    `${String(u.centerId || u.CenterId || '-').padEnd(13)}`,
    `${mask(u.email || l?.email).padEnd(24)}`,
    `${providers.padEnd(15)}`,
    `${state.padEnd(34)}`,
    `made ${day(u.createdAt || l?.metadata?.creationTime)}`,
    `last ${last.has(u.id) ? day(last.get(u.id)) : day(l?.metadata?.lastSignInTime)}`,
    `| adm ${o.adm || 0} booked ${o.booked || 0} leads ${o.leads || 0} tele ${o.tele || 0} calls ${o.calls || 0}`,
    `| ${u.id.slice(0, 6)}`,
  ].join(' ');
};

// 1. Names that appear more than once (same name, or one name inside the other)
const groups = new Map();
users.forEach(u => { const k = norm(u.name); if (!k) return; groups.set(k, [...(groups.get(k) || []), u]); });
console.log('\n=== Same name on more than one profile ===');
let any = false;
[...groups].filter(([, v]) => v.length > 1).forEach(([k, v]) => { any = true; console.log(`\n${k}`); v.forEach(u => console.log(line(u))); });
if (!any) console.log('  none with exactly the same name');

console.log('\n=== First names shared by more than one profile ===');
const first = new Map();
users.forEach(u => { const k = norm(String(u.name || '').trim().split(/\s+/)[0]); if (k.length < 3) return; first.set(k, [...(first.get(k) || []), u]); });
[...first].filter(([, v]) => v.length > 1).forEach(([k, v]) => { console.log(`\n${k}`); v.forEach(u => console.log(line(u))); });

// 2. Logins that have no profile (sign in works, then "register details")
console.log('\n=== Logins with no staff profile ===');
[...logins.values()].filter(l => !users.some(u => u.id === l.uid)).forEach(l => {
  const o = own.get(l.uid) || {};
  console.log(`  ${mask(l.email).padEnd(24)} ${(l.providerData.map(p => p.providerId).join('+') || '-').padEnd(20)} made ${day(l.metadata.creationTime)} last ${day(l.metadata.lastSignInTime)} | owns adm ${o.adm || 0} leads ${o.leads || 0} last adm ${day(lastAdm.get(l.uid))} | ${l.uid.slice(0, 6)} | names on records: ${namesOf(l.uid)}`);
});

// 3. Things owned by an id that has no profile
console.log('\n=== Owners with no staff profile ===');
[...own].filter(([uid]) => !users.some(u => u.id === uid)).forEach(([uid, o]) => {
  if (['unknown', 'Unknown', '(none)'].includes(uid)) { console.log(`  "${uid}": ${JSON.stringify(o)}`); return; }
  console.log(`  ${uid.slice(0, 6)} ${logins.has(uid) ? 'has login' : 'no login'} ${JSON.stringify(o)} names: ${namesOf(uid)}`);
});

// 4. Everyone, by centre and role
console.log('\n=== All staff profiles ===');
users.sort((a, b) => `${a.centerId}${a.role}${a.name}`.localeCompare(`${b.centerId}${b.role}${b.name}`)).forEach(u => console.log(line(u)));
console.log(`\n${users.length} profiles, ${logins.size} logins.`);
