import { centreIds, scopedCentre } from './scope';
// src/services/cacheService.js
import { collection, query, getDocs, where, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { admissionSession } from '../utils/academicYear';

const CACHE_TTL = 15 * 1000; // 15 seconds cache TTL for fast initial load and fresh navigation

let admissionsCache = {}; // centerId -> { data, lastFetch }
let leadsCache = {}; // centerFilter -> { data, lastFetch }

let admissionsListeners = {}; // centerId -> { unsubscribe, callbacks: Map(callback -> allSessions), lastData }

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
        l.callbacks.forEach((allSessions, cb) => { try { cb(forSession(l.lastData, allSessions)); } catch (err) { console.error(err); } });
    });
};
let leadsListeners = {}; // centerFilter -> { unsubscribe, callbacks: Set, lastData }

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
    [admissionsListeners, leadsListeners].forEach(set => Object.values(set).forEach(l => { try { l.unsubscribe?.(); } catch { /* already closed */ } }));
    admissionsListeners = {};
    leadsListeners = {};
    admissionsCache = {};
    leadsCache = {};
    delete window.admissionsAllRaw;
    delete window.admissionsLastFetch;
};

// Helper to serialize Firestore data to handle Timestamps properly

// Helper to deserialize Firestore data and reconstruct Timestamp-like objects

/**
 * Subscribes to real-time updates for the admissions collection.
 * @param {string} centerId - Center ID ('ALL' or specific center ID)
 * @param {function} callback - Callback function with fresh data
 * @returns {function} Unsubscribe function
 */
export const subscribeAdmissions = (centerIdIn = 'ALL', callback, { allSessions = false } = {}) => {
    const centerId = scopedCentre(centerIdIn);
    if (!admissionsListeners[centerId]) {
        admissionsListeners[centerId] = {
            callbacks: new Map(),
            unsubscribe: null,
            lastData: null
        };
    }
    
    const entry = admissionsListeners[centerId];
    entry.callbacks.set(callback, allSessions);
    
    if (admissionsListeners[centerId].lastData) {
        callback(forSession(admissionsListeners[centerId].lastData, allSessions), admissionsListeners[centerId].meta);
    }
    
    if (!admissionsListeners[centerId].unsubscribe) {
        const transactionsRef = collection(db, "admissions");
        let q;
        if (centerId && centerId !== 'ALL') {
            q = query(transactionsRef, where("centerId", "in", centreIds(centerId)));
        } else {
            q = query(transactionsRef);
        }
        
        const listener = admissionsListeners[centerId];
        // includeMetadataChanges: also hear when the server confirms a list
        // the browser's copy already showed, so pages can tell a full server
        // answer (fromCache false) from a partial local copy.
        listener.unsubscribe = onSnapshot(q, { includeMetadataChanges: true }, (snapshot) => {
            if (admissionsListeners[centerId] !== listener) return;
            const allData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
            
            allData.sort((a, b) => {
                const timeA = a.createdAt?.seconds || (a.createdAt ? new Date(a.createdAt).getTime() / 1000 : 0);
                const timeB = b.createdAt?.seconds || (b.createdAt ? new Date(b.createdAt).getTime() / 1000 : 0);
                return timeB - timeA;
            });
            
            listener.lastData = allData;
            listener.meta = { fromCache: snapshot.metadata.fromCache, at: new Date() };
            // Only a server answer is complete enough to serve as a cache.
            if (!snapshot.metadata.fromCache) admissionsCache[centerId] = { data: allData, lastFetch: Date.now() };
            
            if (centerId === 'ALL' && !snapshot.metadata.fromCache) {
                window.admissionsAllRaw = allData;
                window.admissionsLastFetch = Date.now();
            }
            
            listener.callbacks.forEach((all, cb) => {
                try { cb(forSession(allData, all), listener.meta); } catch (err) { console.error(err); }
            });
        }, (error) => {
            console.error(`Error in admissions subscription for ${centerId}:`, error);
            // The listener is dead. Tell the pages (their numbers came only from
            // the browser's copy) and forget it, so the next page asks again.
            listener.meta = { ...(listener.meta || {}), error: error?.code || 'error' };
            listener.callbacks.forEach((all, cb) => {
                try { cb(forSession(listener.lastData || [], all), listener.meta); } catch (err) { console.error(err); }
            });
            if (admissionsListeners[centerId] === listener) delete admissionsListeners[centerId];
        });
    }
    
    return () => {
        const listener = entry;
        if (listener) {
            listener.callbacks.delete(callback);
            if (listener.callbacks.size === 0) {
                if (listener.unsubscribe) listener.unsubscribe();
                if (admissionsListeners[centerId] === listener) delete admissionsListeners[centerId];
            }
        }
    };
};

