import test from 'node:test';
import assert from 'node:assert/strict';
import { talkTargetSec, buildBoard, ranked, buildAlerts, periodDays, dur, cleanTargets } from '../../src/utils/targets.js';

test('telecaller target is 3 hours', () => {
    assert.equal(talkTargetSec('TELECALLER', 0), 3 * 3600);
    assert.equal(talkTargetSec('TELECALLER', 5), 3 * 3600); // sessions only count for counsellors
});

test('counsellor target drops 15 min per parent counselled (4 -> 2 hours)', () => {
    assert.equal(talkTargetSec('COUNSELLOR', 0), 3 * 3600);
    assert.equal(talkTargetSec('COUNSELLOR', 4), 2 * 3600);
    assert.equal(talkTargetSec('Counselor', 12), 0);
    assert.equal(talkTargetSec('COUNSELLOR', 20), 0); // never below zero
});

test('targets from settings, bad values fall back', () => {
    assert.deepEqual(cleanTargets({ telecallerMin: '240', counsellorMin: -1, sessionMin: 'x' }), { telecallerMin: 240, counsellorMin: 180, sessionMin: 15, people: {} });
    assert.equal(talkTargetSec('COUNSELLOR', 2, { counsellorMin: 120, sessionMin: 30 }), 60 * 60);
});

test('board adds calls, walk-in sessions and money per person', () => {
    const today = '2026-12-03';
    const rows = buildBoard({
        today,
        people: [{ uid: 'c1', name: 'Asha', role: 'COUNSELLOR' }, { uid: 'c2', name: 'Neha', role: 'COUNSELLOR' }, { uid: 't1', name: 'Pooja', role: 'TELECALLER' }],
        perf: [
            { uid: 'c1', day: today, talkSeconds: 3600, calls: 10, connected: 6, reason: 'Seminar at school' },
            { uid: 't1', day: today, talkSeconds: 5400, calls: 60, connected: 30, warm: 4 },
        ],
        walkIns: [
            { walkInDay: today, walkIn: { status: 'DONE', counsellorUid: 'c1' } },
            { walkInDay: today, walkIn: { status: 'DONE', counsellorUid: 'c1' } },
            { walkInDay: today, walkIn: { status: 'DONE', counsellorUid: 'c1' } },
            { walkInDay: today, walkIn: { status: 'DONE', counsellorUid: 'c1' } },
            { walkInDay: today, walkIn: { status: 'WAITING', counsellorUid: 'c2' } },
        ],
        money: { c2: { collected: 150000, admissions: 3 }, nobody: { collected: 5 } },
    });
    const asha = rows.find(r => r.uid === 'c1');
    assert.equal(asha.sessions, 4);
    assert.equal(asha.todayTarget, 2 * 3600);
    assert.equal(asha.todayPct, 67); // 1 h talk + 1 h for 4 parents, of 3 h
    assert.equal(asha.pct, 67);
    assert.equal(asha.todayCredit, 3600);
    assert.equal(asha.reason, 'Seminar at school');
    const neha = rows.find(r => r.uid === 'c2');
    assert.equal(neha.sessions, 0); // waiting is not a session yet
    assert.equal(neha.collected, 150000);
    assert.equal(neha.talk, 0);
    assert.equal(rows.find(r => r.uid === 't1').todayPct, 50);
    assert.equal(rows.length, 3); // money for unknown people is ignored
});

test('ranking shares ranks on ties', () => {
    const list = ranked([{ uid: 'a', name: 'A', talk: 10, pct: 50 }, { uid: 'b', name: 'B', talk: 20, pct: 50 }, { uid: 'c', name: 'C', talk: 5, pct: 10 }], 'pct');
    assert.deepEqual(list.map(r => [r.uid, r.rank]), [['b', 1], ['a', 1], ['c', 3]]);
});

test('alerts: behind target, rank, fees due, new enquiry', () => {
    const now = new Date(2026, 11, 3, 15, 0);
    const me = { uid: 'c1', name: 'Asha P', todayTalk: 1800, todayTarget: 3 * 3600, todayPct: 17, todaySessions: 0, collected: 20000, talk: 1800 };
    const team = [me, { uid: 'c2', name: 'Neha K', collected: 150000, talk: 4000 }];
    const a = buildAlerts({ role: 'COUNSELLOR', me, team, now, feesToday: [{ id: 'x', studentName: 'Om', balance: 12000 }], newLeads: [{ id: 'L1', studentName: 'Riya' }] });
    const ids = a.map(x => x.id);
    assert.ok(ids.includes('target-behind-2026-12-03-pm'));
    assert.ok(ids.includes('rank-2026-12-03-c2-pm'));
    assert.ok(a.find(x => x.id.startsWith('rank')).body.includes('₹1,50,000'));
    assert.ok(ids.includes('fees-2026-12-03-1'));
    assert.ok(ids.includes('lead-L1'));
});

test('alerts: done target and no nagging early morning', () => {
    const me = { uid: 't1', name: 'Pooja', todayTalk: 3 * 3600, todayTarget: 3 * 3600, todayPct: 100 };
    assert.equal(buildAlerts({ role: 'TELECALLER', me, now: new Date(2026, 11, 3, 18, 0) })[0].emoji, '🎉');
    const early = { ...me, todayTalk: 0, todayPct: 0 };
    assert.equal(buildAlerts({ role: 'TELECALLER', me: early, now: new Date(2026, 11, 3, 10, 30) }).length, 0);
});

