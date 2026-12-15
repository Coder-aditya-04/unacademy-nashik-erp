import test from 'node:test';
import assert from 'node:assert/strict';
import { paidShare, canGetKit, toKit, givenTo, isLow, isStudying } from '../../src/modules/inventory/kit.js';

test('kit only after half the fee is paid', () => {
    assert.equal(canGetKit({ amount: 170000, totalPaid: 84999, status: 'ACTIVE' }), false);
    assert.equal(canGetKit({ amount: 170000, totalPaid: 85000, status: 'ACTIVE' }), true);
    assert.equal(toKit({ amount: 170000, totalPaid: 80000 }), 5000);
    assert.equal(paidShare({ amount: 0, totalPaid: 100 }), 0);
});
test('no kit for refunded, dropped or unapproved', () => {
    for (const status of ['REFUNDED', 'DROPPED', 'PENDING_APPROVAL', 'REJECTED']) assert.equal(canGetKit({ amount: 100, totalPaid: 100, status }), false);
    assert.equal(isStudying({ status: 'TOKEN_PAID' }), true);
});
test('given list follows give and take back', () => {
    const g = givenTo([{ itemId: 'a', type: 'ISSUE', atMs: 1 }, { itemId: 'b', type: 'ISSUE', atMs: 2 }, { itemId: 'a', type: 'RETURN', atMs: 3 }]);
    assert.deepEqual(Object.keys(g), ['b']);
});
test('low stock at or below the warning level', () => {
    assert.equal(isLow({ stock: 5, minStock: 5 }), true);
    assert.equal(isLow({ stock: 6, minStock: 5 }), false);
});
