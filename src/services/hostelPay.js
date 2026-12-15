// Hostel money, kept apart from the course fee (Aditya, 4 Dec 2026).
// Lives on the admission as hostelPayments[] and hostelPaid, so it never
// changes amount / totalPaid / the course balance. Its receipts have their own
// numbers: H-{roll}-01, H-{roll}-02 … (/staff/hostel-receipt/:id/:n).
import { doc, runTransaction, Timestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { clearAdmissionsCache } from './cacheService';
import { newPaymentId } from './proofService';
import { hostelAmount } from '../utils/feeData';

export const HOSTEL_KINDS = [
    { value: 'FEE', label: 'Hostel fee' },
    { value: 'DEPOSIT', label: 'Deposit' },
    { value: 'REFUND', label: 'Refund' },
];
const PLAN_NAME = { GIRLS: 'Girls hostel', BOYS: 'Boys hostel' };

export const hostelLabel = (a) => [PLAN_NAME[a?.hostelPlan] || a?.hostelPlan || 'Hostel', a?.hostelBilling === 'MONTHLY' ? 'monthly' : 'yearly'].join(' · ');
// Whole amount due for a yearly hosteller (fee + deposit); null for monthly.
export const hostelTotal = (a) => (a?.hosteller && a?.hostelBilling !== 'MONTHLY' ? (Number(a.hostelFee) || 0) + (Number(a.hostelDeposit) || 0) : null);
export const hostelPaidOf = (a) => (a?.hostelPayments || []).reduce((s, p) => s + (Number(p.amount) || 0), 0);
export const hostelBalance = (a) => { const t = hostelTotal(a); return t == null ? null : Math.max(0, t - hostelPaidOf(a)); };

export const canTakeHostel = (role) => ['DIRECTOR', 'ACCOUNTANT', 'ADMIN'].includes(String(role || '').toUpperCase());

export const recordHostelPayment = async ({ admission, amount, mode, kind = 'FEE', note = '', userProfile }) => {
    const amt = Math.round(Number(amount));
    if (!(amt > 0)) throw new Error('Enter an amount greater than zero.');
    const ref = doc(db, 'admissions', admission.id);
    let index = 0;
    await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new Error('Admission record not found.');
        const list = [...(snap.data().hostelPayments || [])];
        index = list.length;
        list.push({
            id: newPaymentId(), amount: kind === 'REFUND' ? -amt : amt, date: Timestamp.now(), mode: mode || 'Cash',
            type: HOSTEL_KINDS.find(k => k.value === kind)?.label || 'Hostel fee', ...(note.trim() ? { remarks: note.trim().slice(0, 200) } : {}),
            by: userProfile?.name || 'Accounts', byUid: userProfile?.uid || '',
        });
        tx.update(ref, { hostelPayments: list, hostelPaid: list.reduce((s, p) => s + (Number(p.amount) || 0), 0) });
    });
    clearAdmissionsCache();
    return index;
};

// Make a student a hosteller (or change the plan) after admission.
export const setHostelPlan = async ({ admission, fees, plan, billing }) => {
    const hostelFee = hostelAmount(fees, plan, billing);
    await runTransaction(db, async (tx) => {
        const ref = doc(db, 'admissions', admission.id);
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new Error('Admission record not found.');
        tx.update(ref, { hosteller: true, hostelPlan: plan, hostelBilling: billing, hostelFee, hostelDeposit: fees?.deposit || null });
    });
    clearAdmissionsCache();
};
