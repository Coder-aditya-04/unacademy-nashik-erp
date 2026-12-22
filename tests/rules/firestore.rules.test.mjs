// Run: npm run test:rules
// Needs Java (firebase-tools and @firebase/rules-unit-testing are devDependencies).
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, getDoc, setDoc, updateDoc, writeBatch, collection, query, where, getDocs, addDoc, deleteDoc, increment, serverTimestamp, limit } from 'firebase/firestore';
const env = await initializeTestEnvironment({ projectId: 'demo-erp', firestore: { rules: readFileSync(process.argv[2], 'utf8'), host: '127.0.0.1', port: 8080 } });
await env.withSecurityRulesDisabled(async (c) => {
  const db = c.firestore();
  await setDoc(doc(db, 'users', 'staff1'), { role: 'COUNSELOR', centerId: 'UN_COLLEGE', verified: true, email: 'a@x' });
  await setDoc(doc(db, 'users', 'pending1'), { role: 'COUNSELOR', verified: false });
  await setDoc(doc(db, 'users', 'metadata_bde_list'), { list: ['A'] });
  await setDoc(doc(db, 'users', 'mgr1'), { role: 'MANAGER', centerId: 'UN_COLLEGE', verified: true });
  await setDoc(doc(db, 'users', 'dir1'), { role: 'DIRECTOR', verified: true });
  await setDoc(doc(db, 'users', 'pending2'), { role: 'COUNSELOR', centerId: 'UN_COLLEGE', verified: false });
  await setDoc(doc(db, 'users', 'pending3'), { role: 'RECOVERY', centerId: 'UN_NASHIK_RD', verified: false });
  await setDoc(doc(db, 'users', 'staff3'), { role: 'COUNSELOR', centerId: 'UN_COLLEGE', verified: true });
  await setDoc(doc(db, 'users', 'staff2'), { role: 'COUNSELOR', centerId: 'UN_NASHIK_RD', verified: true });
  await setDoc(doc(db, 'users', 'acc1'), { role: 'ACCOUNTANT', centerId: 'UN_COLLEGE', verified: true });
  await setDoc(doc(db, 'users', 'rec1'), { role: 'RECOVERY', centerId: 'UN_COLLEGE', verified: true });
  await setDoc(doc(db, 'users', 'left1'), { role: 'COUNSELOR', centerId: 'UN_COLLEGE', verified: true, isActive: false });
  await setDoc(doc(db, 'leads', 'l1'), { phone: '9876500000', centerId: 'UN_COLLEGE', status: 'NEW', assignedTo: 'staff1' });
  await setDoc(doc(db, 'admissions', 'a1'), { status: 'TOKEN_PAID', centerId: 'UN_COLLEGE', bookedById: 'staff1', amount: 100000, totalPaid: 5000 });
  await setDoc(doc(db, 'admissions', 'r1'), { status: 'PENDING_APPROVAL', centerId: 'UN_COLLEGE', bookedById: 'staff1' });
  await setDoc(doc(db, 'admissions', 'r2'), { status: 'PENDING_APPROVAL', centerId: 'UN_COLLEGE', bookedById: 'staff1' });
  await setDoc(doc(db, 'admissions', 'a2'), { status: 'ACTIVE', centerId: 'UN_NASHIK_RD', bookedById: 'staff2', amount: 100000, totalPaid: 5000 });
  await setDoc(doc(db, 'leads', 'ln'), { phone: '9876500001', centerId: 'UN_NASHIK_RD', status: 'NEW' });
  await setDoc(doc(db, 'leads', 'lold'), { phone: '9876500002', status: 'NEW' });
  await setDoc(doc(db, 'settings', 'front_desk'), { password: 'secret' });
  await setDoc(doc(db, 'batches', 'b1'), { status: 'UPCOMING', name: 'JEE' });
  await setDoc(doc(db, 'batches', 'b2'), { status: 'CLOSED', name: 'Old' });
});
const anon = env.unauthenticatedContext().firestore();
const staff = env.authenticatedContext('staff1').firestore();
const pending = env.authenticatedContext('pending1').firestore();
const mgr = env.authenticatedContext('mgr1').firestore();
const dir = env.authenticatedContext('dir1').firestore();
const staff2 = env.authenticatedContext('staff2').firestore();
const acc = env.authenticatedContext('acc1').firestore();
const newbie = env.authenticatedContext('newbie').firestore();
const rec = env.authenticatedContext('rec1').firestore();
const left = env.authenticatedContext('left1').firestore();
const r = [];
const t = async (name, p, ok) => { try { await (ok ? assertSucceeds(p) : assertFails(p)); r.push('PASS ' + name); } catch (e) { r.push('FAIL ' + name + ' ' + e.message); } };
await t('anon cannot read staff profile', getDoc(doc(anon, 'users', 'staff1')), false);
await t('anon cannot list users', getDocs(collection(anon, 'users')), false);
await t('anon can read BDE list', getDoc(doc(anon, 'users', 'metadata_bde_list')), true);
await t('pending user reads own profile', getDoc(doc(pending, 'users', 'pending1')), true);
await t('pending user cannot read others', getDoc(doc(pending, 'users', 'staff1')), false);
await t('staff list users', getDocs(collection(staff, 'users')), true);
await t('switched-off staff cannot list users', getDocs(collection(left, 'users')), false);
await t('switched-off staff cannot read a lead', getDoc(doc(left, 'leads', 'l1')), false);
await t('switched-off staff still reads own profile', getDoc(doc(left, 'users', 'left1')), true);
await t('staff cannot read staff_login_audit', getDocs(collection(staff, 'staff_login_audit')), false);
await t('director reads staff_login_audit', getDocs(collection(dir, 'staff_login_audit')), true);
await t('nobody writes staff_login_audit from the app', addDoc(collection(dir, 'staff_login_audit'), { x: 1 }), false);
await t('anon cannot read front desk password', getDoc(doc(anon, 'settings', 'front_desk')), false);
await t('staff read settings', getDoc(doc(staff, 'settings', 'front_desk')), true);
await t('anon lists upcoming/active batches', getDocs(query(collection(anon, 'batches'), where('status', 'in', ['UPCOMING', 'ACTIVE']))), true);
await t('anon cannot list all batches', getDocs(collection(anon, 'batches')), false);
await t('anon cannot read closed batch', getDoc(doc(anon, 'batches', 'b2')), false);
await t('anon lead missing status/source refused', addDoc(collection(anon, 'leads'), { phone: '9876543210', centerId: 'UN_COLLEGE' }), false);
await t('anon cannot query leads (dup check refused, form now tolerates it)', getDocs(query(collection(anon, 'leads'), where('phone', '==', '9876543210'))), false);
await t('manager approves a pending user', updateDoc(doc(mgr, 'users', 'pending2'), { verified: true }), true);
await t('manager cannot promote self to director', updateDoc(doc(mgr, 'users', 'mgr1'), { role: 'DIRECTOR' }), false);
await t('manager cannot promote others to director (any case)', updateDoc(doc(mgr, 'users', 'staff1'), { role: 'director' }), false);
await t('manager cannot edit a director profile', updateDoc(doc(mgr, 'users', 'dir1'), { verified: false }), false);
await t('manager cannot create a director profile', setDoc(doc(mgr, 'users', 'x1'), { role: 'DIRECTOR', verified: true }), false);
await t('manager renames own-centre staff', updateDoc(doc(mgr, 'users', 'staff1'), { name: 'Asha K' }), true);
await t('manager moves own-centre staff to telecaller', updateDoc(doc(mgr, 'users', 'staff1'), { role: 'TELECALLER', editedBy: 'mgr1' }), true);
await t('manager cannot make staff a manager', updateDoc(doc(mgr, 'users', 'staff3'), { role: 'MANAGER' }), false);
await t('manager cannot make staff an accountant', updateDoc(doc(mgr, 'users', 'staff3'), { role: 'ACCOUNTANT' }), false);
await t('manager cannot edit an accountant', updateDoc(doc(mgr, 'users', 'acc1'), { name: 'X' }), false);
await t('manager cannot edit other centre staff', updateDoc(doc(mgr, 'users', 'staff2'), { name: 'X' }), false);
await t('manager cannot move staff to another centre', updateDoc(doc(mgr, 'users', 'staff3'), { centerId: 'UN_NASHIK_RD' }), false);
await t('manager cannot edit own name or role', updateDoc(doc(mgr, 'users', 'mgr1'), { name: 'Boss' }), false);
await t('director edits name, role and centre', updateDoc(doc(dir, 'users', 'staff2'), { name: 'B', role: 'TELECALLER', centerId: 'UN_COLLEGE' }), true);
await t('director can promote', updateDoc(doc(dir, 'users', 'staff3'), { role: 'MANAGER' }), true);
await t('self-register as lowercase director refused', setDoc(doc(newbie, 'users', 'newbie'), { role: 'director', verified: false }), false);
await t('self-register as counsellor allowed', setDoc(doc(newbie, 'users', 'newbie'), { role: 'COUNSELLOR', verified: false }), true);

