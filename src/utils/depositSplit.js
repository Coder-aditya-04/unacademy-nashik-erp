// The refundable security deposit has its own receipt, D-{roll}, and is never on
// a fee receipt (Aditya, 24-25 Dec 2026). The total the parent pays does not
// change: the deposit is taken out of the first payment big enough to hold it.
// Admissions from before the deposit existed have no `securityDeposit` saved, so
// they get no deposit receipt and their fee receipt simply says nothing about it.
export const depositSplit = (student) => {
    const amount = Number(student?.securityDeposit) || 0;
    if (amount <= 0) return null;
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