/**
 * Retrieves admissions collection, utilizing client-side caching.
 * @param {string} centerId - Center ID ('ALL' or specific center ID)
 * @param {boolean} forceRefresh - If true, bypasses the cache and queries Firestore directly.
 */
export const getCachedAdmissions = async (centerId = 'ALL', forceRefresh = false, { allSessions = false } = {}) =>
    forSession(await fetchAdmissions(scopedCentre(centerId), forceRefresh), allSessions);

const fetchAdmissions = async (centerId = 'ALL', forceRefresh = false) => {
    // If there is active subscription data, serve it instantly
    if (!forceRefresh && admissionsListeners[centerId]?.lastData) {
        return admissionsListeners[centerId].lastData;
    }

    const now = Date.now();
    
    // 1. Check in-memory cache
    if (!forceRefresh && admissionsCache[centerId] && (now - admissionsCache[centerId].lastFetch < CACHE_TTL)) {
        console.log(`⚡ [CacheService] admissionsCache (${centerId}) served from in-memory`);
        return admissionsCache[centerId].data;
    }
    
    // 2. Fetch fresh from Firestore
    console.log(`🔥 [CacheService] Fetching admissions (${centerId}) fresh from Firestore...`);
    const transactionsRef = collection(db, "admissions");
    let q;
    if (centerId && centerId !== 'ALL') {
        q = query(transactionsRef, where("centerId", "in", centreIds(centerId)));
    } else {
        q = query(transactionsRef);
    }
    
    const querySnapshot = await getDocs(q);
    const allData = querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    
    // Sort client-side by createdAt desc to avoid requiring composite indexes
    allData.sort((a, b) => {
        const timeA = a.createdAt?.seconds || (a.createdAt ? new Date(a.createdAt).getTime() / 1000 : 0);
        const timeB = b.createdAt?.seconds || (b.createdAt ? new Date(b.createdAt).getTime() / 1000 : 0);
        return timeB - timeA;
    });
    
    // Update caches
    admissionsCache[centerId] = { data: allData, lastFetch: now };
    
    // Keep window-level cache updated
    if (centerId === 'ALL') {
        window.admissionsAllRaw = allData;
        window.admissionsLastFetch = now;
    }
    
    return allData;
};

/**
 * Clears the admissions cache.
 * @param {string} centerId - Center ID to clear, or 'ALL' to clear all admissions cache.
 */
export const clearAdmissionsCache = (centerId = 'ALL') => {
    console.log(`🗑️ [CacheService] Clearing admissions cache for: ${centerId}`);
    if (centerId === 'ALL') {
        admissionsCache = {};
        try {
            const keysToRemove = [];
            for (let i = 0; i < sessionStorage.length; i++) {
                const key = sessionStorage.key(i);
                if (key && key.startsWith('admissions_cache_')) {
                    keysToRemove.push(key);
                }
            }
            keysToRemove.forEach(key => sessionStorage.removeItem(key));
        } catch (e) {}
        window.admissionsAllRaw = null;
        window.admissionsLastFetch = 0;
    } else {
        delete admissionsCache[centerId];
        try {
            sessionStorage.removeItem(`admissions_cache_${centerId}`);
            sessionStorage.removeItem(`admissions_cache_${centerId}_time`);
        } catch (e) {}
        
        // Also clear 'ALL' cache since a write in one center changes the 'ALL' list
        delete admissionsCache['ALL'];
        try {
            sessionStorage.removeItem(`admissions_cache_ALL`);
            sessionStorage.removeItem(`admissions_cache_ALL_time`);
        } catch (e) {}
        window.admissionsAllRaw = null;
        window.admissionsLastFetch = 0;
    }
};

/**
 * Subscribes to real-time updates for the leads collection.
 * @param {string} centerFilter - Center filter ('ALL' or specific center ID)
 * @param {function} callback - Callback function with fresh data
 * @returns {function} Unsubscribe function
 */