// Approvals: a request starts PENDING, in the requester's own name
await t('staff files a pending discount request', addDoc(collection(staff, 'approvals'), { status: 'PENDING', requestedById: 'staff1', offeredFee: 90000 }), true);
await t('staff cannot file a pre-approved request', addDoc(collection(staff, 'approvals'), { status: 'APPROVED', requestedById: 'staff1' }), false);
await t('staff cannot file a request as someone else', addDoc(collection(staff, 'approvals'), { status: 'PENDING', requestedById: 'staff2' }), false);
// Admissions create
await t('staff books own admission in own centre', setDoc(doc(staff, 'admissions', 'n1'), { status: 'PENDING_APPROVAL', centerId: 'UN_COLLEGE', bookedById: 'staff1', amount: 1, totalPaid: 1 }), true);
await t('staff cannot create an ACTIVE admission', setDoc(doc(staff, 'admissions', 'n2'), { status: 'ACTIVE', centerId: 'UN_COLLEGE', bookedById: 'staff1' }), false);
await t('staff cannot book for another centre', setDoc(doc(staff, 'admissions', 'n3'), { status: 'TOKEN_PAID', centerId: 'UN_NASHIK_RD', bookedById: 'staff1' }), false);
await t('staff cannot book in someone else\'s name', setDoc(doc(staff, 'admissions', 'n4'), { status: 'TOKEN_PAID', centerId: 'UN_COLLEGE', bookedById: 'staff2' }), false);
// Admissions update
await t('staff sets a reminder on own-centre admission', updateDoc(doc(staff, 'admissions', 'a1'), { nextPaymentDate: '2026-12-01', reminderSetBy: 'A' }), true);
await t('staff cannot change totalPaid even on TOKEN_PAID', updateDoc(doc(staff, 'admissions', 'a1'), { totalPaid: 100000 }), false);
await t('staff cannot change status', updateDoc(doc(staff, 'admissions', 'a1'), { status: 'ACTIVE' }), false);
await t('staff cannot touch another centre\'s admission', updateDoc(doc(staff, 'admissions', 'a2'), { nextPaymentDate: '2026-12-01' }), false);
await t('accountant records a payment', updateDoc(doc(acc, 'admissions', 'a2'), { totalPaid: 10000 }), true);
// Leads
await t('website form lead accepted', addDoc(collection(anon, 'leads'), { centerId: 'UN_COLLEGE', studentName: 'Riya', phone: '9876543211', parentPhone: '9876543211', board: 'CBSE', currentClass: '10', courseInterest: 'NEET', source: 'Website', sourceDetails: { role: 'Student', enteredBy: 'Self', location: 'Website Inquiry' }, createdAt: new Date(), status: 'NEW' }), true);
await t('public cannot plant a converted lead', addDoc(collection(anon, 'leads'), { phone: '9876543212', status: 'CONVERTED', source: 'Website' }), false);
await t('public cannot add extra fields', addDoc(collection(anon, 'leads'), { phone: '9876543213', status: 'NEW', source: 'Website', assignedTo: 'staff1' }), false);
await t('public cannot send a huge name', addDoc(collection(anon, 'leads'), { phone: '9876543214', status: 'NEW', source: 'Website', studentName: 'x'.repeat(500) }), false);
await t('staff adds a lead with staff fields', addDoc(collection(staff, 'leads'), { phone: '9876543215', status: 'NEW', assignedTo: 'staff1', centerId: 'UN_COLLEGE', remarks: 'walk-in' }), true);
await t('manager can keep the BDE list', updateDoc(doc(mgr, 'users', 'metadata_bde_list'), { list: ['A', 'B'] }), true);
await t('manager cannot change a staff centre', updateDoc(doc(mgr, 'users', 'staff1'), { centerId: 'PRAYAS' }), false);

