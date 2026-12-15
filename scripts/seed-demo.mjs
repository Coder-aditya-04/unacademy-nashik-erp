// Demo data for showing the ERP (Aditya, 2 Dec 2026), kept apart from real
// records. It ONLY ADDS documents; it never reads, changes or deletes
// anything that is not its own. Everything it writes:
//   - has an id starting with "demo_"
//   - carries demo: true
//   - has a student name ending in "(Demo)"
//   - uses roll numbers starting with "DEMO", so no real roll number is taken
// Demo staff log in as demo.<role>@kap.test with the password below.
//
//   node scripts/seed-demo.mjs --project=<staging id>            add demo data
//   node scripts/seed-demo.mjs --project=<staging id> --remove   remove it again
// On the emulators: FIRESTORE_EMULATOR_HOST=... FIREBASE_AUTH_EMULATOR_HOST=... node scripts/seed-demo.mjs
//
// It refuses to run against the live project.
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { sessionFor } from '../src/utils/academicYear.js';

const LIVE_PROJECT = 'unacademy-nashik-erp';
const argProject = process.argv.find((a) => a.startsWith('--project='))?.split('=')[1];
const onEmulator = !!process.env.FIRESTORE_EMULATOR_HOST;
const remove = process.argv.includes('--remove');
const directorOnly = process.argv.includes('--director-only'); // one test Director login, no demo data
const loginOnly = process.argv.find((a) => a.startsWith('--login='))?.split('=')[1]; // one test login by role key, no demo data
if (argProject === LIVE_PROJECT || (!onEmulator && !argProject)) {
  console.error('Refusing: demo data goes to staging or the emulators only, never live.');
  process.exit(1);
}
initializeApp({ projectId: argProject || 'unacademy-nashik-erp' });
const auth = getAuth();
const db = getFirestore();

export const PASSWORD = 'Demo@1234';
const STAFF = [
  ['demo_dir', 'director', 'Demo Director', 'DIRECTOR'],
  ['demo_mgr', 'manager', 'Demo Manager', 'MANAGER'],
  ['demo_acc', 'accounts', 'Demo Accounts', 'ACCOUNTANT'],
  ['demo_c1', 'counsellor1', 'Priya Kulkarni (Demo)', 'COUNSELLOR'],
  ['demo_c2', 'counsellor2', 'Rohan Shinde (Demo)', 'COUNSELLOR'],
  ['demo_fd', 'frontdesk', 'Demo Front Desk', 'FRONT_DESK'],
  ['demo_tc1', 'telecaller1', 'Sneha Jadhav (Demo)', 'TELECALLER'],
  ['demo_tc2', 'telecaller2', 'Komal More (Demo)', 'TELECALLER'],
].map(([uid, mail, name, role]) => ({ uid, email: `demo.${mail}@kap.test`, name, role, centerId: 'UN_COLLEGE' }));
const COLLECTIONS = ['leads', 'admissions', 'tele_leads', 'calls', 'roll_numbers', 'users'];

let s = 7;
const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const FIRST = ['Aarav', 'Vihaan', 'Ishita', 'Ananya', 'Kabir', 'Sara', 'Arjun', 'Diya', 'Reyansh', 'Myra', 'Aditi', 'Om', 'Tanvi', 'Yash', 'Riya', 'Pranav', 'Sanika', 'Atharva'];
const LAST = ['Patil', 'Deshmukh', 'Kulkarni', 'Joshi', 'Shinde', 'Pawar', 'Jadhav', 'More', 'Gaikwad', 'Bhosale', 'Wagh', 'Sonawane'];
const PROGRAMS = [['NEET_JEE_1Y', 120000], ['NEET_JEE_2Y', 210000], ['MHT_CET_12', 60000], ['CLASS_10', 85000]];
const MODES = ['Cash', 'KAP QR (AXIS)', 'KAP Online (RTGS/NEFT)', 'Cheque'];
const DAY = 864e5;
const now = Date.now();
const ts = (ago) => Timestamp.fromMillis(now - ago);
const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);
const phone = (i) => `90000${String(10000 + i).slice(-5)}`; // 9000010000.. never a real family
const name = () => `${pick(FIRST)} ${pick(LAST)} (Demo)`;

async function removeAll() {
  let n = 0;
  for (const c of COLLECTIONS) {
    const snap = await db.collection(c).where('demo', '==', true).get();
    for (const d of snap.docs) {
      if (!d.id.startsWith('demo_') && !d.id.startsWith('DEMO')) continue; // belt and braces
      await d.ref.delete(); n++;
    }
  }
  for (const st of STAFF) await auth.deleteUser(st.uid).catch(() => {});
  console.log(`Removed ${n} demo documents and the demo logins. Real records were not touched.`);
}

