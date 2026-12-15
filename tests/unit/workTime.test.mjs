import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workTime } from '../../src/modules/tele/workTime.js';

const at = (h, m) => new Date(2026, 11, 2, h, m).getTime();

test('no calls means no work time', () => {
    assert.deepEqual(workTime([]), { first: null, last: null, active: 0, breaks: 0 });
});

test('short gaps count as work, a long gap is a break', () => {
    const r = workTime([
        { startedAt: at(10, 0), talkSeconds: 60 },
        { startedAt: at(10, 10), talkSeconds: 120 },
        { startedAt: at(11, 10), talkSeconds: 30 }, // 60 min after the last call
    ]);
    assert.equal(r.first, at(10, 0));
    assert.equal(r.last, at(11, 10));
    assert.equal(r.active, 600 + 120 + 30);
    assert.equal(r.breaks, 3600 - 120);
});

test('Firestore timestamps are read', () => {
    const r = workTime([{ startedAt: { seconds: at(9, 0) / 1000 }, talkSeconds: 45 }]);
    assert.equal(r.active, 45);
});
