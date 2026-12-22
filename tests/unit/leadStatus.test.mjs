import test from 'node:test';
import assert from 'node:assert/strict';
import { counsellorOf, filledOn, statusText } from '../../src/utils/leadStatus.js';

const bde = { uid: 'b1', name: 'Ravi Patil' };

test('counsellor is blank while the enquiry is still with the BDE', () => {
    assert.equal(counsellorOf({ assignedTo: 'b1', assignedByName: 'Ravi Patil' }, bde), '');
    assert.equal(counsellorOf({ assignedByName: 'ravi patil' }, bde), '');
    assert.equal(counsellorOf({}, bde), '');
    assert.equal(counsellorOf({ assignedTo: 'c1', assignedByName: 'Harun Shaikh' }, bde), 'Harun Shaikh');
    assert.equal(counsellorOf({ assignedTo: 'c1', assignedToName: 'Harun Shaikh' }, bde), 'Harun Shaikh');
});

test('date filled and status wording', () => {
    assert.equal(filledOn(null), null);
    assert.equal(filledOn(new Date(2026, 11, 22, 15, 1).getTime()).day, '22 Dec 2026');
    assert.equal(statusText('UNDER_VERIFICATION'), 'Under verification');
    assert.equal(statusText(''), 'New');
});
