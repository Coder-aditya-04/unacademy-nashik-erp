// Read-only: how big the records are (Firestore bills network download by
// size, so big records make every list read cost more). Writes nothing.
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
const projectId = process.env.FIREBASE_PROJECT || 'unacademy-nashik-erp';
initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId } : { credential: applicationDefault(), projectId });
const db = getFirestore();
const size = (v) => Buffer.byteLength(JSON.stringify(v ?? null));
for (const c of (await db.listCollections()).map(x => x.id).sort()) {
  const snap = await db.collection(c).get();
  if (!snap.size) continue;
  const sizes = snap.docs.map(d => size(d.data())).sort((a, b) => a - b);
  const total = sizes.reduce((a, b) => a + b, 0);
  const fields = {};
  snap.docs.forEach(d => Object.entries(d.data()).forEach(([k, v]) => { fields[k] = (fields[k] || 0) + size(v); }));
  const top = Object.entries(fields).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k} ${Math.round(v / snap.size / 1024 * 10) / 10}KB`).join(', ');
  console.log(`${c.padEnd(22)} ${String(snap.size).padStart(6)} docs  total ${(total / 1048576).toFixed(1)} MB  avg ${(total / snap.size / 1024).toFixed(1)} KB  max ${(sizes.at(-1) / 1024).toFixed(0)} KB  biggest fields: ${top}`);
}
