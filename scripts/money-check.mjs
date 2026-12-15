// Read-only money report on admissions: how payments are stored, which
// date and mode formats appear, and month-by-month totals, so the Accounts
// page can be checked against the data. Writes nothing and prints no names.
//   GOOGLE_APPLICATION_CREDENTIALS=key.json FIREBASE_PROJECT=<project> node scripts/money-check.mjs
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const projectId = process.env.FIREBASE_PROJECT || 'unacademy-nashik-erp';
initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId } : { credential: applicationDefault(), projectId });
const db = getFirestore();
const snap = await db.collection('admissions').get();

const inc = (m, k, n = 1) => m.set(k, (m.get(k) || 0) + n);
const shape = (v) => {
  if (v == null || v === '') return 'empty';
  if (typeof v === 'number') return 'number';
  if (typeof v === 'object') return v.toMillis ? 'Timestamp' : v.seconds != null ? '{seconds}' : 'object';
  return 'str:' + String(v).replace(/[0-9]/g, '9').replace(/[A-Za-z]+/g, 'a').slice(0, 30);
};
const ms = (v) => {
  if (!v) return null;
  if (typeof v === 'number') return v;
  if (v.toMillis) return v.toMillis();
  if (v.seconds != null) return v.seconds * 1000;
  const t = new Date(v).getTime();
  return Number.isNaN(t) ? null : t;
};
const ym = (t) => { const d = new Date(t + 5.5 * 3600e3); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
const num = (v) => Number(v) || 0;
const lakh = (n) => (n / 1e5).toFixed(2) + ' L';

const status = new Map(), statusMoney = new Map(), dateShapes = new Map(), modes = new Map(), keys = new Map();
const byMonth = new Map(), byMonthLive = new Map(), byMonthApp = new Map();
let noPays = 0, noPaysButPaid = 0, noPaysPaidSum = 0, sumTotalPaid = 0, sumPays = 0, badDate = 0, badDateSum = 0, zeroAmt = 0;
let inflated = 0, inflatedBy = 0, shortBy = 0, shortN = 0, sumFee = 0, sumBal = 0, sumBalLive = 0;
const LIVE = ['ACTIVE', 'TOKEN_PAID', 'COMPLETED', 'PENDING_APPROVAL'];
const APP = ['ACTIVE', 'COMPLETED', 'REFUNDED'];

for (const d of snap.docs) {
  const a = d.data();
  const st = a.status || 'NONE';
  inc(status, st); inc(statusMoney, st, num(a.totalPaid));
  Object.keys(a).forEach((k) => inc(keys, k));
  sumTotalPaid += num(a.totalPaid); sumFee += num(a.amount);
  const bal = Math.max(0, num(a.amount) - num(a.totalPaid));
  sumBal += bal;
  const live = LIVE.includes(st) && !(num(a.refundAmount) > 0);
  if (live) sumBalLive += bal;
  const pays = Array.isArray(a.payments) ? a.payments : [];
  if (!pays.length) { noPays++; if (num(a.totalPaid) > 0) { noPaysButPaid++; noPaysPaidSum += num(a.totalPaid); } }
  let s = 0;
  for (const p of pays) {
    const amt = num(p.amount); s += amt;
    if (!amt) zeroAmt++;
    inc(dateShapes, shape(p.date));
    inc(modes, String(p.mode || '(none)'), amt);
    const t = ms(p.date);
    if (t == null) { badDate++; badDateSum += amt; continue; }
    inc(byMonth, ym(t), amt);
    if (live) inc(byMonthLive, ym(t), amt);
    if (APP.includes(st)) inc(byMonthApp, ym(t), amt);
  }
  sumPays += s;
  if (s > num(a.totalPaid) + 1) { inflated++; inflatedBy += s - num(a.totalPaid); }
  if (pays.length && s + 1 < num(a.totalPaid)) { shortN++; shortBy += num(a.totalPaid) - s; }
}

console.log(`${snap.size} admissions`);
console.log('\nStatus: count, sum of totalPaid');
[...status].sort((x, y) => y[1] - x[1]).forEach(([k, n]) => console.log(`  ${k.padEnd(20)} ${String(n).padStart(5)}  ${lakh(statusMoney.get(k))}`));
console.log(`\nSum of fees (amount) ${lakh(sumFee)}; sum of totalPaid ${lakh(sumTotalPaid)}; sum of payments[] ${lakh(sumPays)}`);
console.log(`Balance all ${lakh(sumBal)}; balance of live-status ones ${lakh(sumBalLive)}`);
console.log(`No payments[]: ${noPays}; of them totalPaid>0: ${noPaysButPaid} (${lakh(noPaysPaidSum)})`);
console.log(`payments[] more than totalPaid: ${inflated} (+${lakh(inflatedBy)}); less than totalPaid: ${shortN} (-${lakh(shortBy)})`);
console.log(`Payments with unreadable date: ${badDate} (${lakh(badDateSum)}); zero amount: ${zeroAmt}`);
console.log('\nPayment date formats');
[...dateShapes].sort((x, y) => y[1] - x[1]).forEach(([k, n]) => console.log(`  ${k.padEnd(34)} ${n}`));
console.log('\nPayment modes: amount');
[...modes].sort((x, y) => y[1] - x[1]).forEach(([k, n]) => console.log(`  ${k.slice(0, 40).padEnd(40)} ${lakh(n)}`));
console.log('\nBy month (IST): all statuses | live statuses (new home page) | ACTIVE/COMPLETED/REFUNDED (ledger)');
[...byMonth.keys()].sort().slice(-16).forEach((k) => console.log(`  ${k}  ${lakh(byMonth.get(k) || 0).padStart(10)} | ${lakh(byMonthLive.get(k) || 0).padStart(10)} | ${lakh(byMonthApp.get(k) || 0).padStart(10)}`));
console.log('\nFields on admissions (count of docs)');
[...keys].sort().forEach(([k, n]) => console.log(`  ${k} ${n}`));
