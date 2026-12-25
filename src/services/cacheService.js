import { centreIds, scopedCentre } from './scope';
// src/services/cacheService.js
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { admissionSession } from '../utils/academicYear';
import { rowReader } from './liveRows';

// Firestore bills one read per record each time a whole list is fetched
// (getDocs) or a listener is opened from scratch, but an open listener only
// pays for the records that change. So (Firebase bill, 16 Dec 2026):
// - each list (admissions / leads, per centre) has ONE shared listener;
// - it stays open a little while after the last page lets go, so moving
//   between pages does not download the list again;
// - one-off fetches (getCachedAdmissions / getCachedLeads) borrow that
//   listener instead of calling getDocs, and keep it open for a while.
const KEEP_OPEN_MS = 2 * 60 * 1000;   // after the last page closes
const HOLD_MS = 15 * 60 * 1000;       // after the last one-off fetch
const WAIT_MS = 20 * 1000;            // longest wait for the server's answer

let admissionsListeners = {}; // centerId -> { unsubscribe, callbacks: Map(callback -> allSessions), lastData, meta, closeTimer }
let leadsListeners = {}; // centerFilter -> { unsubscribe, callbacks: Map(callback -> true), lastData, meta, closeTimer }
let holds = {}; // 'adm:ALL' / 'leads:UN_COLLEGE' -> { stop, timer }

// Academic-session filter chosen in the header (AcademicYearProvider).
// 'ALL' shows every session. Screens that must see every session whatever
// is picked (Recovery Desk) pass { allSessions: true }.
let sessionFilter = 'ALL';
const forSession = (data, allSessions) =>
    (allSessions || sessionFilter === 'ALL' || !data) ? data : data.filter(a => admissionSession(a) === sessionFilter);

export const getSessionFilter = () => sessionFilter;
export const setSessionFilter = (key) => {
    const next = key || 'ALL';
    if (next === sessionFilter) return;
    sessionFilter = next;
    Object.values(admissionsListeners).forEach(l => {
        if (!l.lastData) return;
        l.callbacks.forEach((allSessions, cb) => { try { cb(forSession(l.lastData, allSessions), l.meta); } catch (err) { console.error(err); } });
    });
};

// A new login in the same tab must not see the last login's lists. Firestore
// keeps a copy of every record this browser has read, and a listener first
// answers from that copy: a College Road login leaves College Road records
// behind, so the Accounts Full ledger showed only College Road (16 Dec 2026).
// Drop every listener and cache whenever the signed-in user changes.
let cacheUid;
export const resetForUser = (uid) => {
    const next = uid || null;
    if (cacheUid === next) return;
    cacheUid = next;
    Object.values(holds).forEach(h => clearTimeout(h.timer));
    holds = {};
    [admissionsListeners, leadsListeners].forEach(set => Object.values(set).forEach(l => {
        clearTimeout(l.closeTimer);
        try { l.unsubscribe?.(); } catch { /* already closed */ }
    }));
    admissionsListeners = {};
    leadsListeners = {};
    Object.values(shared).forEach(e => { clearTimeout(e.closeTimer); try { e.stop?.(); } catch { /* already closed */ } });
    shared = {};
    delete window.admissionsAllRaw;
    delete window.admissionsLastFetch;
};

const sortNewestFirst = (list) => list.sort((a, b) => {
    const timeA = a.createdAt?.seconds || (a.createdAt ? new Date(a.createdAt).getTime() / 1000 : 0);
    const timeB = b.createdAt?.seconds || (b.createdAt ? new Date(b.createdAt).getTime() / 1000 : 0);
    return timeB - timeA;
});

