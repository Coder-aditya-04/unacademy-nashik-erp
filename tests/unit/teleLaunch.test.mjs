// 2 Jan 2027: search in own leads, visit days, "is calling working", and talk
// time to the second (phone timer when the call log gives nothing).
import test from 'node:test';
import assert from 'node:assert/strict';
import { findLeads, leadHit } from '../../src/modules/tele/leadSearch.js';
import { visitBuckets } from '../../src/modules/tele/leadFilters.js';
import { callingStatus } from '../../src/modules/tele/callTeams.js';
import { hms, timerTalk, buildBoard } from '../../src/utils/targets.js';

const L = [
    { id: 'a', studentName: 'Siddhi Birari', phone: '9800000000', parentPhone: '9700000011', school: 'KTHM' },
    { id: 'b', studentName: 'Om Siddhi', phone: '9800000001' },
    { id: 'c', studentName: null, phone: '9800000002' },
];
const ids = (l) => l.map(x => x.id);
test('search: any case, part of a name, either phone, with +91', () => {
    assert.deepEqual(ids(findLeads(L, 'SIDDHI')), ['a', 'b']);
    assert.deepEqual(ids(findLeads(L, 'birari sid')), ['a']);
    assert.deepEqual(ids(findLeads(L, '0000011')), ['a']);
    assert.deepEqual(ids(findLeads(L, '+91 98000 00002')), ['c']);
    assert.deepEqual(findLeads(L, 's'), []);
    assert.equal(leadHit(L[0], 'kthm'), true);
    assert.equal(leadHit(L[0], '12'), false);
});

test('visit days', () => {
    const now = new Date(2027, 0, 2, 15).getTime();
    const v = (id, stage, nextFollowUp, more) => ({ id, stage, nextFollowUp, ...more });
    const b = visitBuckets([
        v('t2', 'VISIT_SCHEDULED', '2027-01-02'), v('t1', 'VISIT_RESCHEDULED', '2027-01-02 11:00'), v('m', 'VISIT_SCHEDULED', '2027-01-03 10:00'),
        v('l', 'VISIT_SCHEDULED', '2027-02-01'), v('p', 'VISIT_SCHEDULED', '2027-01-01'), v('n', 'VISIT_SCHEDULED', null), v('old', 'VISIT_SCHEDULED', null, { visitDate: '2027-01-03' }),
        v('w', 'WARM', '2027-01-02'),
    ], now);
    assert.deepEqual(ids(b.TODAY), ['t1', 't2']);
    assert.deepEqual(ids(b.TOMORROW), ['m', 'old']);
    assert.deepEqual(ids(b.LATER), ['l']);
    assert.deepEqual(ids(b.PAST), ['p', 'n']);
});

test('is calling working', () => {
    const now = 1e12, c = (min, talkSource, app = '1.8') => ({ startedAt: now - min * 60000, talkSource, app, result: 'CONNECTED' });
    const lab = (l) => callingStatus(l, now).label;
    assert.equal(lab([]), 'No calls today');
    assert.equal(lab([c(5, 'calllog'), c(9, 'estimate')]), 'Working');
    assert.equal(lab([c(70, 'calllog')]), 'Quiet for 1h 10m');
    assert.equal(lab([c(5, 'timer')]), 'Phone timer used');
    assert.equal(lab([c(5, 'estimate')]), 'Talk time not counted');
    assert.match(callingStatus([c(5, 'estimate', 'web')], now).help, /website/);
});

test('talk time to the second; the phone timer takes ringing off', () => {
    assert.deepEqual([0, 50, 845, 7510].map(hms), ['0s', '50s', '14m 05s', '2h 05m 10s']);
    assert.equal(timerTalk(95, true), 85);
    assert.equal(timerTalk(95, false), 85);
    assert.equal(timerTalk(40, false), 0);
    assert.equal(timerTalk(40, true), 30);
    assert.equal(timerTalk(6, true), 0);
});

test('the phone timer counts to the target, a laptop timer does not', () => {
    const ms = new Date(2027, 0, 2, 11).getTime();
    const [r] = buildBoard({
        people: [{ uid: 't', name: 'T', role: 'TELECALLER' }], from: '2027-01-02', to: '2027-01-02', today: '2027-01-02',
        calls: [{ byUid: 't', ms, talkSeconds: 50, talkSource: 'timer', result: 'CONNECTED' }, { byUid: 't', ms, talkSeconds: 99, talkSource: 'estimate', result: 'CONNECTED' }],
    });
    assert.equal(r.talk, 50);
    assert.equal(r.estTalk, 99);
});
