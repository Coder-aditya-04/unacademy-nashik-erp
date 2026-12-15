// Read-only report on roll numbers in the live `admissions` collection.
// It changes nothing. It lists:
//   - roll numbers held by more than one admission (must be fixed by hand,
//     because the roll is also the KAP Connect enrollment number)
//   - roll numbers not in the 9-digit 110/111/112 format
//   - ACTIVE admissions with no roll number
//   - rolls with no roll_numbers reservation (older rolls; harmless, the
//     app also checks admissions before handing a roll out)
//
// Run with a service account that can read Firestore:
//   npm i --no-save firebase-admin
//   GOOGLE_APPLICATION_CREDENTIALS=/path/to/key.json node scripts/roll-number-scan.mjs
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

initializeApp({ credential: applicationDefault(), projectId: process.env.FIREBASE_PROJECT || 'unacademy-nashik-erp' });
const db = getFirestore();

const ROLL = /^(110|111|112)\d{6}$/;
const [admissions, reservations] = await Promise.all([
  db.collection('admissions').get(),
  db.collection('roll_numbers').get(),
]);
const reserved = new Map(reservations.docs.map((d) => [d.id, d.data().admissionId]));

const byRoll = new Map();
const badFormat = [];
const activeNoRoll = [];
let unreserved = 0;

for (const d of admissions.docs) {
  const a = d.data();
  const roll = String(a.rollNumber ?? '').trim();
  if (!roll) {
    if (a.status === 'ACTIVE') activeNoRoll.push(`${d.id}  ${a.studentName ?? ''}`);
    continue;
  }
  if (!ROLL.test(roll)) badFormat.push(`${roll}  ${d.id}  ${a.studentName ?? ''}`);
  if (!byRoll.has(roll)) byRoll.set(roll, []);
  byRoll.get(roll).push(`${d.id} (${a.studentName ?? '?'}, ${a.centerId ?? '?'}, ${a.status ?? '?'})`);
  if (reserved.get(roll) !== d.id) unreserved++;
}

const dups = [...byRoll].filter(([, list]) => list.length > 1);
const section = (title, rows) => {
  console.log(`\n${title}: ${rows.length}`);
  rows.slice(0, 200).forEach((r) => console.log('  ' + r));
  if (rows.length > 200) console.log(`  ... and ${rows.length - 200} more`);
};

console.log(`Admissions scanned: ${admissions.size}`);
section('Duplicate roll numbers', dups.map(([roll, list]) => `${roll}: ${list.join(' | ')}`));
section('Badly formatted roll numbers', badFormat);
section('ACTIVE admissions without a roll number', activeNoRoll);
console.log(`\nRolls without a reservation doc (older rolls): ${unreserved}`);

// Per series (centre + year): how many rolls, the highest number, and where
// the counter stands. The app skips used numbers one by one (at most 50 in a
// row), so the counter must not sit far below the highest roll.
const series = new Map();
for (const roll of byRoll.keys()) {
  if (!/^\d{9}$/.test(roll)) continue;
  const k = roll.slice(0, 5), n = Number(roll.slice(5));
  const r = series.get(k) || { count: 0, max: 0 };
  r.count++; r.max = Math.max(r.max, n); series.set(k, r);
}
console.log('\nRoll series: count, highest, counter next');
for (const [k, r] of [...series].sort()) {
  const c = await db.collection('counters').doc(`roll_${k}`).get();
  console.log(`  ${k}  ${String(r.count).padStart(4)}  ${String(r.max).padStart(4, '0')}  ${c.exists ? c.data().next : '(no counter)'}`);
}
process.exitCode = dups.length ? 1 : 0;