// One shared listener per key. `set` is admissionsListeners or leadsListeners
// (passed as a getter, since resetForUser swaps the objects).
const openShared = ({ getSet, key, makeQuery, label, sort, onServerData, deliver }) => {
    const set = getSet();
    let entry = set[key];
    if (!entry) entry = set[key] = { callbacks: new Map(), unsubscribe: null, lastData: null, meta: null, closeTimer: null };
    clearTimeout(entry.closeTimer);
    entry.closeTimer = null;
    if (entry.unsubscribe) return entry;

    const listener = entry;
    const readRows = rowReader({ includeMetadataChanges: true });
    // includeMetadataChanges: also hear when the server confirms a list the
    // browser's copy already showed, so pages can tell a full server answer
    // (fromCache false) from a partial local copy. Metadata changes cost no reads.
    listener.unsubscribe = onSnapshot(makeQuery(), { includeMetadataChanges: true }, (snapshot) => {
        if (getSet()[key] !== listener) return;
        const fromCache = snapshot.metadata.fromCache;
        const allData = readRows(snapshot); // before the early return: it must see every snapshot
        const changed = !listener.lastData || snapshot.docChanges().length > 0 || listener.meta?.fromCache !== fromCache || listener.meta?.error;
        // A server acknowledging our own write changes nothing on screen.
        if (!changed) return;
        if (sort) sort(allData);
        listener.lastData = allData;
        listener.meta = { fromCache, at: new Date() };
        if (!fromCache) onServerData?.(allData);
        listener.callbacks.forEach((opt, cb) => {
            try { deliver(cb, allData, opt, listener.meta); } catch (err) { console.error(err); }
        });
    }, (error) => {
        console.error(`Error in ${label} subscription for ${key}:`, error);
        // The listener is dead. Tell the pages (their numbers came only from
        // the browser's copy) and forget it, so the next page asks again.
        listener.unsubscribe = null;
        listener.meta = { ...(listener.meta || {}), error: error?.code || 'error' };
        listener.callbacks.forEach((opt, cb) => {
            try { deliver(cb, listener.lastData || [], opt, listener.meta); } catch (err) { console.error(err); }
        });
        if (getSet()[key] === listener) delete getSet()[key];
    });
    return entry;
};

const leaveShared = (getSet, key, entry, callback) => {
    entry.callbacks.delete(callback);
    if (entry.callbacks.size > 0 || entry.closeTimer) return;
    // Keep the list open a little: the next page usually wants it too.
    entry.closeTimer = setTimeout(() => {
        entry.closeTimer = null;
        if (entry.callbacks.size > 0) return;
        try { entry.unsubscribe?.(); } catch { /* already closed */ }
        entry.unsubscribe = null;
        if (getSet()[key] === entry) delete getSet()[key];
    }, KEEP_OPEN_MS);
};

// Resolves with the list once the server has answered (not just the
// browser's copy), and keeps the listener open for HOLD_MS.
const fromServer = (holdKey, subscribe, current) => {
    const h = holds[holdKey];
    if (h && current()?.unsubscribe) {
        clearTimeout(h.timer);
    } else {
        // No hold yet, or its listener died: open (or join) a live one.
        if (h) { clearTimeout(h.timer); h.stop?.(); }
        holds[holdKey] = { stop: subscribe(() => {}), timer: null };
    }
    const mine = holds[holdKey];
    mine.timer = setTimeout(() => { if (holds[holdKey] === mine) { delete holds[holdKey]; mine.stop?.(); } }, HOLD_MS);

    const now = current();
    if (now?.lastData && now.meta && !now.meta.fromCache && !now.meta.error && now.unsubscribe) return Promise.resolve(now.lastData);
    return new Promise((resolve, reject) => {
        let stop = null;
        let done = false;
        const finish = (fn, v) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            setTimeout(() => stop?.(), 0);
            fn(v);
        };
        const timer = setTimeout(() => finish(reject, new Error('Timed out waiting for the server')), WAIT_MS);
        stop = subscribe((data, meta) => {
            if (meta?.error) finish(reject, new Error(meta.error));
            else if (meta && !meta.fromCache) finish(resolve, data);
        });
        if (done) setTimeout(() => stop?.(), 0);
    });
};

/**
 * Subscribes to real-time updates for the admissions collection.
 * @param {string} centerId - Center ID ('ALL' or specific center ID)
 * @param {function} callback - Callback function with fresh data
 * @returns {function} Unsubscribe function
 */
export const subscribeAdmissions = (centerIdIn = 'ALL', callback, { allSessions = false } = {}) => {
    const centerId = scopedCentre(centerIdIn);
    const getSet = () => admissionsListeners;
    const entry = openShared({
        getSet,
        key: centerId,
        label: 'admissions',
        makeQuery: () => {
            const ref = collection(db, "admissions");
            return centerId && centerId !== 'ALL' ? query(ref, where("centerId", "in", centreIds(centerId))) : query(ref);
        },
        sort: sortNewestFirst,
        onServerData: (allData) => {
            if (centerId === 'ALL') {
                window.admissionsAllRaw = allData;
                window.admissionsLastFetch = Date.now();
            }
        },
        deliver: (cb, data, all, meta) => cb(forSession(data, all), meta),
    });
    entry.callbacks.set(callback, allSessions);
    if (entry.lastData) callback(forSession(entry.lastData, allSessions), entry.meta);
    return () => leaveShared(getSet, centerId, entry, callback);
};

