// Extra people for the full-team role-play test (local emulator only):
// a Nashik Road Manager + telecaller, so centre scope can be tried.
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error('Emulator only.'); process.exit(1); }
initializeApp({ projectId: 'unacademy-nashik-erp' });
const auth = getAuth(); const db = getFirestore();
const X = [
  { uid: 'mgr2', email: 'manager2@test.local', name: 'Nashik Rd Manager', role: 'MANAGER', centerId: 'UN_NASHIK_RD' },
  { uid: 'tc3', email: 'telecaller3@test.local', name: 'Komal Telecaller', role: 'TELECALLER', centerId: 'UN_NASHIK_RD' },
];
for (const s of X) {
  try { await auth.createUser({ uid: s.uid, email: s.email, password: 'Test@1234', displayName: s.name }); } catch {}
  await db.doc(`users/${s.uid}`).set({ ...s, id: s.uid, verified: true, isActive: true, createdAt: Timestamp.now() });
}
console.log('added', X.map((s) => s.email).join(', '));
