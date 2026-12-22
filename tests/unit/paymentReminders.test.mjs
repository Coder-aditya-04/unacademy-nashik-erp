import test from 'node:test';
import assert from 'node:assert/strict';
import { afterPayment, dueInfo, nextPart } from '../../src/utils/recovery.js';
import { upcomingDues } from '../../src/utils/upcomingDues.js';
import { totalSeatsOf } from '../../src/utils/seats.js';

const now = new Date(2026, 11, 22, 11).getTime();
const plan = [{ n: 1, amount: 60000, dueDate: '5/12/2026' }, { n: 2, amount: 40000, dueDate: '5/3/2027' }];
const base = { id: 'a', studentName: 'Riya', status: 'ACTIVE', amount: 100000, totalPaid: 10000, counsellorId: 'c1', centerId: 'UN_COLLEGE', installments: plan };

test('a payment ends an old reminder, so the student leaves the late list', () => {
    const a = { ...base, nextPaymentDate: '2026-12-10' };
    assert.equal(dueInfo(a, now).daysOverdue, 12);
    const paid = { ...a, totalPaid: 60000, ...afterPayment(a, 50000, now) };
    assert.equal(paid.nextPaymentDate, null);
    assert.ok(dueInfo(paid, now).daysOverdue < 0);
});

test('a promise is kept until the promised amount comes in', () => {
    const a = { ...base, promisedDate: '2026-12-28', nextPaymentDate: '2026-12-28', promisedAmount: 50000 };
    assert.deepEqual(afterPayment(a, 5000, now), {});
    assert.deepEqual(afterPayment(a, 50000, now), { promisedDate: null, promisedAmount: null, nextPaymentDate: null, reminderSetBy: null });
});

test('a reminder set for much later stays, unless the fee is cleared', () => {
    const a = { ...base, nextPaymentDate: '2027-02-10' };
    assert.deepEqual(afterPayment(a, 5000, now), {});
    assert.equal(afterPayment(a, 90000, now).nextPaymentDate, null);
});

test('next part uses the saved plan and what is left of it', () => {
    const n = nextPart(base, now);
    assert.equal(n.amount, 50000);
    assert.equal(new Date(n.due).getDate(), 5);
    assert.equal(nextPart({ ...base, installments: undefined }, now), null);
});

test('fee reminders: saved plan dates, no refunded or left students, old records with no centre', () => {
    const me = { uid: 'c1', name: 'Asha', centerId: 'UN_COLLEGE' };
    const list = [base,
        { ...base, id: 'left', status: 'DROPPED' }, { ...base, id: 'ref', status: 'REFUNDED' },
        { ...base, id: 'old', centerId: '' }, { ...base, id: 'other', counsellorId: 'c2' },
        { ...base, id: 'later', totalPaid: 60000 }, { ...base, id: 'odd', nextPaymentDate: 20261220 }];
    const got = upcomingDues(list, me, now);
    assert.deepEqual(got.map(x => x.id).sort(), ['a', 'odd', 'old']);
    assert.equal(got[0].daysLeft, -17);
    assert.equal(got[0].isOverdue, true);
});

test('batch size comes from totalSeats, not the seats still free', () => {
    assert.equal(totalSeatsOf({ totalSeats: 60, capacity: 20 }), 60);
    assert.equal(totalSeatsOf({ capacity: 45 }), 45);
    assert.equal(totalSeatsOf({}), 60);
});
