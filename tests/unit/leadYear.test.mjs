import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createdInYear, isOlderOpen, inLeadYear, callBackInYear } from '../../src/utils/leadYear.js';

const NOW = new Date(2026, 11, 16, 18, 0).getTime(); // 16 Dec 2026, session 2026-27
const at = (y, m, d) => ({ seconds: new Date(y, m - 1, d).getTime() / 1000 });
const closed = (s) => ['NOT_INTERESTED', 'LOST'].includes(s);
const nov = { createdAt: at(2026, 11, 20), status: 'FOLLOW_UP' };
const dec = { createdAt: at(2026, 12, 2), status: 'NEW' };

test('a lead belongs to the session it was created in', () => {
    assert.equal(createdInYear(nov, '2026-27', NOW), false);
    assert.equal(createdInYear(nov, '2025-26', NOW), true);
    assert.equal(createdInYear(dec, '2026-27', NOW), true);
    assert.equal(createdInYear(nov, 'ALL', NOW), true);
    assert.equal(createdInYear({ status: 'NEW' }, '2026-27', NOW), true, 'no date: current session');
});

test('older open leads only on the current session, only when open', () => {
    assert.equal(isOlderOpen(nov, '2026-27', closed, NOW), true);
    assert.equal(isOlderOpen(nov, '2025-26', closed, NOW), false);
    assert.equal(isOlderOpen({ ...nov, status: 'NOT_INTERESTED' }, '2026-27', closed, NOW), false);
    assert.equal(isOlderOpen({ ...nov, admissionId: 'a1' }, '2026-27', closed, NOW), false);
    assert.equal(isOlderOpen({ ...nov, status: 'TOKEN_PAID' }, '2026-27', closed, NOW), false);
    assert.equal(inLeadYear(nov, '2026-27', false, closed, NOW), false);
    assert.equal(inLeadYear(nov, '2026-27', true, closed, NOW), true);
});

test('call back today keeps an older lead only if its call-back is dated this session', () => {
    assert.equal(callBackInYear({ ...nov, nextFollowUp: '2026-12-10' }, '2026-27', false, closed, NOW), true);
    assert.equal(callBackInYear({ ...nov, nextFollowUp: '2026-11-25' }, '2026-27', false, closed, NOW), false);
    assert.equal(callBackInYear({ ...nov, nextFollowUp: '2026-11-25' }, '2026-27', true, closed, NOW), true);
});