/**
 * Admissions for a centre, as the server has them. Borrows the shared
 * listener (no extra reads when it is already open).
 * @param {string} centerId - Center ID ('ALL' or specific center ID)
 * @param {boolean} forceRefresh - Kept for old callers; an open listener is always current.
 */
export const getCachedAdmissions = async (centerIdIn = 'ALL', forceRefresh = false, { allSessions = false } = {}) => {
    void forceRefresh;
    const centerId = scopedCentre(centerIdIn);
    const data = await fromServer(`adm:${centerId}`,
        (cb) => subscribeAdmissions(centerId, cb, { allSessions: true }),
        () => admissionsListeners[centerId]);
    return forSession(data, allSessions);
};

/**
 * Kept for old callers. Open listeners already include every saved change,
 * so there is nothing to throw away.
 */
export const clearAdmissionsCache = () => {};

/**
 * Subscribes to real-time updates for the leads collection.
 * @param {string} centerFilter - Center filter ('ALL' or specific center ID)
 * @param {function} callback - Callback function with fresh data
 * @returns {function} Unsubscribe function
 */
export const subscribeLeads = (centerIn = 'ALL', callback) => {
    const centerFilter = scopedCentre(centerIn);
    const getSet = () => leadsListeners;
    const entry = openShared({
        getSet,
        key: centerFilter,
        label: 'leads',
        makeQuery: () => {
            const ref = collection(db, "leads");
            return centerFilter !== 'ALL' ? query(ref, where("centerId", "in", centreIds(centerFilter))) : query(ref);
        },
        deliver: (cb, data, _opt, meta) => cb(data, meta),
    });
    entry.callbacks.set(callback, true);
    if (entry.lastData) callback(entry.lastData, entry.meta);
    return () => leaveShared(getSet, centerFilter, entry, callback);
};

/**
 * Leads for a centre, as the server has them. Borrows the shared listener.
 * @param {string} centerFilter - Center filter ('ALL' or specific center ID)
 * @param {boolean} forceRefresh - Kept for old callers.
 */
export const getCachedLeads = async (centerIn = 'ALL', forceRefresh = false) => {
    void forceRefresh;
    const centerFilter = scopedCentre(centerIn);
    return fromServer(`leads:${centerFilter}`,
        (cb) => subscribeLeads(centerFilter, cb),
        () => leadsListeners[centerFilter]);
};

/**
 * Kept for old callers (see clearAdmissionsCache).
 */
export const clearLeadsCache = () => {};

// Any other live list several pages want (a BDE's own leads, a counsellor's
// leads): one listener per key, shared by every page that asks, kept open
// KEEP_OPEN_MS after the last page lets go. Moving between pages then costs
// no reads (Firebase bill, 21 Dec 2026: each page opened its own copy).
// open(emit, fail) starts the listener and returns its stop function. Call
// fail() when the listener dies, so the next page to ask opens a new one.
// keepOpenMs: how long it stays open after the last page lets go.
let shared = {}; // key -> { stop, cbs: Set, last, closeTimer }
export const shareLive = (key, open, callback, { keepOpenMs = KEEP_OPEN_MS } = {}) => {
    let e = shared[key];
    if (!e) {
        e = shared[key] = { stop: null, cbs: new Set(), last: undefined, closeTimer: null };
        const entry = e;
        entry.stop = open((data) => {
            if (shared[key] !== entry) return;
            entry.last = data;
            entry.cbs.forEach(cb => { try { cb(data); } catch (err) { console.error(err); } });
        }, () => { if (shared[key] === entry) { clearTimeout(entry.closeTimer); delete shared[key]; } });
    }
    clearTimeout(e.closeTimer);
    e.closeTimer = null;
    e.cbs.add(callback);
    if (e.last !== undefined) callback(e.last);
    const entry = e;
    return () => {
        entry.cbs.delete(callback);
        if (entry.cbs.size > 0 || entry.closeTimer) return;
        entry.closeTimer = setTimeout(() => {
            entry.closeTimer = null;
            if (entry.cbs.size > 0) return;
            try { entry.stop?.(); } catch { /* already closed */ }
            if (shared[key] === entry) delete shared[key];
        }, keepOpenMs);
    };
};
