// Moves payment-proof photos out of the admission records into Cloud Storage
// (Firebase bill, 17 Dec 2026). Photos saved inside a record are sent again
// every time any admissions list loads: 794 records came to about 190 MB.
//
// For every admission:
//   proofImage (token proof, a data: URL)      -> proofPath, file proofs/{id}/token
//   payments[i].proofImage (a data: URL)       -> payments[i].proofPath, file proofs/{id}/{payment id or p<i>}
// The same photo in both places becomes one file. Each file is uploaded and
// checked (size read back) BEFORE the record changes, and the record changes
// in a transaction only if nobody edited it meanwhile. Amounts, dates and
// everything else stay exactly as they are.
//
// Dry run (default): writes nothing, prints what would move.
//   CONFIRM="MOVE PROOFS" to do it.
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { createHash } from 'node:crypto';

const projectId = process.env.FIREBASE_PROJECT || 'unacademy-nashik-erp';
const bucketName = process.env.PROOF_BUCKET || `${projectId}.firebasestorage.app`;
const emu = !!process.env.FIRESTORE_EMULATOR_HOST;
initializeApp(emu ? { projectId, storageBucket: bucketName } : { credential: applicationDefault(), projectId, storageBucket: bucketName });
const db = getFirestore();
const bucket = getStorage().bucket(bucketName);
const DO = process.env.CONFIRM === 'MOVE PROOFS';
const ONLY = process.env.ONLY_ID || '';

const isData = (v) => typeof v === 'string' && v.startsWith('data:');
const parse = (url) => {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(url);
  if (!m) return null;
  const type = m[1] || 'image/jpeg';
  const buf = m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]));
  return { type: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(type) ? type : 'image/jpeg', buf };
};
const bytes = (v) => Buffer.byteLength(JSON.stringify(v ?? null));
const safe = (s) => String(s).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80);

let scanned = 0, withInline = 0, files = 0, moved = 0, skipped = 0, failed = 0, before = 0, after = 0;
const snap = ONLY ? { docs: [await db.collection('admissions').doc(ONLY).get()] } : await db.collection('admissions').get();
for (const d of snap.docs) {
  if (!d.exists) continue;
  scanned++;
  const a = d.data();
  const pays = Array.isArray(a.payments) ? a.payments : [];
  const jobs = new Map(); // hash -> { path, parsed }
  const plan = (url, name) => {
    const h = createHash('sha256').update(url).digest('hex');
    if (!jobs.has(h)) jobs.set(h, { path: `proofs/${d.id}/${name}`, parsed: parse(url) });
    return jobs.get(h);
  };
  const top = isData(a.proofImage) ? plan(a.proofImage, 'token') : null;
  const payJobs = pays.map((p, i) => (isData(p?.proofImage) ? plan(p.proofImage, safe(p.id || `p${i}`)) : null));
  if (!top && !payJobs.some(Boolean)) continue;
  withInline++;
  if ([...jobs.values()].some(j => !j.parsed)) { console.log(`SKIP ${d.id}: a photo could not be read`); skipped++; continue; }
  const newPays = pays.map((p, i) => {
    if (!payJobs[i]) return p;
    const { proofImage, ...rest } = p; void proofImage;
    return { ...rest, proofPath: payJobs[i].path, proofType: payJobs[i].parsed.type };
  });
  const sizeBefore = bytes(a);
  const sizeAfter = bytes({ ...a, payments: newPays, proofImage: undefined, ...(top ? { proofPath: top.path } : {}) });
  before += sizeBefore; after += sizeAfter; files += jobs.size;
  console.log(`${DO ? 'MOVE' : 'WOULD MOVE'} ${d.id} ${a.rollNumber || ''} ${a.studentName || ''}: ${jobs.size} photo(s), ${(sizeBefore / 1024).toFixed(0)} KB -> ${(sizeAfter / 1024).toFixed(1)} KB`);
  if (!DO) continue;
  try {
    for (const j of jobs.values()) {
      const f = bucket.file(j.path);
      const [exists] = await f.exists();
      if (!exists) await f.save(j.parsed.buf, { contentType: j.parsed.type, resumable: false, metadata: { metadata: { movedFrom: 'admission record', admissionId: d.id } } });
      const [meta] = await f.getMetadata();
      if (Number(meta.size) !== j.parsed.buf.length) throw new Error(`size check failed for ${j.path}`);
    }
    await db.runTransaction(async (tx) => {
      const fresh = await tx.get(d.ref);
      const f = fresh.data();
      if (JSON.stringify(f.payments ?? null) !== JSON.stringify(a.payments ?? null) || (f.proofImage ?? null) !== (a.proofImage ?? null)) throw new Error('record changed meanwhile, run again');
      tx.update(d.ref, {
        payments: newPays,
        ...(top ? { proofPath: top.path, proofImage: FieldValue.delete() } : {}),
        proofsMovedAt: FieldValue.serverTimestamp(),
      });
    });
    moved++;
  } catch (e) { failed++; console.log(`FAILED ${d.id}: ${e.message}`); }
}
console.log(`\nScanned ${scanned} admissions; ${withInline} have photos inside the record (${files} photo files).`);
console.log(`Those records: ${(before / 1048576).toFixed(1)} MB now -> ${(after / 1048576).toFixed(2)} MB after.`);
console.log(DO ? `Moved ${moved}, skipped ${skipped}, failed ${failed}.` : `Dry run: nothing written. Skipped ${skipped}.`);
if (failed) process.exit(1);
