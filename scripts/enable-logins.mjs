// Switched-on staff whose sign-in is still blocked.
// The Director's "Switch on" in Team & logins only flips users/{uid}.isActive
// while the staffLogin server function is not deployed on live. A login that
// was switched off on the server side (Firebase Auth "disabled", e.g. by the
// 16 Dec staff clean-up) then stays blocked: the person sees
// "Invalid credentials" with the right password.
//
// Report only, unless CONFIRM=ENABLE LOGINS: then every profile that is
// switched ON (isActive not false) but whose login is disabled gets its
// login enabled again. Profiles that are switched OFF are never touched.
// Each change is written to staff_login_audit.
//   GOOGLE_APPLICATION_CREDENTIALS=key.json FIREBASE_PROJECT=<project> [CONFIRM="ENABLE LOGINS"] node scripts/enable-logins.mjs
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

const projectId = process.env.FIREBASE_PROJECT || 'unacademy-nashik-erp';
initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId } : { credential: applicationDefault(), projectId });
const db = getFirestore();
const auth = getAuth();
const apply = process.env.CONFIRM === 'ENABLE LOGINS';
const only = String(process.env.ONLY_UID || '').trim(); // optional: limit to one uid

const mask = (e) => {
  if (!e) return '-';
  const [u, d] = String(e).split('@');
  return `${u.slice(0, 5)}…@${d || ''}`;
};

const users = (await db.collection('users').get()).docs
  .filter(d => d.id !== 'metadata_bde_list')
  .map(d => ({ id: d.id, ...d.data() }));

const blocked = [];
for (const u of users) {
  if (u.isActive === false) continue;
  if (only && u.id !== only) continue;
  const login = await auth.getUser(u.id).catch(() => null);
  if (login?.disabled) blocked.push({ u, login });
}

console.log(`${apply ? 'APPLY' : 'REPORT ONLY'}: switched-on profiles whose login is disabled: ${blocked.length}`);
for (const { u, login } of blocked) {
  console.log(`  ${String(u.name || '?').padEnd(24)} ${String(u.role || '-').padEnd(11)} ${String(u.centerId || '-').padEnd(13)} ${mask(login.email)}  ${u.id.slice(0, 6)}`);
  if (!apply) continue;
  await auth.updateUser(u.id, { disabled: false });
  await db.collection('staff_login_audit').add({
    action: 'on', uid: u.id, targetName: u.name || '', note: 'Login enabled again (profile was switched on, sign-in was still blocked)',
    by: 'go-live:enable-logins', byName: 'Developer (with Aditya\'s OK)', byRole: 'SCRIPT', at: FieldValue.serverTimestamp(),
  });
  const check = await auth.getUser(u.id);
  console.log(`    -> login now ${check.disabled ? 'STILL DISABLED' : 'enabled'}`);
}
if (!apply && blocked.length) console.log('\nNothing changed. Run again with confirm ENABLE LOGINS to let them sign in.');
