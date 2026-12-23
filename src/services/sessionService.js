import { db } from '../firebase';
import { collection, doc, setDoc, deleteDoc, onSnapshot, serverTimestamp, getDocs, getDocFromServer, query, orderBy } from 'firebase/firestore';
import { UAParser } from 'ua-parser-js';
import { sessionAction } from '../utils/sessionRule';

// Collection Reference Helper
const getSessionsRef = (userId) => collection(db, 'users', userId, 'sessions');

// One id per browser, shared by its tabs. Kept in memory too, for browsers
// that block storage.
const ID_KEY = 'current_session_id';
const CONFIRMED_KEY = 'session_confirmed'; // "uid:id" once the server had the record
const memory = {};
const read = (key) => { try { return localStorage.getItem(key); } catch { return memory[key] || null; } };
const write = (key, value) => { memory[key] = value; try { localStorage.setItem(key, value); } catch { /* storage blocked */ } };
const remove = (key) => { delete memory[key]; try { localStorage.removeItem(key); } catch { /* storage blocked */ } };

const deviceId = () => {
    if (!read(ID_KEY)) write(ID_KEY, `${Date.now()}_${Math.random().toString(36).slice(2, 11)}`);
    return read(ID_KEY);
};

/** Signed out: the next login starts without the last one's confirmation. */
export const forgetConfirmedSession = () => remove(CONFIRMED_KEY);

/**
 * Saves this browser's sign-in record (shown under My profile > Signed-in devices).
 * @param {string} userId - The user's UID.
 * @returns {Promise<string>} - The Session ID (sessionId).
 */
export const registerSession = async (userId) => {
    const sessionId = deviceId();
    try {
        const { os, browser, device } = new UAParser().getResult();
        const osName = os.name || 'Unknown OS';
        const browserName = browser.name || 'Unknown Browser';

        await setDoc(doc(db, 'users', userId, 'sessions', sessionId), {
            sessionId,
            deviceName: `${osName} ${os.version || ''} - ${browserName}`,
            deviceType: device.type || (osName === 'iOS' || osName === 'Android' ? 'Mobile' : 'Desktop'),
            browser: browserName,
            os: osName,
            createdAt: serverTimestamp(),
            lastActive: serverTimestamp(),
            userAgent: navigator.userAgent
        });
    } catch (error) {
        // Not a reason to block the login: monitorSession saves it later.
        console.error("Error registering session:", error);
    }
    return sessionId;
};

/**
 * Watches this browser's sign-in record and calls back only on a real remote
 * logout (see utils/sessionRule.js). A missing record is saved again.
 * @param {string} userId
 * @param {function} onSessionTerminated - Callback to run when logged out.
 * @returns {function} - Unsubscribe function.
 */
export const monitorSession = (userId, onSessionTerminated) => {
    let stopped = false;
    let stopWatch = () => { };

    const watch = () => {
        const id = deviceId();
        const ref = doc(db, 'users', userId, 'sessions', id);
        const mark = `${userId}:${id}`;
        let confirmed = read(CONFIRMED_KEY) === mark;
        let saving = false;

        const terminate = async () => {
            // Ask the server once more before signing anyone out.
            try { if ((await getDocFromServer(ref)).exists()) return; } catch { return; }
            if (stopped) return;
            stopped = true;
            stopWatch();
            if (read(ID_KEY) === id) remove(ID_KEY);
            if (read(CONFIRMED_KEY) === mark) remove(CONFIRMED_KEY);
            console.warn("Session terminated remotely.");
            onSessionTerminated();
        };

        // Metadata changes are needed to hear "not found" from the server
        // after the same answer came from this browser's own copy.
        stopWatch = onSnapshot(ref, { includeMetadataChanges: true }, (snap) => {
            if (stopped) return;
            const action = sessionAction({
                exists: snap.exists(),
                fromCache: snap.metadata.fromCache,
                pending: snap.metadata.hasPendingWrites,
                confirmed,
                watchedId: id,
                currentId: read(ID_KEY),
            });
            if (action === 'confirm' && !confirmed) { confirmed = true; write(CONFIRMED_KEY, mark); }
            else if (action === 'register' && !saving) { saving = true; registerSession(userId); }
            else if (action === 'rewatch') { stopWatch(); watch(); }
            else if (action === 'logout') terminate();
        }, (error) => {
            console.error("Session monitor error:", error);
        });
    };

    watch();
    return () => { stopped = true; stopWatch(); };
};

/**
 * Fetch all active sessions for a user (to display in Profile).
 * @param {string} userId 
 */
export const fetchActiveSessions = async (userId) => {
    try {
        const q = query(getSessionsRef(userId), orderBy('createdAt', 'desc'));
        const snapshot = await getDocs(q);
        return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    } catch (error) {
        console.error("Error fetching sessions:", error);
        return [];
    }
};

/**
 * Terminate a specific session (Remote Logout).
 * @param {string} userId 
 * @param {string} sessionId 
 */
export const terminateSession = async (userId, sessionId) => {
    try {
        await deleteDoc(doc(db, 'users', userId, 'sessions', sessionId));
        return { success: true };
    } catch (error) {
        console.error("Error terminating session:", error);
        return { success: false, error: error.message };
    }
};
