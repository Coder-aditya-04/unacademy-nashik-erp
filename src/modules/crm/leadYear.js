// Lead-to-session rule (see utils/leadYear.js) bound to the app's closed
// statuses, plus the "Older open leads" switch shared by the board and the
// full list.
import * as Y from '../../utils/leadYear';
import { isClosedStatus } from '../../utils/leadOptions';

export const isOlderOpen = (l, year) => Y.isOlderOpen(l, year, isClosedStatus);
export const inLeadYear = (l, year, withOlder = false) => Y.inLeadYear(l, year, withOlder, isClosedStatus);
export const callBackInYear = (l, year, withOlder = false) => Y.callBackInYear(l, year, withOlder, isClosedStatus);

// The session before a key, e.g. '2026-27' -> '2025-26'. The "Show older
// open leads" switch was removed (Aditya, 20 Dec 2026: nobody sees last
// session's enquiries while the current year is picked; pick that year).
export const prevSessionKey = (key) => {
    const y = Number(String(key || '').slice(0, 4));
    return y ? `${y - 1}-${String(y).slice(-2)}` : '';
};