async function add() {
  for (const st of STAFF) {
    await auth.getUser(st.uid).then(() => auth.updateUser(st.uid, { password: PASSWORD }))
      .catch(() => auth.createUser({ uid: st.uid, email: st.email, password: PASSWORD, displayName: st.name }));
    await db.doc(`users/${st.uid}`).set({ ...st, id: st.uid, verified: true, isActive: true, demo: true, createdAt: Timestamp.now() });
  }
  const coun = STAFF.filter((x) => x.role === 'COUNSELLOR');
  const tcs = STAFF.filter((x) => x.role === 'TELECALLER');
  const w = db.bulkWriter();
  let roll = 0, leads = 0, adm = 0, tele = 0, calls = 0;

  // Admissions board: enquiries at every stage, 14 of them admitted.
  for (let i = 0; i < 36; i++) {
    const c = pick(coun), nm = name(), ph = phone(i);
    const created = Math.floor(rnd() * 60) * DAY + 3600e3;
    const admitted = i < 14;
    const temp = pick(['HOT', 'WARM', 'COLD']);
    const leadId = `demo_lead_${i}`;
    const walkIn = i >= 30 && i < 33;
    const lead = {
      demo: true, studentName: nm, phone: ph, parentPhone: ph, parentName: `${pick(['Sunil', 'Mahesh', 'Vaishali', 'Sunita'])} ${nm.split(' ')[1]}`,
      centerId: 'UN_COLLEGE', courseInterest: pick(PROGRAMS)[0], currentClass: pick(['10', '11', '12']),
      status: admitted ? 'CONVERTED' : pick(['NEW', 'ASSIGNED', 'FOLLOW_UP', 'INTERESTED', 'VISITED', 'NOT_INTERESTED']),
      source: pick(['Website', 'Walk-in', 'Telecalling', 'BDE', 'Referral']), assignedTo: c.uid, assignedByName: c.name,
      temperature: temp, stars: 1 + Math.floor(rnd() * 5),
      nextFollowUp: admitted ? null : ymd(now + (Math.floor(rnd() * 6) - 2) * DAY), nextFollowUpTime: admitted ? null : pick(['10:30', '12:00', '16:00', '18:30']),
      ...(walkIn ? { walkInDay: ymd(now), walkIn: { status: pick(['WAITING', 'WITH']), at: now - (10 + i) * 60000, counsellorUid: c.uid, counsellorName: c.name, by: 'Demo Front Desk' } } : {}),
      createdAt: ts(created), lastUpdated: ts(created / 3),
      timeline: [
        { type: 'NOTE', result: 'Enquiry created', note: 'Demo data', date: ts(created), by: 'Demo Front Desk', role: 'FRONT_DESK' },
        { type: 'CALL', result: 'Connected', note: pick(['Wants NEET 2 year, will visit Sunday', 'Asked about hostel fees', 'Comparing with another institute', 'Father will decide by Friday']), date: ts(created * 0.7), by: c.name, role: 'COUNSELLOR' },
        { type: 'RATING', to: { temperature: temp, stars: 3 }, from: { temperature: null, stars: 0 }, date: ts(created * 0.6), at: ts(created * 0.6), by: c.name, role: 'COUNSELLOR' },
      ],
    };
    leads++;
    if (!admitted) { w.set(db.doc(`leads/${leadId}`), lead); continue; }

    const [prog, fee] = pick(PROGRAMS);
    const token = pick([10000, 25000, 50000]);
    const payments = [{ id: `demo_p_${i}_0`, amount: token, date: ts(created), mode: pick(MODES), type: 'Token / Booking' }];
    const parts = Math.floor(rnd() * 3);
    for (let k = 1; k <= parts; k++) payments.push({ id: `demo_p_${i}_${k}`, amount: Math.round(fee * 0.3), date: ts(Math.max(0, created - k * 20 * DAY)), mode: pick(MODES), type: 'Installment/Balance' });
    const paid = Math.min(fee, payments.reduce((a, p) => a + p.amount, 0));
    const pending = i < 3; // waiting for Accounts to verify
    const late = !pending && paid < fee && rnd() < 0.5;
    const status = pending ? 'TOKEN_PAID' : paid >= fee ? 'COMPLETED' : 'ACTIVE';
    const r = pending ? null : `DEMO${String(++roll).padStart(4, '0')}`;
    const admId = `demo_adm_${i}`;
    w.set(db.doc(`admissions/${admId}`), {
      demo: true, id: admId, leadId, studentName: nm, phone: ph, parentPhone: ph, program: prog, standard: prog, centerId: 'UN_COLLEGE',
      amount: fee, totalPaid: paid, payments, paymentPlan: 'INSTALLMENT', status,
      counsellorId: c.uid, counsellorName: c.name, bookedById: c.uid, bookedBy: c.name,
      enrollmentDate: ymd(now - created), createdAt: ts(created), updatedAt: ts(created / 2), academicYear: sessionFor(new Date(now - created)).key,
      nextPaymentDate: paid >= fee ? null : ymd(now + (late ? -(3 + Math.floor(rnd() * 30)) : 2 + Math.floor(rnd() * 20)) * DAY),
      ...(r ? { rollNumber: r, batchAssigned: 'NEET Growth 2026' } : {}),
    });
    if (r) w.set(db.doc(`roll_numbers/${r}`), { demo: true, admissionId: admId, centerId: 'UN_COLLEGE', by: 'demo', reservedAt: Timestamp.now() });
    w.set(db.doc(`leads/${leadId}`), { ...lead, admissionId: admId });
    adm++;
  }

  // Telecalling: a pool shared between the two demo telecallers, with calls today.
  const STAGES = ['NEW', 'NEW', 'NATC', 'DNP', 'COLD', 'WARM', 'INTERESTED', 'VISIT_SCHEDULED'];
  const RESULTS = ['CONNECTED', 'CONNECTED', 'NO_ANSWER', 'NUMBER_BUSY', 'SWITCHED_OFF', 'CALL_LATER'];
  for (let i = 0; i < 40; i++) {
    const t = tcs[i % 2], nm = name(), ph = phone(100 + i), stage = pick(STAGES);
    const called = stage !== 'NEW';
    const id = `demo_tl_${i}`;
    w.set(db.doc(`tele_leads/${id}`), {
      demo: true, studentName: nm, phone: ph, centerId: 'UN_COLLEGE', assignedTo: t.uid, assignedToName: t.name,
      stage, callCount: called ? 1 + Math.floor(rnd() * 3) : 0, uploadName: 'Demo leads.xlsx', currentClass: pick(['10', '11', '12']),
      courseInterest: pick(PROGRAMS)[0], school: pick(['Ryan International', 'Fravashi Academy', 'Ashoka Universal', 'KTHM College']),
      ...(called ? { lastCallAt: ts(Math.floor(rnd() * 6) * 3600e3), lastResult: pick(RESULTS), lastNote: 'Demo call note' } : {}),
      nextFollowUp: called && rnd() < 0.5 ? `${ymd(now + (Math.floor(rnd() * 4) - 1) * DAY)} ${pick(['11:00', '15:30', '18:00'])}` : null,
      createdAt: ts(3 * DAY),
    });
    tele++;
  }
  for (let i = 0; i < 26; i++) {
    const t = tcs[i % 2], result = pick(RESULTS);
    const at = new Date(); at.setHours(10, 0, 0, 0);
    const startedMs = Math.min(now - 60000, at.getTime() + i * 14 * 60000);
    w.set(db.doc(`calls/demo_call_${i}`), {
      demo: true, teleLeadId: `demo_tl_${i}`, phone: phone(100 + i), studentName: `${pick(FIRST)} ${pick(LAST)} (Demo)`, centerId: 'UN_COLLEGE',
      by: t.name, byUid: t.uid, startedAt: Timestamp.fromMillis(startedMs), talkSeconds: result === 'CONNECTED' ? 40 + Math.floor(rnd() * 300) : 0,
      talkSource: 'calllog', result, stage: pick(STAGES), note: result === 'CONNECTED' ? 'Demo: interested in NEET, call back after exams' : '', recordingPath: null,
      createdAt: Timestamp.fromMillis(startedMs),
    });
    calls++;
  }
  await w.close();
  console.log(`Added demo data: ${STAFF.length} logins, ${leads} enquiries, ${adm} admissions, ${tele} telecalling leads, ${calls} calls today.`);
  console.log(`Password for every demo login: ${PASSWORD}`);
  STAFF.forEach((x) => console.log(`  ${x.role.padEnd(11)} ${x.email}`));
}

async function directorLogin(key = 'director') {
  const st = STAFF.find((x) => x.email === `demo.${key}@kap.test`);
  if (!st) { console.error(`No demo login called ${key}`); process.exit(1); }
  await auth.getUser(st.uid).then(() => auth.updateUser(st.uid, { password: PASSWORD }))
    .catch(() => auth.createUser({ uid: st.uid, email: st.email, password: PASSWORD, displayName: st.name }));
  await db.doc(`users/${st.uid}`).set({ ...st, id: st.uid, verified: true, isActive: true, demo: true, createdAt: Timestamp.now() });
  console.log(`Test login ready: ${st.email} (${st.role}). No demo records added.`);
}

await (remove ? removeAll() : directorOnly ? directorLogin() : loginOnly ? directorLogin(loginOnly) : add());
