import { test } from 'node:test';
import assert from 'node:assert/strict';
import { phoneVariants, leadStage, sessionsDone, describeRecord, describeMatches } from '../../src/utils/dupInfo.js';

test('phone variants cover old formats', () => {
    assert.deepEqual(phoneVariants('+91 98765 43210'), ['9876543210', '+919876543210', '919876543210', '09876543210', '+91 9876543210']);
    assert.deepEqual(phoneVariants('12345'), []);
});

test('stage words', () => {
    assert.equal(leadStage({ status: 'NEW' }), 'Enquiry');
    assert.equal(leadStage({ status: 'VISITED' }), 'Visited');
    assert.equal(leadStage({ status: 'FOLLOW_UP', budgetQuoted: 90000 }), 'Quote given');
    assert.equal(leadStage({ status: 'NEW', admissionId: 'a1' }), 'Joined');
    assert.equal(leadStage({ status: 'LOST' }, (s) => s === 'LOST', () => 'Lost'), 'Lost');
});

test('counselling sessions count visits and counselling entries', () => {
    assert.equal(sessionsDone({ timeline: [{ type: 'CALL' }, { type: 'VISIT' }, { type: 'COUNSELLING' }] }), 2);
    assert.equal(sessionsDone({ timeline: [], walkIn: { status: 'DONE' } }), 1);
    assert.equal(sessionsDone({}), 0);
});

test('enquiry card shows owner, stage, sessions, calls and session year', () => {
    const r = describeRecord('LEAD', {
        id: 'l1', studentName: 'Riya', assignedByName: 'Gauri', status: 'VISITED', bdeName: 'Amit',
        createdAt: new Date(2025, 10, 20), timeline: [{ type: 'CREATED', by: 'Amit' }, { type: 'CALL', date: new Date(2025, 10, 21) }, { type: 'VISIT', date: new Date(2025, 10, 22) }],
    });
    assert.equal(r.owner, 'Gauri');
    assert.equal(r.stage, 'Visited');
    assert.equal(r.sessions, 1);
    assert.equal(r.calls, 1);
    assert.equal(r.session, '2024-25'); // Dec-Nov session
    assert.equal(r.addedBy, 'Amit');
});

test('telecalling card uses caller, stage label and call count', () => {
    const r = describeRecord('TELE', { id: 't1', assignedToName: 'Akansha', stage: 'WARM', callCount: 3, campaignName: 'NR 2026' }, { teleStageLabel: (s) => (s === 'WARM' ? 'Warm' : null) });
    assert.equal(r.owner, 'Akansha');
    assert.equal(r.stage, 'Warm');
    assert.equal(r.calls, 3);
    assert.equal(r.campaign, 'NR 2026');
});

test('matches: admission first, promoted tele lead shown as its enquiry only', () => {
    const list = describeMatches({
        leads: [{ id: 'l1', studentName: 'A', createdAt: new Date(2026, 11, 2) }],
        adms: [{ id: 'a1', studentName: 'A', status: 'ACTIVE', counsellorName: 'Gauri', rollNumber: '111270001' }],
        teles: [{ id: 't1', promotedLeadId: 'l1' }, { id: 't2', stage: 'NEW' }],
    });
    assert.deepEqual(list.map(r => `${r.kind}:${r.id}`), ['ADMISSION:a1', 'LEAD:l1', 'TELE:t2']);
    assert.equal(list[0].roll, '111270001');
});
