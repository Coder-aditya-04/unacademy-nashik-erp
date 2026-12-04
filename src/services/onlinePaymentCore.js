// Core logic (takes the Firestore db, so the rules tests can run it as a
// signed-in accountant). Pages use onlinePaymentService.js.
//
// Fee payments parents make in the KAP Connect app (Razorpay, KAP Edutech
// account). KAP Connect writes each paid one to online_payments/{razorpayPaymentId}
// with status PENDING_VERIFICATION. Accounts approves it here, which adds it to
// the admission's payments and totalPaid, or rejects it (then refund it from
// the Razorpay dashboard). The admission is only changed on approval.

import { collection, doc, getDocs, query, runTransaction, serverTimestamp, Timestamp, where } from 'firebase/firestore';

export const ONLINE_PAYMENTS = 'online_payments';

const millis = (t) => (t?.toMillis ? t.toMillis() : t?.seconds ? t.seconds * 1000 : 0);

export const listOnlinePayments = async (db, status) => {
    const snap = await getDocs(query(collection(db, ONLINE_PAYMENTS), where('status', '==', status)));
    return snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => millis(b.paidAt) - millis(a.paidAt));
};

// The payment entry added to the admission, in the same shape the Accounts
// console uses for an instalment.
export const paymentEntryFor = (op, byName) => ({
    id: op.razorpayPaymentId || op.id,
    amount: Number(op.amount) || 0,
    date: op.paidAt || Timestamp.now(),
    mode: 'Online (Razorpay)',
    type: 'Installment/Balance',
    razorpayPaymentId: op.razorpayPaymentId || op.id,
    source: 'KAP Connect app',
    verifiedBy: byName,
});

export const approveOnlinePayment = async (db, opId, userProfile) => {
    const byName = userProfile?.name || 'Accounts';
    const opRef = doc(db, ONLINE_PAYMENTS, opId);
    await runTransaction(db, async (tx) => {
        const opSnap = await tx.get(opRef);
        if (!opSnap.exists()) throw new Error('Payment not found.');
        const op = { id: opSnap.id, ...opSnap.data() };
        if (op.status !== 'PENDING_VERIFICATION') throw new Error(`This payment is already ${String(op.status).toLowerCase()}.`);
        const admRef = doc(db, 'admissions', op.admissionId);
        const admSnap = await tx.get(admRef);
        if (!admSnap.exists()) throw new Error('The admission for this payment was not found.');
        const adm = admSnap.data();
        const payments = adm.payments || [];
        // Never add the same Razorpay payment twice.
        if (!payments.some(p => p.razorpayPaymentId === (op.razorpayPaymentId || op.id))) {
            tx.update(admRef, {
                payments: [...payments, paymentEntryFor(op, byName)],
                totalPaid: (Number(adm.totalPaid) || 0) + (Number(op.amount) || 0),
                updatedAt: serverTimestamp(),
            });
        }
        tx.update(opRef, { status: 'APPROVED', reviewedBy: byName, reviewedAt: serverTimestamp() });
    });
};

export const rejectOnlinePayment = async (db, opId, reason, userProfile) => {
    const opRef = doc(db, ONLINE_PAYMENTS, opId);
    await runTransaction(db, async (tx) => {
        const snap = await tx.get(opRef);
        if (!snap.exists()) throw new Error('Payment not found.');
        if (snap.data().status !== 'PENDING_VERIFICATION') throw new Error('This payment was already reviewed.');
        tx.update(opRef, {
            status: 'REJECTED',
            rejectReason: String(reason || '').slice(0, 300),
            reviewedBy: userProfile?.name || 'Accounts',
            reviewedAt: serverTimestamp(),
        });
    });
};
