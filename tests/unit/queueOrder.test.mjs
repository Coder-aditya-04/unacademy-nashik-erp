import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderQueue, narrowQueue, nextInList } from '../../src/modules/tele/queueOrder.js';

const NOW = new Date(2026, 11, 21, 15, 0).getTime(); // 21 Dec 2026, 3 PM
const at = (d, h = 10) => ({ seconds: new Date(2026, 11, d, h).getTime() / 1000 });
const fresh = (n) => Array.from({ length: n }, (_, i) => ({ id: `f${i}`, stage: 'NEW', createdAt: at(10, 9 + i) }));
const due = (n) => Array.from({ length: n }, (_, i) => ({ id: `d${i}`, stage: 'WARM', callCount: 1, lastCallAt: at(1), nextFollowUp: `2026-12-${String(2 + i).padStart(2, '0')}` }));
const ids = (q) => q.queue.map(l => l.id);
const open = (s) => !['LOST', 'NOT_INTERESTED'].includes(s);

test('a big call-back backlog no longer hides fresh leads', () => {
    const q = orderQueue([...due(15), ...fresh(3)], NOW, open);
    assert.deepEqual(ids(q).slice(0, 6), ['f0', 'd0', 'f1', 'd1', 'f2', 'd2']);
    assert.equal(q.due, 15); assert.equal(q.fresh, 3);
});

test('turn carries over: after a fresh lead the top is a call-back, after a call-back a fresh lead', () => {
    const all = [...due(5), ...fresh(5)];
    assert.equal(ids(orderQueue(all, NOW, open, 'FRESH'))[0], 'd0');
    assert.equal(ids(orderQueue(all, NOW, open, 'DUE'))[0], 'f0');
    // no call-backs left: fresh straight on
    assert.equal(ids(orderQueue(fresh(2), NOW, open, 'FRESH'))[0], 'f0');
});

test('a call-back booked for a time today that has come goes first', () => {
    const appt = { id: 'appt', stage: 'WARM', callCount: 2, lastCallAt: at(20), nextFollowUp: '2026-12-21 14:30' };
    const notYet = { id: 'late', stage: 'WARM', callCount: 2, lastCallAt: at(20), nextFollowUp: '2026-12-21 17:00' };
    const q = orderQueue([...fresh(2), ...due(2), appt, notYet], NOW, open);
    assert.equal(ids(q)[0], 'appt');
    assert.ok(!ids(q).includes('late'));
});

test('"call back today" saved just now waits an hour', () => {
    const justNow = { id: 'j', stage: 'DNP', callCount: 1, lastCallAt: { seconds: (NOW - 10 * 60e3) / 1000 }, nextFollowUp: '2026-12-21' };
    assert.ok(!ids(orderQueue([justNow], NOW, open)).includes('j'));
    assert.ok(ids(orderQueue([justNow], NOW + 61 * 60e3, open)).includes('j'));
});

test('closed stages stay out; called leads with no date come last', () => {
    const lost = { id: 'x', stage: 'LOST', nextFollowUp: '2026-12-01', callCount: 1 };
    const old = { id: 'o', stage: 'COLD', callCount: 1, lastCallAt: at(15) };
    const q = orderQueue([lost, old, ...fresh(1), ...due(1)], NOW, open);
    assert.deepEqual(ids(q), ['f0', 'd0', 'o']);
    assert.equal(q.kind.o, 'RECALL'); assert.ok(q.dueIds.has('d0'));
});

// Interested filter (Aditya, 26 Dec 2026).
const lead = (id, x = {}) => ({ id, stage: 'INTERESTED', callCount: 1, lastCallAt: at(15), ...x });
const mixed = () => [
    ...fresh(3), ...due(3),
    lead('i-due', { nextFollowUp: '2026-12-20' }),
    lead('i-later', { nextFollowUp: '2026-12-28' }),
    lead('i-soon', { nextFollowUp: '2026-12-23' }),
    lead('i-today', { lastCallAt: at(21, 11) }),
    lead('i-old'),
];
const narrow = (all, x) => narrowQueue(orderQueue(all, NOW, open), x, NOW, open);

test('a stage choice lists every lead of that stage: due first, then later call-backs, called today last', () => {
    const r = narrow(mixed(), { stage: 'INTERESTED' });
    assert.deepEqual(ids(r), ['i-due', 'i-old', 'i-soon', 'i-later', 'i-today']);
    assert.deepEqual([...r.doneIds], ['i-today']);
});

test('no stage choice keeps the normal queue', () => {
    const q = orderQueue(mixed(), NOW, open);
    assert.deepEqual(ids(narrowQueue(q, {}, NOW, open)), ids(q));
});

test('after a call the next lead is the next one of the same stage, called-today leads are not dialled again', () => {
    const r = narrow(mixed(), { stage: 'INTERESTED' });
    assert.equal(nextInList(r.queue, 'i-due', r.doneIds).id, 'i-old');
    assert.equal(nextInList(r.queue, 'i-soon', r.doneIds).id, 'i-later');
    assert.equal(nextInList(r.queue, 'i-later', r.doneIds).id, 'i-due'); // back to the skipped ones
    assert.equal(nextInList([lead('a'), lead('b')], 'a', new Set(['b'])), null);
});

test('stage choice works with the chips, the My leads filters and best score first', () => {
    assert.deepEqual(ids(narrow(mixed(), { stage: 'INTERESTED', part: 'DUE' })), ['i-due']);
    const all = [lead('a', { score: 50, lastCallAt: at(21, 11) }), lead('b', { score: 20, temperature: 'HOT', nextFollowUp: '2026-12-29' }), lead('c', { score: 40 })];
    assert.deepEqual(ids(narrow(all, { stage: 'INTERESTED', byScore: true })), ['c', 'b', 'a']);
    assert.deepEqual(ids(narrow(all, { fx: { rating: 'HOT' } })), ['b']);
});
