import test from 'node:test';
import assert from 'node:assert/strict';
import { OFF, callTotals, groupByCaller, talkLabel, teamOfCall } from '../../src/modules/tele/callTeams.js';

const staff = {
    n: { name: 'Namierah', role: 'COUNSELLOR', active: true }, h: { name: 'Harun', role: 'Telecaller', active: true },
    s1: { name: 'Shital', role: 'STAFF', active: true }, s2: { name: 'Shital', role: 'STAFF', active: false },
    m: { name: 'Boss', role: 'MANAGER', active: true },
};
const people = [{ uid: 'n', name: 'Namierah', role: 'COUNSELLOR' }, { uid: 'h', name: 'Harun', role: 'TELECALLER' }, { uid: 's1', name: 'Shital', role: 'COUNSELLOR' }];
// Queue calls carry no kind; calls from the call button carry COUNSELLOR.
const calls = [{ byUid: 'n' }, { byUid: 'n' }, { byUid: 'n', kind: 'COUNSELLOR' }, { byUid: 'h' }, { byUid: 's2', by: 'Shital' }, { byUid: 'm' }, { byUid: 'm', kind: 'STAFF' }];
const view = (team) => groupByCaller(calls.filter(c => team === 'ALL' || teamOfCall(c, staff) === team), { people, staff, team });

test('a counsellor has the same total under Counsellors and Everyone, and is not a telecaller', () => {
    const n = (team) => view(team).find(x => x.uid === 'n')?.list.length;
    assert.equal(n('COUNSELLOR'), 3);
    assert.equal(n('ALL'), 3);
    assert.equal(n('TELE'), undefined);
    assert.equal(view('STAFF').find(x => x.uid === 'm').list.length, 2);
});

test('a switched-off login has no row of its own, and its calls still count', () => {
    const all = view('ALL');
    assert.equal(all.filter(x => x.name === 'Shital').length, 1);
    assert.equal(all.find(x => x.uid === OFF).list.length, 1);
    assert.equal(all.reduce((t, x) => t + x.list.length, 0), calls.length);
    assert.ok(!view('TELE').some(x => x.uid === OFF));
});

test('a login that no longer exists falls back to the call', () => {
    assert.equal(teamOfCall({ byUid: 'gone', kind: 'COUNSELLOR' }, staff), 'COUNSELLOR');
    assert.equal(teamOfCall({ byUid: 'gone' }, staff), 'TELE');
});

test('one sum for every screen: an answered incoming call is connected, rows add up to the total', () => {
    const list = [
        { byUid: 'n', result: 'CONNECTED', talkSeconds: 60, phone: '1', stage: 'HOT' }, { byUid: 'n', kind: 'COUNSELLOR', direction: 'IN', result: 'ANSWERED', talkSeconds: 30, phone: '1' },
        { byUid: 'h', direction: 'IN', result: 'MISSED', phone: '2' }, { byUid: 'h', result: 'NO_ANSWER', phone: '3', recordingPath: 'x' },
    ];
    const t = callTotals(list, s => s === 'HOT');
    assert.deepEqual(t, { n: 4, conn: 2, notConn: 1, unique: 3, talk: 90, avg: 45, missed: 1, interested: 1, recorded: 1 });
    const rows = groupByCaller(list, { people, staff }).map(g => callTotals(g.list));
    for (const k of ['n', 'conn', 'talk', 'missed']) assert.equal(rows.reduce((x, r) => x + r[k], 0), t[k]);
});

test('talk time reads the same everywhere', () => {
    assert.deepEqual([14, 845, 3599, 7500].map(talkLabel), ['14s', '14m', '1h 0m', '2h 5m']);
});

test('talk time that arrives from the phone after "No answer" was saved counts as connected', () => {
    const t = callTotals([{ result: 'NO_ANSWER', talkSource: 'calllog', talkSeconds: 80 }, { result: 'NO_ANSWER', talkSource: 'estimate', talkSeconds: 80 }]);
    assert.equal(t.conn, 1);
    assert.equal(t.notConn, 1);
});
