// The counsellor's "Fee reminders" and the bell: my students whose next part
// is late or due within 7 days. Uses the same due date as the Recovery desk
// and the student profile (dueInfo), so every screen says the same thing and
// students who left or were refunded are never listed.
import { dueInfo } from './recovery.js';

// Old College Road records were saved without a centre.
const centreOfRecord = (a) => a?.centerId || 'UN_COLLEGE';
export const sameCentre = (a, centerId) => !centerId || centreOfRecord(a) === centerId;

export const isMine = (a, { uid, name } = {}) =>
    (!!uid && (a.bookedById === uid || a.counsellorId === uid))
    || (!!name && (a.counsellorName === name || a.bookedBy === name));

export const upcomingDues = (admissions, user = {}, now = Date.now()) => (admissions || [])
    .filter(a => sameCentre(a, user.centerId) && isMine(a, user))
    .map(a => ({ a, d: dueInfo(a, now) }))
    .filter(({ d }) => d && d.daysOverdue >= -7)
    .sort((x, y) => x.d.due - y.d.due)
    .map(({ a, d }) => ({
        id: a.id,
        studentName: a.studentName || 'No name',
        phone: a.phone || a.parentPhone || '',
        parentPhone: a.parentPhone || null,
        balance: d.balance,
        dueDate: new Date(d.due).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
        rawDueDate: new Date(d.due),
        isOverdue: d.daysOverdue > 0,
        isCustom: !!a.nextPaymentDate,
        daysLeft: -d.daysOverdue,
        promisedDate: a.promisedDate || null,
        promisedAmount: a.promisedAmount || null,
    }));
