// Live leaderboard data for a period: everyone's talk time, calls, parents
// counselled and (for counsellors) admissions and money collected.
import { useEffect, useMemo, useState } from 'react';
import { subscribeCallers, subscribeBoardCalls, subscribePerf, subscribeTargets, subscribeWalkIns } from '../../services/perfService';
import { subscribeCalls } from '../../services/teleService';
import { getCachedAdmissions } from '../../services/cacheService';
import { buildCounsellorReport } from '../../utils/counsellorReport';
import { toMs } from '../../components/j/util';
import { DEFAULT_TARGETS, buildBoard, periodDays, ymdLocal } from '../../utils/targets';

const dayStartMs = (ymd) => new Date(`${ymd}T00:00:00`).getTime();

export const useTargets = () => {
    const [t, setT] = useState(DEFAULT_TARGETS);
    useEffect(() => subscribeTargets(setT), []);
    return t;
};

// centre: a centre id, or 'ALL' (Director).
// withCalls: also read the saved calls (Manager / Director only; rules let
// them read their centre's calls), so talk time shows even when a phone's
// counter did not update.
// mine: a caller's own uid. Their own saved calls of today are read too (the
// rules let everyone read their own), so their talk time is the same number
// on the target ring and the Talk time tile (28 Dec 2026: 6m and 13m).
export const useBoard = ({ period = 'TODAY', centre = 'ALL', money = true, withCalls = false, mine = null } = {}) => {
    const targets = useTargets();
    const [list, setList] = useState(null);
    const [perf, setPerf] = useState(null);
    const [walkIns, setWalkIns] = useState([]);
    const [calls, setCalls] = useState(null);
    const [admissions, setAdmissions] = useState([]);
    const [today, setToday] = useState(ymdLocal());
    const { from, to, days } = useMemo(() => periodDays(period), [period, today]); // eslint-disable-line react-hooks/exhaustive-deps

    // Roll over at midnight if the app stays open.
    useEffect(() => { const t = setInterval(() => setToday(ymdLocal()), 60000); return () => clearInterval(t); }, []);
    useEffect(() => subscribeCallers(setList), []);
    useEffect(() => subscribePerf(from, to, setPerf), [from, to]);
    useEffect(() => subscribeWalkIns(from, to, setWalkIns), [from, to]);
    // Kept with the period it is for, so a switch of period never mixes in another period's calls.
    const callsKey = `${from}:${to}:${centre}`;
    useEffect(() => (withCalls ? subscribeBoardCalls(from, to, centre || 'ALL', (list) => setCalls({ key: callsKey, list })) : undefined), [from, to, centre, withCalls, callsKey]);
    const [own, setOwn] = useState(null); // { today, list }
    useEffect(() => (mine && !withCalls ? subscribeCalls(null, dayStartMs(today), (l) => setOwn({ today, list: l.map(c => ({ ...c, ms: toMs(c.startedAt) || 0 })) }), mine) : undefined), [mine, withCalls, today]);
    useEffect(() => {
        if (!money) return undefined;
        let live = true;
        getCachedAdmissions(centre || 'ALL', false, { allSessions: true }).then(a => { if (live) setAdmissions(a || []); }).catch(() => {});
        return () => { live = false; };
    }, [centre, money, today]);

    const rows = useMemo(() => {
        if (!list || !perf) return null;
        const want = String(centre || '').trim().toUpperCase();
        const inCentre = (c) => !want || want === 'ALL' || String(c || '').trim().toUpperCase() === want;
        const report = money ? buildCounsellorReport(admissions, { from: dayStartMs(from), to: dayStartMs(to) + 864e5 - 1 }) : [];
        const m = Object.fromEntries(report.map(r => [r.id, { collected: r.collected, admissions: r.admissions }]));
        return buildBoard({
            people: list.filter(p => inCentre(p.centerId)),
            perf: perf.filter(p => inCentre(p.centerId) && list.some(x => x.uid === p.uid)),
            calls: calls?.key === callsKey ? calls.list || [] : own?.today === today ? own.list : [],
            walkIns: walkIns.filter(w => inCentre(w.centerId || 'UN_COLLEGE')),
            money: m, targets, days, today,
        });
    }, [list, perf, calls, callsKey, own, walkIns, admissions, centre, money, targets, days, from, to, today]);

    return { rows, targets, from, to, days, loading: rows === null };
};
