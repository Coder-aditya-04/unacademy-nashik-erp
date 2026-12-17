import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matches, applyFilters, daysSinceCall, callerBook, dayTimeline, EMPTY, scoreOf } from '../../src/modules/tele/leadFilters.js';

const NOW = new Date(2026, 11, 17, 18, 0).getTime(); // 17 Dec 2026, 6 PM
const at = (d, h = 10) => ({ seconds: new Date(2026, 11, d, h).getTime() / 1000 });
const open = (s) => !['LOST', 'NOT_INTERESTED'].includes(s);
const f = (x) => ({ ...EMPTY, ...x });

test('days since call counts calendar days', () => {
    assert.equal(daysSinceCall({ lastCallAt: at(17, 9) }, NOW), 0);
    assert.equal(daysSinceCall({ lastCallAt: at(14, 23) }, NOW), 3);
    assert.equal(daysSinceCall({}, NOW), null);
});

test('not called for 3+ days: open leads only, never-called counted from when added', () => {
    assert.ok(matches({ lastCallAt: at(14), callCount: 1, stage: 'WARM' }, f({ lastCall: 'NOT3' }), NOW, open));
    assert.ok(!matches({ lastCallAt: at(15), callCount: 1, stage: 'WARM' }, f({ lastCall: 'NOT3' }), NOW, open));
    assert.ok(!matches({ lastCallAt: at(1), callCount: 1, stage: 'LOST' }, f({ lastCall: 'NOT3' }), NOW, open));
    assert.ok(matches({ createdAt: at(10), stage: 'NEW' }, f({ lastCall: 'NOT3' }), NOW, open));
    assert.ok(!matches({ createdAt: at(16), stage: 'NEW' }, f({ lastCall: 'NOT3' }), NOW, open));
});

test('follow-up, calls made, rating and UNSAT score', () => {
    assert.ok(matches({ nextFollowUp: '2026-12-15 11:00', stage: 'WARM' }, f({ follow: 'OVERDUE' }), NOW, open));
    assert.ok(matches({ nextFollowUp: '2026-12-17' }, f({ follow: 'TODAY' }), NOW, open));
    assert.ok(!matches({ nextFollowUp: '2026-12-17' }, f({ follow: 'NONE' }), NOW, open));
    assert.ok(matches({ callCount: 3 }, f({ calls: '3+' }), NOW));
    assert.ok(!matches({ callCount: 0 }, f({ calls: '1-2' }), NOW));
    assert.ok(matches({ temperature: 'HOT' }, f({ rating: 'HOT' }), NOW));
    assert.ok(!matches({ temperature: 'COLD' }, f({ rating: 'HOT' }), NOW));
    assert.ok(matches({}, f({ rating: 'NONE' }), NOW));
    assert.ok(matches({ score: '142' }, f({ scoreMin: '120', scoreMax: '150' }), NOW));
    assert.ok(!matches({ score: '' }, f({ scoreMin: '100' }), NOW));
    assert.equal(scoreOf({ unsatScore: '88 / 200' }), 88);
});

test('sort by UNSAT score puts the best first, blanks last', () => {
    const r = applyFilters([{ id: 'a', score: '90' }, { id: 'b' }, { id: 'c', score: '150' }], f({ sort: 'SCORE' }), NOW);
    assert.deepEqual(r.map(x => x.id), ['c', 'a', 'b']);
});

test('caller book and day timeline', () => {
    const b = callerBook([
        { stage: 'NEW', createdAt: at(1) },
        { stage: 'WARM', callCount: 2, lastCallAt: at(17), nextFollowUp: '2026-12-16' },
        { stage: 'LOST', callCount: 1, lastCallAt: at(1) },
        { stage: 'NEW', archived: true },
    ], NOW, open);
    assert.deepEqual(b, { total: 3, open: 2, never: 1, stale3: 1, overdue: 1, today: 0 });
    const t = dayTimeline([{ startedAt: at(17, 10), talkSeconds: 60 }, { startedAt: at(17, 11) }]);
    assert.equal(t[1].gapMin, 59);
    assert.equal(t[1].isBreak, true);
});
