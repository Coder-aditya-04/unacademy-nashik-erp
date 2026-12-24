import test from 'node:test';
import assert from 'node:assert/strict';
import { depositSplit, paymentParts, depositReceiptNo } from '../../src/utils/depositSplit.js';

const S = (amounts, extra = {}) => ({ id: 'abcdef123456', rollNumber: '111270001', separateDeposit: true, securityDeposit: 5000, payments: amounts.map(amount => ({ amount })), ...extra });

test('older admissions and courses without a deposit are left alone', () => {
    assert.equal(depositSplit(S([30000], { separateDeposit: undefined })), null);
    assert.equal(depositSplit(S([30000], { securityDeposit: 0 })), null);
    assert.deepEqual(paymentParts(S([30000], { separateDeposit: undefined }), 0), { fee: 30000, deposit: 0 });
});

test('the deposit comes out of the first payment only', () => {
    const s = S([30000, 40000]);
    assert.deepEqual(paymentParts(s, 0), { fee: 25000, deposit: 5000 });
    assert.deepEqual(paymentParts(s, 1), { fee: 40000, deposit: 0 });
});

test('a small token does not hold the deposit; the next payment does', () => {
    const s = S([2000, 30000]);
    assert.deepEqual(paymentParts(s, 0), { fee: 2000, deposit: 0 });
    assert.deepEqual(paymentParts(s, 1), { fee: 25000, deposit: 5000 });
    assert.equal(depositSplit(S([2000])).idx, -1);
});

test('a payment of exactly the deposit is all deposit; refunds never hold it', () => {
    assert.deepEqual(paymentParts(S([5000]), 0), { fee: 0, deposit: 5000 });
    assert.deepEqual(paymentParts(S([30000, -10000]), 1), { fee: -10000, deposit: 0 });
});

test('receipt number', () => {
    assert.equal(depositReceiptNo(S([])), 'D-111270001');
    assert.equal(depositReceiptNo(S([], { rollNumber: '' })), 'D-123456');
});