export const subscribeLeads = (centerIn = 'ALL', callback) => {
    const centerFilter = scopedCentre(centerIn);
    if (!leadsListeners[centerFilter]) {
        leadsListeners[centerFilter] = {
            callbacks: new Set(),
            unsubscribe: null,
            lastData: null
        };
    }
    
    leadsListeners[centerFilter].callbacks.add(callback);
    
    if (leadsListeners[centerFilter].lastData) {
        callback(leadsListeners[centerFilter].lastData);
    }
    
    if (!leadsListeners[centerFilter].unsubscribe) {
        const leadsRef = collection(db, "leads");
        let q;
        if (centerFilter !== 'ALL') {
            q = query(leadsRef, where("centerId", "in", centreIds(centerFilter)));
        } else {
            q = query(leadsRef);
        }
        
        leadsListeners[centerFilter].unsubscribe = onSnapshot(q, (snapshot) => {
            const allData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
            
            leadsListeners[centerFilter].lastData = allData;
            leadsCache[centerFilter] = { data: allData, lastFetch: Date.now() };
            
            const cacheKey = `leads_cache_${centerFilter}`;
            window[cacheKey] = allData;
            window[`${cacheKey}_time`] = Date.now();
            
            leadsListeners[centerFilter].callbacks.forEach(cb => {
                try { cb(allData); } catch (err) { console.error(err); }
            });
        }, (error) => {
            console.error(`Error in leads subscription for ${centerFilter}:`, error);
            // Forget the dead listener so the next page asks the server again.
            const dead = leadsListeners[centerFilter];
            if (dead) { dead.unsubscribe = null; delete leadsListeners[centerFilter]; }
        });
    }
    
    return () => {
        const listener = leadsListeners[centerFilter];
        if (listener) {
            listener.callbacks.delete(callback);
            if (listener.callbacks.size === 0) {
                if (listener.unsubscribe) listener.unsubscribe();
                delete leadsListeners[centerFilter];
            }
        }
    };
};

/**
 * Retrieves leads collection, utilizing client-side caching.
 * @param {string} centerFilter - Center filter ('ALL' or specific center ID)
 * @param {boolean} forceRefresh - If true, bypasses the cache and queries Firestore directly.
 */
export const getCachedLeads = async (centerIn = 'ALL', forceRefresh = false) => {
    const centerFilter = scopedCentre(centerIn);
    // If there is active subscription data, serve it instantly
    if (!forceRefresh && leadsListeners[centerFilter]?.lastData) {
        return leadsListeners[centerFilter].lastData;
    }

    const now = Date.now();
    const cacheKey = `leads_cache_${centerFilter}`;
    const cacheTimeKey = `${cacheKey}_time`;
    
    // 1. Check in-memory cache
    if (!forceRefresh && leadsCache[centerFilter] && (now - leadsCache[centerFilter].lastFetch < CACHE_TTL)) {
        console.log(`⚡ [CacheService] ${cacheKey} served from in-memory`);
        return leadsCache[centerFilter].data;
    }
    
    // 2. Fetch fresh from Firestore
    console.log(`🔥 [CacheService] Fetching leads (${centerFilter}) fresh from Firestore...`);
    const leadsRef = collection(db, "leads");
    let q;
    
    if (centerFilter !== 'ALL') {
        q = query(leadsRef, where("centerId", "in", centreIds(centerFilter)));
    } else {
        q = query(leadsRef);
    }
    
    const snapshot = await getDocs(q);
    const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    
    // Update caches
    leadsCache[centerFilter] = { data, lastFetch: now };
    
    // Keep window-level cache updated
    window[cacheKey] = data;
    window[cacheTimeKey] = now;
    
    return data;
};

/**
 * Clears the leads cache.
 * @param {string} centerFilter - Center filter to clear, or 'ALL' to clear all leads cache.
 */
export const clearLeadsCache = (centerFilter = 'ALL') => {
    console.log(`🗑️ [CacheService] Clearing leads cache for: ${centerFilter}`);
    if (centerFilter === 'ALL') {
        leadsCache = {};
        // Clear all sessionStorage keys starting with leads_cache_
        try {
            const keysToRemove = [];
            for (let i = 0; i < sessionStorage.length; i++) {
                const key = sessionStorage.key(i);
                if (key && key.startsWith('leads_cache_')) {
                    keysToRemove.push(key);
                }
            }
            keysToRemove.forEach(key => sessionStorage.removeItem(key));
        } catch (e) {}
        
        // Clear window variables
        Object.keys(window).forEach(key => {
            if (key.startsWith('leads_cache_')) {
                window[key] = null;
            }
        });
    } else {
        delete leadsCache[centerFilter];
        try {
            sessionStorage.removeItem(`leads_cache_${centerFilter}`);
            sessionStorage.removeItem(`leads_cache_${centerFilter}_time`);
        } catch (e) {}
        window[`leads_cache_${centerFilter}`] = null;
        window[`leads_cache_${centerFilter}_time`] = null;
    }
};
