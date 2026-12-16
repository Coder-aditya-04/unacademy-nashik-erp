// Read-only: leads (Admissions) and telecalling leads by the academic
// session they were created in (Dec-Nov), and how many older open leads
// are still being worked this session. Counts only, no names.
//   GOOGLE_APPLICATION_CREDENTIALS=key.json FIREBASE_PROJECT=<project> node scripts/lead-sessions.mjs
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const projectId = process.env.FIREBASE_PROJECT || 'unacademy-nashik-erp';
initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId } : { credential: applicationDefault(), projectId });
const db = getFirestore();

const ms = (v) => {
  if (!v) return null;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v.seconds === 'number') return v.seconds * 1000;
  const d = new Date(typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00+05:30` : v);
  return isNaN(d) ? null : d.getTime();
};
const IST = 5.5 * 3600e3;
const sessionOf = (t) => { const d = new Date(t + IST); const y = d.getUTCFullYear(); const s = d.getUTCMonth() === 11 ? y : y - 1; return `${s}-${String(s + 1).slice(-2)}`; };
const now = Date.now();
const cur = sessionOf(now);
const curStart = Date.UTC(Number(cur.slice(0, 4)), 11, 1) - IST;
const startDay = new Date(curStart + IST).toISOString().slice(0, 10);
const today = new Date(now + IST).toISOString().slice(0, 10);
const CLOSED = ['CONVERTED', 'LOST', 'NOT_INTERESTED', 'DROPPED', 'REJECTED', 'JUNK', 'WRONG_NUMBER', 'ADMISSION_TAKEN', 'TOKEN_PAID', 'NOT_ELIGIBLE', 'CLOSED'];

const report = async (col) => {
  const docs = (await db.collection(col).get()).docs.map(d => d.data());
  const by = {};
  const old = { open: 0, fuThis: 0, fuDue: 0, fuDueThis: 0, upd: 0, evt: 0, quoted: 0 };
  docs.forEach(x => {
    const c = ms(x.createdAt) ?? ms(x.enrollmentDate);
    const key = c == null ? '(no date)' : sessionOf(c);
    const r = by[key] = by[key] || { n: 0, open: 0 };
    r.n++;
    const st = String(x.status || x.stage || '').toUpperCase();
    const open = !CLOSED.includes(st) && !x.admissionId && !x.archived;
    if (open) r.open++;
    if (open && c != null && c < curStart) {
      old.open++;
      const fu = x.nextFollowUp ? String(x.nextFollowUp).slice(0, 10) : '';
      if (fu && fu >= startDay) old.fuThis++;
      if (fu && fu <= today) old.fuDue++;
      if (fu && fu <= today && fu >= startDay) old.fuDueThis++;
      if ((ms(x.lastUpdated) || 0) >= curStart) old.upd++;
      if ((x.timeline || []).some(e => e && e.type !== 'CHANGE' && (ms(e.date) || 0) >= curStart)) old.evt++;
      if (Number(x.budgetQuoted) > 0) old.quoted++;
    }
  });
  console.log(`\n${col}: ${docs.length} total. By created session (total / open):`);
  Object.keys(by).sort().forEach(k => console.log(`  ${k.padEnd(10)} ${String(by[k].n).padStart(6)} ${String(by[k].open).padStart(6)}`));
  console.log(`  Created before ${cur} and still open: ${old.open}`);
  console.log(`    call-back dated in ${cur}: ${old.fuThis}; call-back due by today: ${old.fuDue} (dated in ${cur}: ${old.fuDueThis})`);
  console.log(`    lastUpdated in ${cur}: ${old.upd}; timeline event in ${cur}: ${old.evt}; with a quote: ${old.quoted}`);
};
await report('leads');
await report('tele_leads');
