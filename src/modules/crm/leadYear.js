// Lead-to-session rule (see utils/leadYear.js) bound to the app's closed
// statuses, plus the "Older open leads" switch shared by the board and the
// full list.
import { useState } from 'react';
import * as Y from '../../utils/leadYear';
import { isClosedStatus } from '../../utils/leadOptions';

export const isOlderOpen = (l, year) => Y.isOlderOpen(l, year, isClosedStatus);
export const inLeadYear = (l, year, withOlder = false) => Y.inLeadYear(l, year, withOlder, isClosedStatus);
export const callBackInYear = (l, year, withOlder = false) => Y.callBackInYear(l, year, withOlder, isClosedStatus);

// Kept for the browser tab so the board and the full list agree.
const KEY = 'kap-older-open-leads';
export const useOlderOpen = () => {
    const [on, setOn] = useState(() => { try { return sessionStorage.getItem(KEY) === '1'; } catch { return false; } });
    const set = (v) => { setOn(v); try { sessionStorage.setItem(KEY, v ? '1' : '0'); } catch { /* storage blocked */ } };
    return [on, set];
};
