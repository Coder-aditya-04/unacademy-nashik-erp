// Read-only check of the Accounts "Full ledger" totals: works out "Fees in"
// (all years) and "Still to collect" the way the page does, for every
// centre and for each centre alone, and lists the role and centre of the
// Accounts / Manager logins (initials only), so a low total can be traced
// to the data the page was given. Writes nothing.
//   GOOGLE_APPLICATION_CREDENTIALS=key.json FIREBASE_PROJECT=<project> node scripts/ledger-check.mjs
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const projectId = process.env.FIREBASE_PROJECT || 'unacademy-nashik-erp';
initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId } : { credential: applicationDefault(), projectId });
const db = getFirestore();

const num = (v) => (typeof v === 'number' ? v : parseFloat(String(v || '').replace(/,/g, '')) || 0);
const lakh = (n) => (n / 1e5).toFixed(2) + ' L';
const IN = ['ACTIVE', 'COMPLETED', 'REFUNDED'];
const DUE = ['ACTIVE', 'TOKEN_PAID', 'COMPLETED'];

const adm = (await db.collection('admissions').get()).docs.map((d) => d.data());
const groups = new Map();
const add = (key, a) => {
  const g = groups.get(key) || { n: 0, feesIn: 0, due: 0, gross: 0, back: 0, oldHome: 0 };
  g.n++;
  const st = String(a.status || '').toUpperCase();
  const pays = a.payments || [];
  if (IN.includes(st)) {
    g.feesIn += pays.reduce((s, p) => s + num(p.amount), 0);
    g.gross += pays.filter((p) => num(p.amount) > 0).reduce((s, p) => s + num(p.amount), 0);
    g.back -= pays.filter((p) => num(p.amount) < 0).reduce((s, p) => s + num(p.amount), 0);
  }
  if (['ACTIVE', 'TOKEN_PAID', 'COMPLETED', 'PENDING_APPROVAL'].includes(st) && !(num(a.refundAmount) > 0))
    g.oldHome += pays.filter((p) => num(p.amount) > 0).reduce((s, p) => s + num(p.amount), 0);
  if (DUE.includes(st) && !(num(a.refundAmount) > 0)) g.due += Math.max(0, num(a.amount) - num(a.totalPaid));
  groups.set(key, g);
};
for (const a of adm) {
  add('ALL', a);
  add('centerId=' + JSON.stringify(a.centerId ?? null), a);
}
console.log('Full ledger as the page counts it (Fees in all years | Still to collect)');
[...groups].forEach(([k, g]) => console.log(`  ${k.padEnd(32)} ${String(g.n).padStart(4)} adm  ${lakh(g.feesIn).padStart(10)} | ${lakh(g.due).padStart(10)}`));
console.log('\nMoney in, exact rupees: received (verified) - paid back = net | old Home rule (live students, no minus)');
[...groups].forEach(([k, g]) => console.log(`  ${k.padEnd(32)} ${Math.round(g.gross)} - ${Math.round(g.back)} = ${Math.round(g.gross - g.back)} | ${Math.round(g.oldHome)}`));
const back = adm.filter((a) => (a.payments || []).some((p) => num(p.amount) < 0));
const refundField = adm.filter((a) => num(a.refundAmount) > 0);
console.log(`\nAdmissions with minus payments: ${back.length}; with refundAmount > 0: ${refundField.length}, sum refundAmount ${Math.round(refundField.reduce((s, a) => s + num(a.refundAmount), 0))}`);
console.log('Statuses of admissions with refundAmount > 0: ' + JSON.stringify(refundField.reduce((m, a) => ((m[a.status] = (m[a.status] || 0) + 1), m), {})));

const users = (await db.collection('users').get()).docs.map((d) => d.data());
console.log('\nAccounts / Manager / Director logins: initials, role, centreId, active');
users
  .filter((u) => ['ACCOUNTANT', 'ACCOUNTS', 'MANAGER', 'DIRECTOR'].includes(String(u.role || '').toUpperCase()))
  .forEach((u) => {
    const ini = String(u.name || u.displayName || '').split(/\s+/).filter(Boolean).map((w) => w[0].toUpperCase()).join('');
    console.log(`  ${ini.padEnd(5)} ${String(u.role).padEnd(12)} ${JSON.stringify(u.centerId ?? null).padEnd(18)} ${u.isActive === false ? 'inactive' : 'active'}`);
  });
