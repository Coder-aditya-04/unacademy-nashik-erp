// Live leaderboard data for a period: everyone's talk time, calls, parents
// counselled and (for counsellors) admissions and money collected.
import { useEffect, useMemo, useState } from 'react';
import { fetchCallers, subscribeBoardCalls, subscribePerf, subscribeTargets, subscribeWalkIns } from '../../services/perfService';
import { getCachedAdmissions } from '../../services/cacheService';
import { buildCounsellorReport } from '../../utils/counsellorReport';
import { DEFAULT_TARGETS, buildBoard, periodDays, ymdLocal } from '../../utils/targets';

let peopleCache = null; // { at, list }
const people = async () => {
    // Short, so a counsellor a Manager just added shows up within a couple of minutes.
    if (peopleCache && Date.now() - peopleCache.at < 2 * 60000) return peopleCache.list;
    const list = await fetchCallers().catch((e) => { console.error('callers', e); return []; });
    peopleCache = { at: Date.now(), list };
    return list;
};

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
export const useBoard = ({ period = 'TODAY', centre = 'ALL', money = true, withCalls = false } = {}) => {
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
    useEffect(() => { let live = true; people().then(l => { if (live) setList(l); }); return () => { live = false; }; }, []);
    useEffect(() => subscribePerf(from, to, setPerf), [from, to]);
    useEffect(() => subscribeWalkIns(from, to, setWalkIns), [from, to]);
    // Kept with the period it is for, so a switch of period never mixes in another period's calls.
    const callsKey = `${from}:${to}:${centre}`;
    useEffect(() => (withCalls ? subscribeBoardCalls(from, to, centre || 'ALL', (list) => setCalls({ key: callsKey, list })) : undefined), [from, to, centre, withCalls, callsKey]);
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
            calls: calls?.key === callsKey ? calls.list || [] : [],
            walkIns: walkIns.filter(w => inCentre(w.centerId || 'UN_COLLEGE')),
            money: m, targets, days, today,
        });
    }, [list, perf, calls, callsKey, walkIns, admissions, centre, money, targets, days, from, to, today]);

    return { rows, targets, from, to, days, loading: rows === null };
};