// Recovery desk: reads every admission, logs calls and promises, nothing else
await t('recovery reads an admission of its centre', getDoc(doc(rec, 'admissions', 'a1')), true);
await t('recovery lists its centre\'s admissions', getDocs(query(collection(rec, 'admissions'), where('centerId', '==', 'UN_COLLEGE'))), true);
await t('recovery cannot read another centre\'s admission', getDoc(doc(rec, 'admissions', 'a2')), false);
// Listing the whole collection is still allowed for any verified staff (known gap, see the scoped-queries work).
await t('recovery cannot log a call on another centre', updateDoc(doc(rec, 'admissions', 'a2'), { lastContactAt: new Date() }), false);
await t('recovery logs a call with a promised date', updateDoc(doc(rec, 'admissions', 'a1'), { recoveryTimeline: [{ type: 'CALL', outcome: 'PROMISED' }], lastContactAt: new Date(), promisedDate: '2026-12-01', promisedAmount: 20000, nextPaymentDate: '2026-12-01', reminderSetBy: 'Rec' }), true);
await t('recovery cannot change totalPaid', updateDoc(doc(rec, 'admissions', 'a1'), { totalPaid: 100000 }), false);
await t('recovery cannot change payments', updateDoc(doc(rec, 'admissions', 'a1'), { payments: [] }), false);
await t('recovery cannot change status', updateDoc(doc(rec, 'admissions', 'a1'), { status: 'COMPLETED' }), false);
await t('recovery cannot change fee amount', updateDoc(doc(rec, 'admissions', 'a1'), { amount: 1 }), false);
await t('recovery cannot change student contact details', updateDoc(doc(rec, 'admissions', 'a1'), { phone: '9000000000' }), false);
await t('recovery cannot create an admission', setDoc(doc(rec, 'admissions', 'x9'), { status: 'TOKEN_PAID', bookedById: 'rec1', centerId: 'UN_COLLEGE' }), false);
await t('recovery cannot delete an admission', deleteDoc(doc(rec, 'admissions', 'a1')), false);
// Manager adds and approves staff (e.g. Recovery) for their own centre only
await t('manager adds a recovery user for own centre', setDoc(doc(mgr, 'users', 'rec2'), { role: 'RECOVERY', centerId: 'UN_COLLEGE', verified: true }), true);
await t('manager cannot add a user for another centre', setDoc(doc(mgr, 'users', 'rec3'), { role: 'RECOVERY', centerId: 'UN_NASHIK_RD', verified: true }), false);
await t('manager cannot approve a user of another centre', updateDoc(doc(mgr, 'users', 'pending3'), { verified: true }), false);
await t('manager cannot switch off own-centre staff', updateDoc(doc(mgr, 'users', 'pending2'), { isActive: false }), false);
await t('director approves a recovery user anywhere', updateDoc(doc(dir, 'users', 'pending3'), { verified: true }), true);
await t('recovery cannot reserve a roll number', setDoc(doc(rec, 'counters', 'roll_11126'), { next: 99 }), false);
await t('recovery cannot add a lead', addDoc(collection(rec, 'leads'), { phone: '9876543299', status: 'NEW', centerId: 'UN_COLLEGE' }), false);
await t('recovery cannot edit a lead', updateDoc(doc(rec, 'leads', 'l1'), { status: 'CONVERTED' }), false);
await t('recovery cannot file a discount request', addDoc(collection(rec, 'approvals'), { status: 'PENDING', requestedById: 'rec1' }), false);
await t('recovery cannot change own role', updateDoc(doc(rec, 'users', 'rec1'), { role: 'DIRECTOR' }), false);
await t('counsellor still edits own-centre lead', updateDoc(doc(staff, 'leads', 'l1'), { status: 'FOLLOW_UP' }), true);

