// Read-only: counts the documents in each top-level collection, so the live
// data can be compared before and after the go-live. Writes nothing.
//   GOOGLE_APPLICATION_CREDENTIALS=key.json FIREBASE_PROJECT=<project> node scripts/live-counts.mjs
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const projectId = process.env.FIREBASE_PROJECT || 'unacademy-nashik-erp';
initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId } : { credential: applicationDefault(), projectId });
const db = getFirestore();
const cols = await db.listCollections();
console.log(`Project ${projectId}`);
for (const c of cols.sort((a, b) => a.id.localeCompare(b.id))) {
  const n = (await c.count().get()).data().count;
  console.log(`${c.id.padEnd(28)} ${n}`);
}
