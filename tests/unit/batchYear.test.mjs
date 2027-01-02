import { test } from 'node:test';
import assert from 'node:assert/strict';
import { batchSession, inBatchYear } from '../../src/utils/batchYear.js';

const at = (y, m, d) => ({ seconds: new Date(y, m - 1, d).getTime() / 1000 });

test('a batch belongs to the session its start date falls in', () => {
    assert.equal(batchSession({ startDate: '2026-04-07' }), '2025-26');
    assert.equal(batchSession({ startDate: '2026-12-01' }), '2026-27');
    assert.equal(batchSession({ startDate: '2027-04-07' }), '2026-27');
    assert.equal(batchSession({ startDate: '07/04/2026' }), '2025-26');
    assert.equal(batchSession({ startDate: at(2026, 4, 7) }), '2025-26');
});

test('no start date: falls back to created date, else shown everywhere', () => {
    assert.equal(batchSession({ createdAt: at(2026, 12, 18) }), '2026-27');
    assert.equal(batchSession({ startDate: '', createdAt: at(2026, 3, 1) }), '2025-26');
    assert.equal(batchSession({}), null);
    assert.equal(inBatchYear({}, '2026-27'), true);
});

test('picked year filters, All sessions shows every batch', () => {
    const old = { startDate: '2026-04-07' };
    const now = { startDate: '2027-04-05' };
    assert.equal(inBatchYear(old, '2026-27'), false);
    assert.equal(inBatchYear(now, '2026-27'), true);
    assert.equal(inBatchYear(old, '2025-26'), true);
    assert.equal(inBatchYear(old, 'ALL'), true);
});