// Academic year setting: Director only
await t('manager cannot change the academic year start', setDoc(doc(mgr, 'settings', 'academic_year'), { month: 6, day: 1 }), false);
await t('director sets the academic year start', setDoc(doc(dir, 'settings', 'academic_year'), { month: 12, day: 1 }), true);
await t('staff read the academic year start', getDoc(doc(staff, 'settings', 'academic_year')), true);
await t('accounts sets hostel fees', setDoc(doc(acc, 'settings', 'hostel_fees'), { deposit: 15000 }), true);
await t('director sets hostel fees', setDoc(doc(dir, 'settings', 'hostel_fees'), { deposit: 15000 }), true);
await t('manager cannot change hostel fees', setDoc(doc(mgr, 'settings', 'hostel_fees'), { deposit: 1 }), false);
await t('counsellor cannot change hostel fees', setDoc(doc(staff, 'settings', 'hostel_fees'), { deposit: 1 }), false);
await t('staff read hostel fees', getDoc(doc(staff, 'settings', 'hostel_fees')), true);
await t('accounts cannot change other settings', setDoc(doc(acc, 'settings', 'academic_year'), { month: 1, day: 1 }), false);
await t('accountant uses the next session roll counter', setDoc(doc(acc, 'counters', 'roll_11127'), { next: 1 }), true);

// Personal day plan
await t('staff saves own day plan', setDoc(doc(staff, 'users', 'staff1', 'planner', '2026-11-15'), { items: [{ id: '1', text: 'Call parents' }] }), true);
await t('staff reads own day plan', getDoc(doc(staff, 'users', 'staff1', 'planner', '2026-11-15')), true);
await t('others cannot read a day plan', getDoc(doc(mgr, 'users', 'staff1', 'planner', '2026-11-15')), false);
await t('others cannot write a day plan', setDoc(doc(staff2, 'users', 'staff1', 'planner', '2026-11-15'), { items: [] }), false);

