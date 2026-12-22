// Records a payment or refund on an admission (paymentService.js keeps the token and reminder helpers). Shared by the student
// profile's Fees tab and the older StudentManager tools.
import { db } from '../firebase';
import { doc, arrayUnion, Timestamp, runTransaction, setDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { clearAdmissionsCache } from './cacheService';
import { uploadProof, checkProofFile, newPaymentId } from './proofService';
import { afterPayment } from '../utils/recovery';

// Same accounts as the receipt and the Accounts screens.
export const PAY_MODES = ['KAP Online (RTGS/NEFT)', 'Cash', 'Cheque', 'KAP QR (AXIS)', 'Ujjivan QR', 'POS - SHS', 'SHS Online (RTGS/NEFT)'];
export const canRecordPayment = (role) => ['DIRECTOR', 'ACCOUNTANT', 'ADMIN'].includes(String(role || '').toUpperCase());

// Throws with a plain message when something is wrong.
// From the front desk queue (paymentIntake.js): pass `intake`; its proof is
// already uploaded and the intake is marked VERIFIED in the same transaction.
export const recordPayment = async ({ student, refund = false, amount, mode = 'Cash', remarks = '', proofFile = null, userProfile, intake = null }) => {
    const amountVal = Number(amount);
    if (!(amountVal > 0)) throw new Error('Enter an amount greater than zero.');
    const fileProblem = checkProofFile(proofFile);
    if (fileProblem) throw new Error(fileProblem);

    const studentRef = doc(db, 'admissions', student.id);
    // Every payment gets an id so its proof can live at proofs/{admissionId}/{paymentId}.
    const paymentId = intake?.proofId || newPaymentId();
    const proofPath = proofFile ? await uploadProof(student.id, paymentId, proofFile) : (intake?.proofPath || null);
    const proofType = proofFile ? proofFile.type : intake?.proofType;
    const newPayment = {
        id: paymentId,
        ...(proofPath && { proofPath, proofType: proofType || null }),
        ...(intake && { takenBy: intake.takenByName || 'Front desk', intakeId: intake.id, ...(intake.note && { remarks: intake.note }) }),
        amount: refund ? -amountVal : amountVal,
        date: Timestamp.now(),
        mode,
        type: refund ? 'REFUND' : 'Installment/Balance',
        ...(refund && { remarks: remarks || 'Refund processed by Accountant' }),
    };

    // Read the latest record inside a transaction so two people recording at
    // once cannot overwrite each other's totals.
    await runTransaction(db, async (tx) => {
        const snap = await tx.get(studentRef);
        if (!snap.exists()) throw new Error('Admission record not found.');
        const intakeRef = intake ? doc(db, 'payment_intakes', intake.id) : null;
        if (intakeRef) {
            const i = await tx.get(intakeRef);
            if (!i.exists() || i.data().status !== 'PENDING') throw new Error('Someone has already settled this payment.');
        }
        const fresh = snap.data();
        const freshPaid = Number(fresh.totalPaid) || 0;
        const update = { payments: [...(fresh.payments || []), newPayment] };
        if (refund) {
            update.refundAmount = (Number(fresh.refundAmount) || 0) + amountVal;
            update.totalPaid = freshPaid - amountVal;
            update.status = (freshPaid - amountVal) <= 0 ? 'REFUNDED' : (fresh.status || student.status);
        } else {
            update.totalPaid = freshPaid + amountVal;
            Object.assign(update, afterPayment(fresh, amountVal));
        }
        tx.update(studentRef, update);
        if (intakeRef) tx.update(intakeRef, { status: 'VERIFIED', paymentId, settledById: userProfile?.uid || '', settledByName: userProfile?.name || 'Accounts', settledAt: serverTimestamp() });
    });
    clearAdmissionsCache();

    if (student.leadId) {
        const entry = {
            type: refund ? 'REFUND_ISSUED' : 'PAYMENT',
            result: refund ? 'Refund Processed' : 'Installment Received',
            note: refund ? `Refund: ₹${amountVal.toLocaleString()} (${mode}). Remarks: ${remarks || 'N/A'}` : `Amount: ₹${amountVal.toLocaleString()} (${mode})`,
            date: new Date(),
            by: userProfile?.name || 'Team',
        };
        try {
            await setDoc(doc(db, 'leads', student.leadId), {
                timeline: arrayUnion(entry),
                ...(refund ? { status: 'REFUNDED' } : {}),
                studentName: student.studentName || 'Unknown',
                phone: student.phone || '',
                ...(refund ? {} : { status: 'CONVERTED' }),
                centerId: student.centerId || null,
                admissionId: student.id,
                lastUpdated: serverTimestamp(),
            }, { merge: true });
        } catch (e) { console.warn('Could not sync to lead timeline:', e); }
    }
    return { paymentId };
};

// Dropout (Aditya, 6–7 Dec 2026): the student leaves. Fee reminders, Recovery
// and the batch stop counting them; Refunds & dropouts counts them. Any refund
// is saved first through recordPayment (refund: true).
export const LEFT_REASONS = ['Joined another institute', 'Shifted city', 'Fees', 'Health', 'Not happy with classes', 'Other'];
export const markLeft = async (a, { why, note = '', back = false }, userProfile) => {
    const who = userProfile?.name || 'Team';
    await updateDoc(doc(db, 'admissions', a.id), back
        ? { status: a.statusBeforeLeft || 'ACTIVE', leftReason: null, leftNote: null, leftAt: null, leftBy: null, statusBeforeLeft: null, updatedAt: serverTimestamp() }
        : { statusBeforeLeft: a.status || 'ACTIVE', status: 'DROPPED', leftReason: why, leftNote: String(note || '').trim(), leftAt: serverTimestamp(), leftBy: who, nextPaymentDate: null, updatedAt: serverTimestamp() });
    if (a.leadId) {
        await updateDoc(doc(db, 'leads', a.leadId), { timeline: arrayUnion({ type: 'NOTE', result: back ? 'Back to active' : 'Student left', note: back ? `Marked active again by ${who}` : `${why}${String(note || '').trim() ? ` · ${String(note).trim()}` : ''}`, date: new Date(), by: who }) }).catch(() => {});
    }
    clearAdmissionsCache();
};
