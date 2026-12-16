// One-off (16 Dec 2026, Aditya): one person = one login.
// DRY RUN unless APPLY=yes. Run only through Go live step fix-staff, after a
// backup. Each id is given by its first letters and checked against the
// email it must have, so a wrong match stops the run before any write.
//   1. Akansha Rawat: bring back her counsellor profile; switch off the
//      extra Manager login (she is a counsellor only).
//   2. Vinod Valmik Nagare: move the old login's records to his current one,
//      switch the old one off.
//   3. Harshal Loharkar: move the personal login's leads to his Manager
//      login, switch the personal one off.
//   4. People who left (profile already deleted): switch their logins off.
// Records keep their history: each moved doc gets movedFrom* fields and a
// timeline line; nothing is deleted.
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

const projectId = process.env.FIREBASE_PROJECT || 'unacademy-nashik-erp';
initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId } : { credential: applicationDefault(), projectId });
const db = getFirestore();
const auth = getAuth();
const APPLY = process.env.APPLY === 'yes';
const AKANSHA_ROLE = (process.env.AKANSHA_ROLE || 'COUNSELOR').toUpperCase();
console.log(APPLY ? '*** APPLYING CHANGES ***' : 'DRY RUN: nothing is written');

const all = [];
let next;
do { const p = await auth.listUsers(1000, next); all.push(...p.users); next = p.pageToken; } while (next);
const find = (prefix, emailStart) => {
  const m = all.filter(u => u.uid.startsWith(prefix));
  if (m.length !== 1) throw new Error(`id ${prefix}: ${m.length} matches`);
  if (!String(m[0].email || '').toLowerCase().startsWith(emailStart)) throw new Error(`id ${prefix}: email does not start with ${emailStart}`);
  return m[0];
};

const akansha = find('05UdvL', 'con-rawat');
// Extra Manager login made for her on 8 Oct; Aditya 16 Dec: she is a
// counsellor only, so this one is switched off.
const akanshaMgr = find('rD9iPB', 'abhis');
const vinodOld = find('fQF2QR', 'con-nagare');
const vinodNow = find('BuQuxh', 'vinod');
const harshalOld = find('8vmWaL', 'loharkar');
const harshalNow = find('W6rziP', 'con-centerhe');
const left = [
  find('WiP6lR', 'con-ahire'),    // Mayuresh Ahire
  find('2aeu6L', 'con-devdikar'), // Suhani Devdikar
  find('2LYJeH', 'con-mishra'),   // Chetan Mishra (old Google login; current one is eilvui)
];

const write = async (label, fn) => { console.log(`  ${APPLY ? 'DO ' : 'WOULD'} ${label}`); if (APPLY) await fn(); };
const profile = async (uid) => (await db.doc(`users/${uid}`).get());

// Move everything one login owns to another.
async function move(from, to, toName) {
  const jobs = [
    ['admissions', 'counsellorId', { counsellorName: toName }],
    ['admissions', 'bookedById', {}],
    ['leads', 'assignedTo', { assignedToName: toName }],
    ['tele_leads', 'assignedTo', { assignedToName: toName }],
  ];
  for (const [col, key, extra] of jobs) {
    const snap = await db.collection(col).where(key, '==', from).get();
    console.log(`  ${col}.${key}: ${snap.size} to move`);
    if (!APPLY || !snap.size) continue;
    for (let i = 0; i < snap.size; i += 400) {
      const b = db.batch();
      snap.docs.slice(i, i + 400).forEach(d => b.update(d.ref, {
        [key]: to, ...extra,
        movedFromUid: from, movedAt: FieldValue.serverTimestamp(), movedNote: 'Two logins of one person joined (16 Dec 2026)',
      }));
      await b.commit();
    }
  }
}

async function switchOff(u, why, mergedInto = null) {
  const p = await profile(u.uid);
  await write(`switch off login ${u.email} (${why})`, async () => {
    await auth.updateUser(u.uid, { disabled: true });
    await auth.revokeRefreshTokens(u.uid);
    if (p.exists) await p.ref.update({ isActive: false, deactivatedAt: FieldValue.serverTimestamp(), deactivatedBy: 'Clean-up 16 Dec 2026', ...(mergedInto ? { mergedInto } : {}) });
  });
}

// 1. Akansha
console.log('\n1. Akansha Rawat');
{
  const p = await profile(akansha.uid);
  const adm = await db.collection('admissions').where('counsellorId', '==', akansha.uid).get();
  const centres = {};
  adm.docs.forEach(d => { const c = d.data().centerId; if (c) centres[c] = (centres[c] || 0) + 1; });
  const centre = Object.entries(centres).sort((a, b) => b[1] - a[1])[0]?.[0] || 'UN_NASHIK_RD';
  console.log(`  profile exists: ${p.exists}; ${adm.size} admissions; centres ${JSON.stringify(centres)}`);
  if (!p.exists) {
    await write(`create profile: Akansha Rawat, ${AKANSHA_ROLE}, ${centre}`, () => p.ref.set({
      uid: akansha.uid, id: akansha.uid, name: 'Akansha Rawat', email: akansha.email, role: AKANSHA_ROLE, centerId: centre,
      verified: true, isActive: true, createdAt: FieldValue.serverTimestamp(), restoredNote: 'Profile restored 16 Dec 2026 (was deleted)',
    }));
  }
  if (akansha.disabled) await write('enable her login', () => auth.updateUser(akansha.uid, { disabled: false }));
  const extra = await db.collection('admissions').where('bookedById', '==', akanshaMgr.uid).get();
  console.log(`  extra Manager login: ${extra.size} admissions booked under it`);
  await move(akanshaMgr.uid, akansha.uid, 'Akansha Rawat');
  await switchOff(akanshaMgr, 'joined into her counsellor login (counsellor only)', akansha.uid);
}

// 2. Vinod
console.log('\n2. Vinod Valmik Nagare');
{
  const now = (await profile(vinodNow.uid)).data();
  await move(vinodOld.uid, vinodNow.uid, now?.name || 'Vinod Valmik Nagare');
  await switchOff(vinodOld, 'joined into current login', vinodNow.uid);
}

// 3. Harshal
console.log('\n3. Harshal Loharkar');
{
  const now = (await profile(harshalNow.uid)).data();
  await move(harshalOld.uid, harshalNow.uid, now?.name || 'Harshal Loharkar');
  await switchOff(harshalOld, 'joined into Manager login', harshalNow.uid);
}

// 4. Left
console.log('\n4. Logins of people who left');
for (const u of left) await switchOff(u, 'left; profile already removed');

console.log(APPLY ? '\nDone.' : '\nDry run finished. Nothing changed.');
