import { centreIds, managerCentre } from './scope';
// Front desk "Take payment". The desk (or a counsellor) records money taken at
// the counter as a PENDING intake; it does not touch the admission. Accounts
// sees it in "From the desk", checks it, and Verify runs recordPayment with
// the intake, which adds the payment and marks the intake VERIFIED in one
// transaction. Send back marks it REJECTED with a reason.
import { db } from '../firebase';
import { collection, doc, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore';
import { uploadProof, checkProofFile, newPaymentId } from './proofService';
import { recordPayment } from './recordPayment';

const COL = 'payment_intakes';

export const takePayment = async ({ admission, amount, mode, note = '', proofFile = null, userProfile }) => {
    const amt = Math.round(Number(amount));
    if (!(amt > 0)) throw new Error('Enter an amount greater than zero.');
    if (mode !== 'Cash' && !proofFile) throw new Error('Add a photo or screenshot of the payment. Only cash can go without proof.');
    const problem = checkProofFile(proofFile);
    if (problem) throw new Error(problem);
    const ref = doc(collection(db, COL));
    // The proof sits where the payment's proof will live once verified.
    const proofId = newPaymentId();
    const proofPath = proofFile ? await uploadProof(admission.id, proofId, proofFile) : null;
    await setDoc(ref, {
        status: 'PENDING',
        admissionId: admission.id,
        studentName: admission.studentName || '',
        rollNumber: admission.rollNumber || null,
        program: admission.program || '',
        centerId: admission.centerId || userProfile?.centerId || '',
        amount: amt,
        mode,
        note: String(note || '').trim().slice(0, 300),
        proofId,
        proofPath,
        proofType: proofFile?.type || null,
        takenById: userProfile?.uid || '',
        takenByName: userProfile?.name || 'Front desk',
        takenByRole: userProfile?.role || '',
        takenAt: serverTimestamp(),
    });
    return ref.id;
};

const ms = (v) => (v?.toMillis ? v.toMillis() : v?.seconds ? v.seconds * 1000 : 0);
const sorted = (s) => s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => ms(b.takenAt) - ms(a.takenAt));

// Accounts / Director: everything still waiting.
export const subscribePendingIntakes = (cb) => onSnapshot(query(collection(db, COL), where('status', '==', 'PENDING'), ...(managerCentre() ? [where('centerId', 'in', centreIds(managerCentre()))] : [])),
    (s) => cb(sorted(s)), (e) => { console.error('intakes', e); cb([]); });

// The desk: what I took (rules only let me read my own).
export const subscribeMyIntakes = (uid, cb) => onSnapshot(query(collection(db, COL), where('takenById', '==', uid)),
    (s) => cb(sorted(s)), (e) => { console.error('my intakes', e); cb([]); });

export const verifyIntake = (intake, admission, userProfile) =>
    recordPayment({ student: admission, amount: intake.amount, mode: intake.mode, userProfile, intake });

export const rejectIntake = async (intake, reason, userProfile) => {
    if (!String(reason || '').trim()) throw new Error('Write why it is going back.');
    await updateDoc(doc(db, COL, intake.id), {
        status: 'REJECTED', reason: String(reason).trim().slice(0, 300),
        settledById: userProfile?.uid || '', settledByName: userProfile?.name || 'Accounts', settledAt: serverTimestamp(),
    });
};

export const intakeMs = (i) => ms(i?.takenAt) || Date.now();
