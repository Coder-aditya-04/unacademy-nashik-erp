// New students (admission form, from 24 Dec 2026) get the refundable security
// deposit on its own receipt, D-{roll}, and the fee receipts leave it out
// (Aditya). The total the parent pays does not change: the deposit is taken out
// of the first payment big enough to hold it. Older admissions do not carry
// `separateDeposit`, so their receipts reprint exactly as before.
export const depositSplit = (student) => {
    const amount = Number(student?.securityDeposit) || 0;
    if (!student?.separateDeposit || amount <= 0) return null;
    // idx is -1 until such a payment comes in.
    return { amount, idx: (student.payments || []).findIndex(p => Number(p?.amount) >= amount) };
};

// One payment split over the two receipts.
export const paymentParts = (student, idx) => {
    const paid = Number(student?.payments?.[idx]?.amount) || 0;
    const split = depositSplit(student);
    const deposit = split && split.idx === idx ? split.amount : 0;
    return { fee: paid - deposit, deposit };
};

export const depositReceiptNo = (student) => `D-${student?.rollNumber || String(student?.id || '').slice(-6)}`;