// Roll numbers: reservation and admission must be written together
const assign = (fs, adm, roll, extra = {}) => { const b = writeBatch(fs); b.set(doc(fs, 'roll_numbers', roll), { admissionId: adm }); b.update(doc(fs, 'admissions', adm), { rollNumber: roll, status: 'ACTIVE', ...extra }); return b.commit(); };
await t('accountant assigns a reserved roll', assign(acc, 'r1', '111260001'), true);
await t('roll already reserved for another student is refused', assign(acc, 'r2', '111260001'), false);
await t('roll set on admission without a reservation is refused', updateDoc(doc(acc, 'admissions', 'r2'), { rollNumber: '111260002' }), false);
await t('reservation without the admission taking it is refused', setDoc(doc(acc, 'roll_numbers', '111260003'), { admissionId: 'r2' }), false);
await t('badly formed roll refused', assign(acc, 'r2', '99926000'), false);
await t('counsellor cannot assign a roll', assign(staff2, 'a2', '110260001'), false);
await t('counsellor cannot bump the roll counter', setDoc(doc(staff2, 'counters', 'roll_11026'), { next: 5 }), false);
await t('accountant bumps the roll counter', setDoc(doc(acc, 'counters', 'roll_11126'), { next: 2 }), true);
await t('other admission fields still editable by accountant', updateDoc(doc(acc, 'admissions', 'r1'), { amount: 120000 }), true);
await t('reservation cannot be moved to another admission', updateDoc(doc(acc, 'roll_numbers', '111260001'), { admissionId: 'r2' }), false);
await t('centre transfer keeps the roll (no reservation write needed)', updateDoc(doc(dir, 'admissions', 'r1'), { centerId: 'PRAYAS', centerName: 'Prayaas Education', batchAssigned: null, batchId: null, batchName: null }), true);
await env.withSecurityRulesDisabled(async (c) => { const a = (await getDoc(doc(c.firestore(), 'admissions', 'r1'))).data(); r.push((a.rollNumber === '111260001' && a.centerId === 'PRAYAS' ? 'PASS' : 'FAIL') + ' transfer left rollNumber unchanged'); });
// Telecalling
await env.withSecurityRulesDisabled(async (c) => {
  const db = c.firestore();
  await setDoc(doc(db, 'users', 'tc1'), { role: 'TELECALLER', centerId: 'UN_COLLEGE', verified: true });
  await setDoc(doc(db, 'users', 'tc2'), { role: 'TELECALLER', centerId: 'UN_COLLEGE', verified: true });
  await setDoc(doc(db, 'tele_leads', 't1'), { phone: '9000000001', centerId: 'UN_COLLEGE', assignedTo: 'tc1', stage: 'NEW', callCount: 0 });
  await setDoc(doc(db, 'tele_leads', 't2'), { phone: '9000000002', centerId: 'UN_NASHIK_RD', assignedTo: null, stage: 'NEW' });
  await setDoc(doc(db, 'calls', 'c1'), { byUid: 'tc1', centerId: 'UN_COLLEGE', talkSeconds: 0 });
});
const tc1 = env.authenticatedContext('tc1').firestore();
const tc2 = env.authenticatedContext('tc2').firestore();
await t('manager uploads a lead for own centre', setDoc(doc(mgr, 'tele_leads', 't3'), { phone: '9000000003', centerId: 'UN_COLLEGE', assignedTo: null }), true);
await t('manager cannot upload for another centre', setDoc(doc(mgr, 'tele_leads', 't4'), { phone: '9000000004', centerId: 'UN_NASHIK_RD' }), false);
await t('telecaller cannot upload leads', setDoc(doc(tc1, 'tele_leads', 't5'), { phone: '9000000005', centerId: 'UN_COLLEGE' }), false);
await t('manager allocates a lead', updateDoc(doc(mgr, 'tele_leads', 't3'), { assignedTo: 'tc2', assignedToName: 'B' }), true);
await t('telecaller reads own allocated leads', getDocs(query(collection(tc1, 'tele_leads'), where('assignedTo', '==', 'tc1'))), true);
await t('telecaller cannot list the whole pool', getDocs(collection(tc1, 'tele_leads')), false);
await t('telecaller cannot read someone else\'s lead', getDoc(doc(tc2, 'tele_leads', 't1')), false);
await t('telecaller logs a call result on own lead', updateDoc(doc(tc1, 'tele_leads', 't1'), { stage: 'WARM', lastResult: 'CONNECTED', callCount: 1 }), true);
await t('telecaller picks the counsellor for the visit', updateDoc(doc(tc1, 'tele_leads', 't1'), { counsellorUid: 'staff1', counsellorName: 'C' }), true);
await t('telecaller puts a lead on the board assigned to a counsellor', setDoc(doc(tc1, 'leads', 'fromTele1'), { phone: '9000000011', centerId: 'UN_COLLEGE', status: 'NEW', assignedTo: 'staff1', assignedByName: 'C', teleLeadId: 't1' }), true);
await t('telecaller cannot hand a lead to someone else', updateDoc(doc(tc1, 'tele_leads', 't1'), { assignedTo: 'tc2' }), false);
await t('telecaller cannot edit the phone number', updateDoc(doc(tc1, 'tele_leads', 't1'), { phone: '9111111111' }), false);
await t('telecaller rates own lead hot with stars', updateDoc(doc(tc1, 'tele_leads', 't1'), { temperature: 'HOT', stars: 4 }), true);
await t('telecaller cannot rate someone else\'s lead', updateDoc(doc(tc2, 'tele_leads', 't1'), { temperature: 'COLD' }), false);
await t('telecaller records own call', addDoc(collection(tc1, 'calls'), { byUid: 'tc1', centerId: 'UN_COLLEGE', result: 'CONNECTED' }), true);
await t('telecaller cannot record a call as someone else', addDoc(collection(tc1, 'calls'), { byUid: 'tc2', centerId: 'UN_COLLEGE' }), false);
await t('telecaller attaches recording to own call', updateDoc(doc(tc1, 'calls', 'c1'), { recordingPath: 'rec/c1.m4a' }), true);
await t('telecaller cannot change call result later', updateDoc(doc(tc1, 'calls', 'c1'), { result: 'CONNECTED' }), false);
await t('other telecaller cannot read the call', getDoc(doc(tc2, 'calls', 'c1')), false);
await t('manager reads centre calls', getDocs(query(collection(mgr, 'calls'), where('centerId', '==', 'UN_COLLEGE'))), true);
await t('recovery saves its own app call', addDoc(collection(rec, 'calls'), { byUid: 'rec1', centerId: 'UN_COLLEGE', kind: 'STAFF' }), true);
await t('recovery cannot save a call as someone else', addDoc(collection(rec, 'calls'), { byUid: 'tc1', centerId: 'UN_COLLEGE' }), false);
await t('unapproved staff cannot save a call', addDoc(collection(pending, 'calls'), { byUid: 'pending1', centerId: 'UN_COLLEGE' }), false);
await t('manager creates an upload record', addDoc(collection(mgr, 'lead_uploads'), { centerId: 'UN_COLLEGE', fileName: 'a.csv' }), true);
await t('telecaller cannot see uploads', getDocs(query(collection(tc1, 'lead_uploads'), where('centerId', '==', 'UN_COLLEGE'))), false);
// Front desk "Take payment": a PENDING note for Accounts, settled only by Accounts/Director
const intake = (by, extra = {}) => ({ status: 'PENDING', takenById: by, admissionId: 'a1', amount: 5000, mode: 'Cash', ...extra });
await t('staff files a pending payment for own centre', setDoc(doc(staff, 'payment_intakes', 'pi1'), intake('staff1')), true);
await t('staff cannot file an already-verified payment', setDoc(doc(staff, 'payment_intakes', 'pi2'), intake('staff1', { status: 'VERIFIED' })), false);
await t('staff cannot file in someone else\'s name', setDoc(doc(staff, 'payment_intakes', 'pi3'), intake('staff2')), false);
await t('staff cannot file a zero amount', setDoc(doc(staff, 'payment_intakes', 'pi4'), intake('staff1', { amount: 0 })), false);
await t('staff cannot file for another centre\'s student', setDoc(doc(staff, 'payment_intakes', 'pi5'), intake('staff1', { admissionId: 'a2' })), false);
await t('recovery cannot take payments', setDoc(doc(rec, 'payment_intakes', 'pi6'), intake('rec1')), false);
await t('staff reads own intake', getDoc(doc(staff, 'payment_intakes', 'pi1')), true);
await t('other staff cannot read the intake', getDoc(doc(staff2, 'payment_intakes', 'pi1')), false);
await t('staff cannot verify own intake', updateDoc(doc(staff, 'payment_intakes', 'pi1'), { status: 'VERIFIED' }), false);
await t('manager cannot verify an intake', updateDoc(doc(mgr, 'payment_intakes', 'pi1'), { status: 'VERIFIED' }), false);
await t('accountant cannot change the amount', updateDoc(doc(acc, 'payment_intakes', 'pi1'), { status: 'VERIFIED', amount: 1 }), false);
await t('accountant verifies the intake', updateDoc(doc(acc, 'payment_intakes', 'pi1'), { status: 'VERIFIED', settledById: 'acc1', paymentId: 'p1' }), true);
await t('a settled intake cannot be reopened', updateDoc(doc(acc, 'payment_intakes', 'pi1'), { status: 'REJECTED' }), false);
await t('nobody deletes an intake', deleteDoc(doc(dir, 'payment_intakes', 'pi1')), false);
// Talk-time targets and the leaderboard (perf_days)
const day = '2026-12-03';
const pd = (uid, extra = {}) => ({ uid, day, name: 'X', role: 'COUNSELLOR', centerId: 'UN_COLLEGE', ...extra });
await t('staff adds a call to own day', setDoc(doc(staff, 'perf_days', `${day}_staff1`), pd('staff1', { talkSeconds: increment(300), calls: increment(1), connected: increment(1), warm: increment(0) }), { merge: true }), true);
await t('staff adds another call', setDoc(doc(staff, 'perf_days', `${day}_staff1`), { talkSeconds: increment(600), calls: increment(1), connected: increment(0), warm: increment(0) }, { merge: true }), true);
await t('staff cannot add more than 4 hours at once', setDoc(doc(staff, 'perf_days', `${day}_staff1`), { talkSeconds: increment(20000) }, { merge: true }), false);
await t('staff cannot lower own talk time', updateDoc(doc(staff, 'perf_days', `${day}_staff1`), { talkSeconds: 10 }), false);
await t('staff cannot write someone else\'s day', setDoc(doc(staff, 'perf_days', `${day}_staff2`), pd('staff2', { talkSeconds: 60 })), false);
await t('staff cannot file under a wrong doc id', setDoc(doc(staff, 'perf_days', `2026-12-04_staff1`), pd('staff1', { talkSeconds: 60 })), false);
await t('staff writes a reason for missing the target', setDoc(doc(staff, 'perf_days', `${day}_staff1`), { reason: 'Seminar at school' }, { merge: true }), true);
await t('staff adds a parent counselled', setDoc(doc(staff, 'perf_days', `${day}_staff1`), { sessionsManual: increment(1) }, { merge: true }), true);
await t('staff cannot write the manager note', setDoc(doc(staff, 'perf_days', `${day}_staff1`), { managerNote: 'all good' }, { merge: true }), false);
await t('other staff read the leaderboard', getDocs(query(collection(staff2, 'perf_days'), where('day', '>=', day), where('day', '<=', day))), true);
await t('manager adds a meeting note', updateDoc(doc(mgr, 'perf_days', `${day}_staff1`), { managerNote: 'Talked, will catch up', managerBy: 'Mgr' }), true);
await t('manager cannot change the talk time', updateDoc(doc(mgr, 'perf_days', `${day}_staff1`), { talkSeconds: 99999 }), false);
await t('recovery has no talk-time day', setDoc(doc(rec, 'perf_days', `${day}_rec1`), pd('rec1', { talkSeconds: 60 })), false);
await t('manager edits targets', setDoc(doc(mgr, 'settings', 'targets'), { telecallerMin: 180, counsellorMin: 180, sessionMin: 15 }), true);
await t('counsellor cannot edit targets', setDoc(doc(staff, 'settings', 'targets'), { telecallerMin: 10 }), false);
// Team chat
const cm = (uid, text = 'Hello team') => ({ text, by: 'Name', byUid: uid, role: 'COUNSELOR', createdAt: serverTimestamp() });
await t('staff writes in the whole-team room', addDoc(collection(staff, 'chat_rooms', 'ALL', 'messages'), cm('staff1')), true);
await t('staff writes in own centre room', addDoc(collection(staff, 'chat_rooms', 'UN_COLLEGE', 'messages'), cm('staff1')), true);
await t('staff cannot write in another centre room', addDoc(collection(staff, 'chat_rooms', 'UN_NASHIK_RD', 'messages'), cm('staff1')), false);
await t('staff cannot read another centre room', getDocs(collection(staff, 'chat_rooms', 'UN_NASHIK_RD', 'messages')), false);
await t('staff cannot write as someone else', addDoc(collection(staff, 'chat_rooms', 'ALL', 'messages'), cm('staff2')), false);
await t('staff cannot send an empty message', addDoc(collection(staff, 'chat_rooms', 'ALL', 'messages'), cm('staff1', '')), false);
await t('staff cannot add extra fields', addDoc(collection(staff, 'chat_rooms', 'ALL', 'messages'), { ...cm('staff1'), pinned: true }), false);
await t('unapproved staff cannot chat', addDoc(collection(pending, 'chat_rooms', 'ALL', 'messages'), cm('pending1')), false);
await t('signed-out cannot read chat', getDocs(collection(anon, 'chat_rooms', 'ALL', 'messages')), false);
await t('other centre staff read the whole-team room', getDocs(collection(staff2, 'chat_rooms', 'ALL', 'messages')), true);
await t('director reads every centre room', getDocs(collection(dir, 'chat_rooms', 'UN_COLLEGE', 'messages')), true);
{
  const m = await getDocs(collection(dir, 'chat_rooms', 'ALL', 'messages'));
  const id = m.docs[0].id;
  await t('nobody edits a message', updateDoc(doc(staff, 'chat_rooms', 'ALL', 'messages', id), { text: 'changed' }), false);
  await t('staff cannot delete a message', deleteDoc(doc(staff, 'chat_rooms', 'ALL', 'messages', id)), false);
  await t('director deletes a message', deleteDoc(doc(dir, 'chat_rooms', 'ALL', 'messages', id)), true);
}
// Centre Manager sees only their own centre (5 Dec 2026).
await t('manager reads own centre leads', getDocs(query(collection(mgr, 'leads'), where('centerId', 'in', ['UN_COLLEGE', '']))), true);
await t('manager cannot read another centre lead', getDoc(doc(mgr, 'leads', 'ln')), false);
await t('manager reads an old College Road lead with no centre', getDoc(doc(mgr, 'leads', 'lold')), true);
await t('manager cannot query another centre leads', getDocs(query(collection(mgr, 'leads'), where('centerId', '==', 'UN_NASHIK_RD'))), false);
await t('manager cannot read another centre admission', getDoc(doc(mgr, 'admissions', 'a2')), false);
await t('manager cannot query another centre admissions', getDocs(query(collection(mgr, 'admissions'), where('centerId', '==', 'UN_NASHIK_RD'))), false);
await t('manager reads own centre admissions', getDocs(query(collection(mgr, 'admissions'), where('centerId', 'in', ['UN_COLLEGE', '']))), true);
await t('manager cannot change another centre admission', updateDoc(doc(mgr, 'admissions', 'a2'), { remarks: 'x' }), false);
await t('manager cannot create an admission for another centre', setDoc(doc(mgr, 'admissions', 'mx'), { status: 'ACTIVE', centerId: 'UN_NASHIK_RD' }), false);
await t('manager cannot delete another centre lead', deleteDoc(doc(mgr, 'leads', 'ln')), false);
await t('manager finds a number in another centre (duplicate check)', getDocs(query(collection(mgr, 'leads'), where('phone', '==', '9876500001'), limit(5))), true);
await t('manager cannot pull a big list of another centre', getDocs(query(collection(mgr, 'admissions'), where('centerId', '==', 'UN_NASHIK_RD'), limit(500))), false);
await t('manager starts a campaign for own centre', setDoc(doc(mgr, 'tele_campaigns', 'c1'), { name: 'Dec', centerId: 'UN_COLLEGE', team: [] }), true);
await t('manager cannot start a campaign for another centre', setDoc(doc(mgr, 'tele_campaigns', 'c2'), { name: 'Dec', centerId: 'UN_NASHIK_RD', team: [] }), false);
await t('telecaller cannot read campaigns', getDoc(doc(tc1, 'tele_campaigns', 'c1')), false);
await t('counsellor moves the stage of a promoted tele lead', (async () => { await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'tele_leads', 'tp1'), { phone: '9000000099', centerId: 'UN_COLLEGE', assignedTo: 'tc1', promotedLeadId: 'l1', stage: 'VISIT_SCHEDULED' })); return updateDoc(doc(staff, 'tele_leads', 'tp1'), { stage: 'VISIT_PENDING' }); })(), true);
await t('counsellor cannot reassign a promoted tele lead', updateDoc(doc(staff, 'tele_leads', 'tp1'), { assignedTo: 'staff1' }), false);
await t('counsellor cannot touch a tele lead not on Admissions', updateDoc(doc(staff, 'tele_leads', 't3'), { stage: 'WARM' }), false);
await t('one-to-one: member sends', addDoc(collection(staff, 'chat_rooms', 'dm__mgr1__staff1', 'messages'), cm('staff1', 'Hi')), true);
await t('one-to-one: member reads', getDocs(collection(mgr, 'chat_rooms', 'dm__mgr1__staff1', 'messages')), true);
await t('one-to-one: others cannot read', getDocs(collection(staff2, 'chat_rooms', 'dm__mgr1__staff1', 'messages')), false);
await t('one-to-one: others cannot write', addDoc(collection(staff2, 'chat_rooms', 'dm__mgr1__staff1', 'messages'), cm('staff2', 'x')), false);
await t('one-to-one: thread saved by member', setDoc(doc(staff, 'chat_threads', 'dm__mgr1__staff1'), { members: ['mgr1', 'staff1'], names: {}, lastText: 'Hi', lastBy: 'staff1', lastAt: serverTimestamp() }), true);
await t('one-to-one: thread cannot add a stranger', setDoc(doc(staff, 'chat_threads', 'dm__mgr1__staff1'), { members: ['mgr1', 'staff2'], names: {}, lastText: 'Hi', lastBy: 'staff1', lastAt: serverTimestamp() }), false);
await t('one-to-one: list my threads', getDocs(query(collection(mgr, 'chat_threads'), where('members', 'array-contains', 'mgr1'))), true);
await t('director still reads every admission', getDocs(collection(dir, 'admissions')), true);
await t('counsellor still reads leads', getDoc(doc(staff, 'leads', 'ln')), true);