test('manager sees who is behind after 4 PM', () => {
    const behind = [{ name: 'Pooja T', todayPct: 40 }];
    assert.equal(buildAlerts({ role: 'MANAGER', behind, now: new Date(2026, 11, 3, 15, 0) }).length, 0);
    assert.equal(buildAlerts({ role: 'MANAGER', behind, now: new Date(2026, 11, 3, 17, 0) })[0].id, 'behind-2026-12-03');
});

test('period days and durations', () => {
    const now = new Date(2026, 11, 3, 12);
    assert.deepEqual(periodDays('TODAY', now), { from: '2026-12-03', to: '2026-12-03', days: 1 });
    assert.deepEqual(periodDays('WEEK', now), { from: '2026-11-27', to: '2026-12-03', days: 7 });
    assert.deepEqual(periodDays('MONTH', now), { from: '2026-12-01', to: '2026-12-03', days: 3 });
    assert.equal(dur(3 * 3600 + 5 * 60), '3h 05m');
    assert.equal(dur(59), '0m');
});

test('saved calls fill in talk time when the phone counter missed them', () => {
    const today = '2026-12-21';
    const at = (h) => new Date(`${today}T${String(h).padStart(2, '0')}:00:00`).getTime();
    const rows = buildBoard({
        today,
        people: [{ uid: 'c1', name: 'Asha', role: 'COUNSELLOR' }, { uid: 't1', name: 'Pooja', role: 'TELECALLER' }, { uid: 't2', name: 'Riya', role: 'TELECALLER' }],
        perf: [{ uid: 't2', day: today, talkSeconds: 1200, calls: 5, connected: 3 }],
        calls: [
            { byUid: 'c1', ms: at(11), talkSeconds: 300, talkSource: 'calllog', result: 'CONNECTED' },
            { byUid: 'c1', ms: at(12), talkSeconds: 0, talkSource: 'none', result: 'NO_ANSWER' },
            { byUid: 'c1', ms: at(13), talkSeconds: 0, talkSource: 'calllog', direction: 'IN', result: 'MISSED' },
            { byUid: 't1', ms: at(12), talkSeconds: 240, talkSource: 'estimate', result: 'CONNECTED' },
            { byUid: 't2', ms: at(10), talkSeconds: 600, talkSource: 'calllog', result: 'CONNECTED' },
        ],
    });
    const c1 = rows.find(r => r.uid === 'c1'), t1 = rows.find(r => r.uid === 't1'), t2 = rows.find(r => r.uid === 't2');
    assert.deepEqual([c1.talk, c1.todayTalk, c1.calls, c1.connected, c1.lastCallAt], [300, 300, 2, 1, at(12)]);
    assert.deepEqual([t1.talk, t1.estTalk, t1.calls], [0, 240, 1]); // laptop timer shown apart, not counted
    assert.deepEqual([t2.talk, t2.calls, t2.connected], [1200, 5, 3]); // higher of counter and saved calls, never added twice
});

test('own daily talk time per person replaces the team value for that person only', () => {
    const t = { telecallerMin: 180, counsellorMin: 180, sessionMin: 15, people: { t1: 120, c1: 240, bad: 'x', neg: -5, big: 5000 } };
    assert.deepEqual(cleanTargets(t).people, { t1: 120, c1: 240 });
    assert.equal(talkTargetSec('TELECALLER', 0, t, 't1'), 2 * 3600);
    assert.equal(talkTargetSec('TELECALLER', 0, t, 't2'), 3 * 3600);
    assert.equal(talkTargetSec('COUNSELLOR', 4, t, 'c1'), 3 * 3600); // 240 - 4*15
    assert.equal(talkTargetSec('COUNSELLOR', 0, { ...t, people: { c0: 0 } }, 'c0'), 0);
    const rows = buildBoard({ today: '2026-12-20', targets: t, days: 1,
        people: [{ uid: 't1', name: 'A', role: 'TELECALLER' }, { uid: 't2', name: 'B', role: 'TELECALLER' }],
        perf: [{ uid: 't1', day: '2026-12-20', talkSeconds: 3600 }, { uid: 't2', day: '2026-12-20', talkSeconds: 3600 }] });
    const a = rows.find(r => r.uid === 't1'), b = rows.find(r => r.uid === 't2');
    assert.equal(a.ownMin, true); assert.equal(a.baseMin, 120); assert.equal(a.todayPct, 50);
    assert.equal(b.ownMin, false); assert.equal(b.baseMin, 180); assert.equal(b.todayPct, 33);
});

test('each parent counselled raises the percent (28 Dec 2026)', () => {
    const today = '2026-12-28';
    const pct = (n, talkSeconds = 419) => buildBoard({ today, targets: { counsellorMin: 180, sessionMin: 30 }, people: [{ uid: 'c1', name: 'H', role: 'COUNSELLOR' }],
        perf: [{ uid: 'c1', day: today, talkSeconds, sessionsManual: n }] })[0].todayPct;
    assert.deepEqual([0, 1, 2, 6, 9].map(n => pct(n)), [4, 21, 37, 100, 100]);
    assert.equal(pct(2, 2 * 3600), 100); // the full target is reached at the same talk time as before
});
