import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBdeBoard, bdeOfLead, bdeStageOf } from '../../src/utils/bdeStats.js';

const bdes = [{ uid: 'b1', name: 'Ravi Patil' }, { uid: 'b2', name: 'Sneha' }];

test('enquiry is matched to its BDE by id, then by name', () => {
    assert.equal(bdeOfLead({ bdeId: 'b1' }, bdes).uid, 'b1');
    assert.equal(bdeOfLead({ bdeName: 'sneha ' }, bdes).uid, 'b2');
    assert.equal(bdeOfLead({ source: 'BDE', sourceDetails: { enteredBy: 'Ravi Patil' } }, bdes).uid, 'b1');
    assert.equal(bdeOfLead({ source: 'WALK_IN', sourceDetails: 'Ravi Patil' }, bdes), null);
});

test('visited covers desk walk-ins, quotes and admissions', () => {
    assert.equal(bdeStageOf({ status: 'NEW' }), 'NEW');
    assert.equal(bdeStageOf({ status: 'NEW', walkIn: { status: 'DONE' } }), 'VIS');
    assert.equal(bdeStageOf({ status: 'NEW', budgetQuoted: 90000 }), 'QUO');
    assert.equal(bdeStageOf({ status: 'TOKEN_PAID' }), 'JOIN');
});

test('board counts filled, visited, joined and today per BDE', () => {
    const today = 1000;
    const rows = buildBdeBoard({
        bdes, todayStart: today,
        leads: [
            { bdeId: 'b1', status: 'NEW', createdMs: 500 },
            { bdeId: 'b1', status: 'VISITED', createdMs: 1500 },
            { bdeId: 'b1', status: 'CONVERTED', createdMs: 1600 },
            { bdeName: 'Sneha', status: 'NEW', createdMs: 1700 },
            { source: 'WALK_IN', status: 'NEW', createdMs: 1800 },
        ],
    });
    const r1 = rows.find(r => r.uid === 'b1');
    assert.deepEqual([r1.filled, r1.visited, r1.joined, r1.today, r1.visitPct, r1.lastAt], [3, 2, 1, 2, 67, 1600]);
    assert.equal(rows.find(r => r.uid === 'b2').filled, 1);
    assert.equal(rows[0].uid, 'b1'); // most enquiries first
});
