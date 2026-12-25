// Live lists re-read only the records that changed (src/services/liveRows.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { rowReader } from '../../src/services/liveRows.js';

let reads = 0;
const rec = (id, data) => ({ id, data: () => { reads++; return data; } });
const snap = (docs, changes) => ({ docs, docChanges: () => changes });

test('only changed records are read again, the rest keep the same row', () => {
    const read = rowReader();
    const a = rec('a', { stage: 'NEW' }), b = rec('b', { stage: 'NEW' });
    const first = read(snap([a, b], [{ type: 'added', doc: a }, { type: 'added', doc: b }]));
    assert.deepEqual(first, [{ id: 'a', stage: 'NEW' }, { id: 'b', stage: 'NEW' }]);
    assert.equal(reads, 2);
    const b2 = rec('b', { stage: 'DNP' });
    const second = read(snap([a, b2], [{ type: 'modified', doc: b2 }]));
    assert.equal(second[1].stage, 'DNP');
    assert.equal(second[0], first[0]);
    assert.equal(reads, 3);
});

test('a removed record leaves, and comes back with its new values', () => {
    const read = rowReader();
    const a = rec('a', { n: 1 });
    read(snap([a], [{ type: 'added', doc: a }]));
    assert.deepEqual(read(snap([], [{ type: 'removed', doc: a }])), []);
    const a2 = rec('a', { n: 2 });
    assert.deepEqual(read(snap([a2], [{ type: 'added', doc: a2 }])), [{ id: 'a', n: 2 }]);
});

test('order follows the snapshot', () => {
    const read = rowReader();
    const a = rec('a', {}), b = rec('b', {});
    read(snap([a, b], [{ type: 'added', doc: a }, { type: 'added', doc: b }]));
    assert.deepEqual(read(snap([b, a], [])).map(r => r.id), ['b', 'a']);
});