// Duplicate check from the BDE / counsellor form (20 Dec 2026): every source, every centre.
await env.withSecurityRulesDisabled(async (c) => {
  const db = c.firestore();
  await setDoc(doc(db, 'users', 'bde1'), { role: 'BDE', centerId: 'UN_COLLEGE', verified: true });
  await setDoc(doc(db, 'admissions', 'adup'), { status: 'ACTIVE', centerId: 'UN_NASHIK_RD', phone: '9000000077', parentPhone: '9000000078' });
});
const bde = env.authenticatedContext('bde1').firestore();
await t('BDE finds a number among admissions of another centre', getDocs(query(collection(bde, 'admissions'), where('phone', 'in', ['9000000077', '+919000000077']), limit(5))), true);
await t('BDE finds a parent number among admissions', getDocs(query(collection(bde, 'admissions'), where('parentPhone', 'in', ['9000000078']), limit(5))), true);
await t('BDE cannot pull a big admissions list', getDocs(query(collection(bde, 'admissions'), where('centerId', '==', 'UN_NASHIK_RD'), limit(50))), false);
await t('BDE finds a number in telecalling', getDocs(query(collection(bde, 'tele_leads'), where('phone', 'in', ['9000000002']), limit(5))), true);
await t('BDE finds a number among enquiries', getDocs(query(collection(bde, 'leads'), where('phone', 'in', ['9876500001']), limit(5))), true);
await t('Recovery still cannot use the telecalling lookup', getDocs(query(collection(rec, 'tele_leads'), where('phone', '==', '9000000002'), limit(5))), false);

console.log(r.join('\n'));
if (r.some((l) => l.startsWith('FAIL'))) process.exitCode = 1;
await env.cleanup();
