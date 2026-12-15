// Read-only: how many leads (Admissions) and telecalling leads each staff
// member holds, and whether that person still has a login in users.
// Used before removing a staff member, to see what needs moving first.
//   GOOGLE_APPLICATION_CREDENTIALS=key.json FIREBASE_PROJECT=<project> node scripts/lead-owners.mjs
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const projectId = process.env.FIREBASE_PROJECT || 'unacademy-nashik-erp';
initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId } : { credential: applicationDefault(), projectId });
const db = getFirestore();
const users = new Map((await db.collection('users').get()).docs.map(d => [d.id, d.data()]));
const tally = async (col, idKey, nameKey) => {
  const m = new Map();
  (await db.collection(col).get()).docs.forEach(d => {
    const x = d.data(); const id = x[idKey] || '(none)';
    const r = m.get(id) || { name: x[nameKey] || users.get(id)?.name || '', n: 0, open: 0 };
    r.n++; if (!['CONVERTED', 'LOST', 'NOT_INTERESTED', 'DROPPED'].includes(String(x.status || '').toUpperCase()) && !x.archived) r.open++;
    m.set(id, r);
  });
  console.log(`\n${col} by ${idKey}: total, still open, has login`);
  [...m].sort((a, b) => b[1].n - a[1].n).forEach(([id, r]) => console.log(`  ${(r.name || id).slice(0, 28).padEnd(28)} ${String(r.n).padStart(5)} ${String(r.open).padStart(5)}  ${id === '(none)' ? '-' : users.has(id) ? 'yes' : 'NO LOGIN'}`));
};
await tally('leads', 'counsellorId', 'counsellorName');
await tally('tele_leads', 'assignedTo', 'assignedToName');
