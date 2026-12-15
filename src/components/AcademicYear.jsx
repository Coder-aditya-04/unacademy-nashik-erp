import React, { createContext, useContext, useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { CalendarRange } from 'lucide-react';
import { db } from '../firebase';
import { setSessionFilter } from '../services/cacheService';
import { currentSessionKey, sessionFor, setSessionStart } from '../utils/academicYear';
import { Ico, ic } from './Ico';

// Academic session picked in the header. Director, Manager, Accountant and Counsellor
// see the current session by default and can switch; other roles see every
// session (their screens are about their own students and dues).
const YearCtx = createContext({ session: 'ALL', setSession: () => {}, canPick: false });

// Every staff page mounts its own layout, so the choice is kept here to
// survive page changes within the tab.
let lastPicked = null;

// startAll: counsellors start on "All sessions" (their students span years)
// and can narrow it down.
export const AcademicYearProvider = ({ canPick, startAll = false, children }) => {
    const [session, setSessionState] = useState(canPick ? (lastPicked || (startAll ? 'ALL' : currentSessionKey())) : 'ALL');
    const setSession = (key) => { lastPicked = key; setSessionState(key); };

    // Start date can be changed by the Director in settings/academic_year.
    useEffect(() => {
        let live = true;
        getDoc(doc(db, 'settings', 'academic_year'))
            .then(snap => { if (live && snap.exists()) { setSessionStart(snap.data()); if (canPick && !lastPicked && !startAll) setSessionState(currentSessionKey()); } })
            .catch(() => { /* not readable yet: keep the 1 December default */ });
        return () => { live = false; };
    }, [canPick, startAll]);

    useEffect(() => { setSessionFilter(session); }, [session]);

    return <YearCtx.Provider value={{ session, setSession, canPick }}>{ic(children)}</YearCtx.Provider>;
};

// The ERP started in December 2025, so 2025-26 is the first session with
// students (Aditya, 15 Dec 2026). List from the current session back to it,
// plus "All sessions".
const FIRST_SESSION_START_YEAR = 2025;
const recentSessions = () => {
    const now = sessionFor(new Date());
    const out = [];
    for (let y = now.startYear; y >= Math.min(FIRST_SESSION_START_YEAR, now.startYear); y--) out.push(`${y}-${String(y + now.endYear - now.startYear).slice(-2)}`);
    return out;
};

export const AcademicYearPicker = ({ className = '' }) => {
    const { session, setSession, canPick } = useContext(YearCtx);
    if (!canPick) return null;
    const current = currentSessionKey();
    return (
        <label className={`flex items-center gap-1 rounded-full pl-3 pr-1 h-[42px] text-[13px] font-semibold ${className}`} style={{ background: 'var(--panel, #fff)', boxShadow: '0 0 0 1px var(--line, #ECE6DA)', color: 'var(--ink, #1D2A22)' }} title="Academic year (December to November)">
            <span aria-hidden="true"><Ico e="📆" /></span>
            <span className="sr-only">Academic year</span>
            <select value={session} onChange={e => setSession(e.target.value)} className="bg-transparent border-none cursor-pointer py-1 px-1 outline-none">
                {recentSessions().map(k => <option key={k} value={k}>{ic(k)}{ic(k === current ? ' (current)' : '')}</option>)}
                <option value="ALL">All sessions</option>
            </select>
        </label>
    );
};

// The session picked in the header ('ALL' or e.g. '2026-27').
// eslint-disable-next-line react-refresh/only-export-components
export const useAcademicYear = () => useContext(YearCtx);
