// Which academic session (Dec-Nov) an enquiry belongs to, for the year
// picked in the header (Aditya, 16 Dec 2026: the 2026-27 board showed last
// session's enquiries).
//
// Rule: an enquiry belongs to the session it was CREATED in. Nothing else
// moves it (a call, a reassignment or a status change does not), so the
// numbers for a year never change after the year ends.
//
// Older enquiries that are still open (not joined, not closed) are hidden
// from the current session unless "Older open leads" is switched on. Their
// call-backs are the exception: a call-back dated inside the current session
// was set by someone this session, so it still shows in "Call back today".
// Pure functions (no React, no Firestore) so they can be unit tested.
import { sessionFor, getSessionStart } from './academicYear.js';

const toMs = (v) => {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return v;
    if (v instanceof Date) return isNaN(v) ? null : v.getTime();
    if (typeof v.toMillis === 'function') return v.toMillis();
    if (typeof v.seconds === 'number') return v.seconds * 1000;
    const t = new Date(v).getTime();
    return isNaN(t) ? null : t;
};
const createdAtMs = (l) => toMs(l?.createdAt) ?? toMs(l?.enrollmentDate);
const ymd = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const startOf = (key) => { const st = getSessionStart(); return new Date(Number(String(key).slice(0, 4)), st.month - 1, st.day).getTime(); };
const WON = ['CONVERTED', 'TOKEN_PAID', 'UNDER_VERIFICATION', 'ADMISSION_TAKEN'];

// Created inside the picked session. 'ALL' takes everything; an enquiry with
// no created date is counted in the current session so it is never lost.
export const createdInYear = (l, year, now = Date.now()) => {
    if (!year || year === 'ALL') return true;
    const ms = createdAtMs(l);
    return sessionFor(new Date(ms ?? now)).key === year;
};

// Made before the current session and still open.
export const isOlderOpen = (l, year, isClosed = () => false, now = Date.now()) => {
    if (!year || year !== sessionFor(new Date(now)).key) return false;
    const ms = createdAtMs(l);
    return ms != null && ms < startOf(year) && !l.admissionId && !WON.includes(l.status) && !isClosed(l.status);
};

export const inLeadYear = (l, year, withOlder = false, isClosed, now) =>
    createdInYear(l, year, now) || (withOlder && isOlderOpen(l, year, isClosed, now));

// "Call back today": the year's enquiries, plus older open ones whose
// call-back date falls inside the current session.
export const callBackInYear = (l, year, withOlder = false, isClosed, now) => {
    if (inLeadYear(l, year, withOlder, isClosed, now)) return true;
    if (!l.nextFollowUp || !isOlderOpen(l, year, isClosed, now)) return false;
    return String(l.nextFollowUp).slice(0, 10) >= ymd(startOf(year));
};
