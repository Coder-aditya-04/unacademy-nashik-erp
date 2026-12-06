// The official fee receipt: the same PDF the current software prints
// (generateTaxInvoice), used from Student records and the receipt page.
import { CENTERS } from './centers';
import { calculateRefunds } from './calculations';
import { PROGRAMS } from './feeData';
import { estimateSchedule } from './feeSchedule';

// Saved instalments [{ n, amount, dueDate: 'd/m/yyyy' }] -> what is still
// open after `paid`, in the shape the PDF prints. Null when there is no plan.
const dmy = (v) => { const m = String(v || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); return m ? new Date(+m[3], +m[2] - 1, +m[1]) : new Date(v); };
export const planSchedule = (plan, paid) => {
    if (!Array.isArray(plan) || !plan.length) return null;
    let left = Number(paid) || 0;
    const rows = [];
    plan.forEach((p, i) => {
        const amt = Number(p?.amount) || 0;
        const use = Math.min(left, amt); left -= use;
        const due = amt - use;
        if (due <= 0) return;
        const d = dmy(p?.dueDate);
        const ok = !Number.isNaN(d.getTime());
        rows.push({ name: `${i === 0 ? '1st' : i === 1 ? '2nd' : i === 2 ? '3rd' : `${i + 1}th`} Installment`, amount: due, paid: false, date: ok ? d.toISOString() : null, label: ok ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '-' });
    });
    return rows;
};

export const downloadOfficialReceipt = async (student, idx, feeStructures = null, opts = {}) => {
    const pays = student.payments || [];
    const pay = pays[idx];
    if (!pay) throw new Error('Payment not found');
    const center = CENTERS[student.centerId] || CENTERS.UN_COLLEGE;
    const cumulativePaid = pays.slice(0, idx + 1).reduce((acc, curr) => acc + Number(curr.amount || 0), 0);
    const allPaymentsSum = pays.reduce((acc, curr) => acc + Number(curr.amount || 0), 0);
    const legacyInitial = Math.max(0, (student.totalPaid || 0) - allPaymentsSum);
    const historicalPaid = legacyInitial + cumulativePaid;
    const historicalStudent = { ...student, totalPaid: historicalPaid };
    const startDate = student.enrollmentDate ? new Date(student.enrollmentDate) : (student.createdAt?.seconds ? new Date(student.createdAt.seconds * 1000) : new Date());
    // The plan the parent was given on the admission form wins over the estimate.
    const schedule = planSchedule(student.installments, historicalPaid)
        || estimateSchedule(student.amount || 0, historicalPaid, startDate, student.program || student.standard, student.paymentPlan, feeStructures);
    // Same receipt, same number and date every time it is printed:
    // R-{roll}-{nn}, dated the day the money came in.
    const ms = pay.date?.seconds ? pay.date.seconds * 1000 : (pay.date ? new Date(pay.date).getTime() : NaN);
    const receiptOpts = {
        invoiceNo: `R-${student.rollNumber || String(student.id || '').slice(-6)}-${String(idx + 1).padStart(2, '0')}`,
        ...(Number.isFinite(ms) ? { paidOn: new Date(ms) } : {}),
        ...opts,
    };
    // jsPDF is large; load it only when a receipt is printed.
    const { generateTaxInvoice } = await import('./pdfGenerator');
    return generateTaxInvoice(historicalStudent, { amount: pay.amount, mode: pay.mode || 'Cash', type: pay.type || 'Installment' },
        center, schedule, calculateRefunds(student.amount, student.projectedFee || student.amount, student.programKey || student.program, PROGRAMS), receiptOpts);
};
