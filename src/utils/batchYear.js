// Which academic session (Dec-Nov) a batch belongs to, for the year picked in
// the header (Aditya, 19 Dec 2026: on 2026-27 the Batches page still showed
// last session's batches).
//
// Rule: a batch belongs to the session its START DATE falls in (e.g. a batch
// starting 7 Apr 2026 is 2025-26). A batch with no start date falls back to
// the date it was created. A batch with neither is shown in every session, so
// it can never go missing.
import { sessionFor } from './academicYear.js';

const toDate = (v) => {
    if (!v) return null;
    if (v instanceof Date) return isNaN(v) ? null : v;
    if (typeof v.toDate === 'function') return v.toDate();
    if (typeof v.seconds === 'number') return new Date(v.seconds * 1000);
    if (typeof v === 'string') {
        const dmy = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
        const d = dmy ? new Date(+dmy[3], +dmy[2] - 1, +dmy[1]) : new Date(`${v.slice(0, 10)}T00:00:00`);
        return isNaN(d) ? null : d;
    }
    const d = new Date(v);
    return isNaN(d) ? null : d;
};

// '2025-26', or null when the batch has no usable date.
export const batchSession = (b) => {
    const d = toDate(b?.startDate) || toDate(b?.createdAt);
    return d ? sessionFor(d).key : null;
};

// true when the batch should show for the picked session ('ALL' shows all).
export const inBatchYear = (b, session) => {
    if (!session || session === 'ALL') return true;
    const s = batchSession(b);
    return s === null || s === session;
};
