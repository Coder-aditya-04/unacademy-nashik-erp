import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followUpRows, callingSplit, lostReasonRows, groupCounts } from '../../src/modules/tele/reportData.js';
import { buildLeads, guessMapping, whenFrom } from '../../src/modules/tele/sheet.js';

const now = new Date('2026-12-06T12:00:00+05:30').getTime();
const L = [
    { stage: 'NEW', assignedToName: 'A' },
    { stage: 'DNP', assignedToName: 'A', nextFollowUp: '2026-12-04', callCount: 2, activity: [{ type: 'CALL', result: 'NO_ANSWER', by: 'A', at: new Date('2026-12-01T10:00:00+05:30').getTime(), nextFollowUp: '2026-12-03' }, { type: 'CALL', result: 'NO_ANSWER', by: 'A', at: new Date('2026-12-03T10:00:00+05:30').getTime() }] },
    { stage: 'LOST', lostReason: 'Budget Issues', assignedToName: 'B', lastResult: 'CONNECTED' },
    { stage: 'DUPLICATE', assignedToName: 'B' },
    { stage: 'ENROLLED', assignedToName: 'B' },
    { stage: 'WARM', assignedToName: 'B', nextFollowUp: '2026-12-06 15:00' },
];

test('Fresh / Active / Won / Lost like TeleCRM', () => {
    assert.deepEqual(groupCounts(L), { FRESH: 1, ACTIVE: 2, WON: 1, LOST: 2 });
    assert.deepEqual(groupCounts([{ stage: 'NOT_INTERESTED' }, { stage: 'INVALID' }]), { FRESH: 0, ACTIVE: 2, WON: 0, LOST: 0 });
});
test('follow-ups late, today and kept', () => {
    assert.deepEqual(followUpRows(L, now), [
        { name: 'A', late: 1, today: 0, upcoming: 0, done: 1 },
        { name: 'B', late: 0, today: 1, upcoming: 0, done: 0 },
    ]);
});
test('calling progress and lost reasons', () => {
    assert.deepEqual(callingSplit(L), { connected: 1, attempted: 1, pending: 4 });
    assert.deepEqual(lostReasonRows(L).map(r => r.slice(0, 2)), [['Budget Issues', 1], ['Unknown Reason', 1]]);
});
test('TeleCRM export keeps lost reason, stars and call counts', () => {
    const h = ['Student name', 'Phone', 'Status', 'Assigned to', 'Rating', 'Lost reason', 'Calls made', 'Connected calls', 'Last call at', 'Last called by'];
    const { good } = buildLeads([['Asha', '919876543210', 'Lost', 'sakshi singh', '4', 'Budget Issues', '7', '3', '2026-12-01 14:30', 'sakshi singh']], guessMapping(h));
    assert.equal(good[0].stage, 'LOST');
    assert.equal(good[0].stars, 4);
    assert.equal(good[0].lostReason, 'Budget Issues');
    assert.equal(good[0].callCount, 7);
    assert.equal(good[0].connectedCalls, 3);
    assert.equal(good[0].lastCalledBy, 'sakshi singh');
    assert.equal(good[0].lastCallAt.toISOString(), whenFrom('2026-12-01 14:30').toISOString());
    assert.equal(whenFrom('2026-12-01 14:30').toISOString(), '2026-12-01T09:00:00.000Z');
});

test('TeleCRM call history becomes old calls, stage changes and tasks', async () => {
    const { parseCallHistory, parseCsv } = await import('../../src/modules/tele/sheet.js');
    const csv = '﻿Campaign,TeleCRM lead id,Student name,Phone,When (IST),Type,By,Call result,Talk sec,From status,To status,Lost reason,Field changed,Task,Task due (IST),Task status\n'
        + 'C,abc,Asha,919876543210,2026-12-01 14:30,OUTGOING_CALL,sakshi singh,NOT_CONNECTED,0,,,,,,,\n'
        + 'C,abc,Asha,919876543210,2026-12-01 15:00,OUTGOING_CALL,sakshi singh,CONNECTED,95,,,,,,,\n'
        + 'C,abc,Asha,919876543210,2026-12-01 15:02,STATUS_CHANGE,sakshi singh,,,New lead,Lost,Budget Issues,,,,\n'
        + 'C,abc,Asha,919876543210,2026-12-02 10:00,MISSED_CALL,TeleCRM,,,,,,,,,\n'
        + 'C,abc,Asha,919876543210,2026-12-02 10:05,FIELD_CHANGE,sakshi singh,,,,,,Class,,,';
    const r = parseCallHistory(parseCsv(csv));
    const ev = r.byLead.get('abc');
    assert.equal(r.skipped, 1);
    assert.deepEqual(ev.map(e => [e.type, e.direction || '', e.result || e.stage]), [['CALL', 'OUT', 'NO_ANSWER'], ['CALL', 'OUT', 'CONNECTED'], ['STAGE', '', 'LOST'], ['CALL', 'IN', 'MISSED']]);
    assert.equal(ev[2].lostReason, 'Budget Issues');
    assert.equal(ev[1].talkSeconds, 95);
});

test('TeleCRM remarks: lead columns and the remarks file', async () => {
    const { parseCallHistory, parseCsv, buildLeads, guessMapping } = await import('../../src/modules/tele/sheet.js');
    const h = ['Student name', 'Phone', 'Next follow up', 'Remarks', 'Last remark'];
    const { good } = buildLeads([['Asha', '9876543210', '', '2026-12-02 sakshi: will visit | 2026-12-01 sakshi: wants NEET', 'will visit']], guessMapping(h));
    assert.equal(good[0].lastNote, 'will visit');
    assert.match(good[0].oldRemarks, /wants NEET/);
    const r = parseCallHistory(parseCsv('Campaign,TeleCRM lead id,Student name,Phone,When (IST),By,Kind,Remark\nC,abc,Asha,919876543210,2026-12-01 15:00,sakshi singh,Note,wants NEET\nC,abc,Asha,919876543210,2026-12-02 15:00,sakshi singh,Sales form,visit 2026-12-05 11:00'));
    assert.deepEqual(r.byLead.get('abc').map(e => [e.type, e.note]), [['NOTE', 'wants NEET'], ['NOTE', 'Form: visit 2026-12-05 11:00']]);
});
