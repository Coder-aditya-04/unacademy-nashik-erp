// Calling from the ERP Android app (Capacitor). In a normal browser these
// fall back to a tel: link and an estimated talk time.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { ref, uploadString, uploadBytes, getDownloadURL } from 'firebase/storage';
import { doc, updateDoc } from 'firebase/firestore';
import { db, storage } from '../firebase';

const KapPhone = registerPlugin('KapPhone');
export const inApp = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

const tenDigits = (n) => String(n || '').replace(/\D/g, '').slice(-10);

export const ensurePermissions = async () => {
    if (!inApp()) return { call: false, callLog: false, audio: false };
    const p = await KapPhone.permissions();
    if (p.call && p.callLog && p.audio && p.phoneState !== false) return p;
    return KapPhone.requestAll();
};

// The app watches the call and comes back when it ends (7 Dec 2026).
// cb({ at }) runs on hang-up; returns an unsubscribe function.
export const onCallEnded = (cb) => {
    if (!inApp()) return () => {};
    const h = KapPhone.addListener('callEnded', cb);
    return () => { Promise.resolve(h).then(x => x?.remove?.()).catch(() => {}); };
};
// "Display over other apps" lets the app open itself after a call.
export const canComeBack = async () => (inApp() ? KapPhone.permissions().then(p => p.overlay !== false).catch(() => true) : true);
export const openComeBackSettings = () => (inApp() ? KapPhone.openOverlaySettings().catch(() => {}) : Promise.resolve());

// Places the call. Returns { startedAt, native }.
export const dial = async (number) => {
    const startedAt = Date.now();
    if (inApp()) {
        await ensurePermissions().catch(() => {});
        await KapPhone.dial({ number: `+91${tenDigits(number)}` });
        return { startedAt, native: true };
    }
    window.location.href = `tel:+91${tenDigits(number)}`;
    return { startedAt, native: false };
};

// Real talk time from the phone's call log, or null.
export const talkTimeFromLog = async (number, since) => {
    if (!inApp()) return null;
    try {
        const r = await KapPhone.lastCall({ number: tenDigits(number), since });
        return r.found ? { talkSeconds: Number(r.talkSeconds) || 0, at: r.at, type: r.type } : { talkSeconds: 0, at: null, type: 'NOT_FOUND' };
    } catch (e) {
        console.warn('call log', e);
        return null;
    }
};

const MIME = { m4a: 'audio/mp4', mp3: 'audio/mpeg', amr: 'audio/amr', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg', '3gp': 'audio/3gpp', awb: 'audio/amr-wb' };

const wait = (ms) => new Promise(r => setTimeout(r, ms));
const extOf = (name, type = '') => {
    const e = String(name || '').split('.').pop().toLowerCase();
    if (MIME[e]) return e;
    return Object.keys(MIME).find(k => MIME[k] === type) || 'm4a';
};

const saveRecording = async ({ callId, uid, base64 = null, file = null, name }) => {
    const ext = extOf(name || file?.name, file?.type);
    const path = `call_recordings/${uid}/${callId}-${Date.now().toString(36)}.${ext}`; // new name each time: files are never overwritten
    const meta = { contentType: file?.type?.startsWith('audio/') ? file.type : (MIME[ext] || 'audio/mpeg') };
    if (file) await uploadBytes(ref(storage, path), file, meta);
    else await uploadString(ref(storage, path), base64, 'base64', meta);
    await updateDoc(doc(db, 'calls', callId), { recordingPath: path });
    return path;
};

// Finds the phone recorder's file for this call and uploads it to
// call_recordings/{uid}/{callId}.{ext}; saves the path on the call.
// The recorder often finishes writing a few seconds after the call ends,
// so it looks again after 4 s and 12 s before giving up.
export const uploadRecording = async ({ callId, number, since, uid, talkSeconds = 0, quick = false }) => {
    if (!inApp() || !callId || !uid) return { uploaded: false, reason: 'not in app' };
    let f = null;
    for (const delay of (quick ? [0] : [0, 4000, 8000, 15000])) {
        if (delay) await wait(delay);
        f = await KapPhone.findRecording({ number: tenDigits(number), since, talkSeconds: Math.round(talkSeconds || 0) });
        if (f.found) break;
    }
    if (!f?.found) { console.warn('recording not found', f); return { uploaded: false, reason: 'no recording found', looked: f?.looked, media: f?.media }; }
    const { base64, name } = await KapPhone.readFile(f.uri ? { uri: f.uri, name: f.name } : { path: f.path });
    const path = await saveRecording({ callId, uid, base64, name });
    return { uploaded: true, path };
};

// Telecaller picks the recording file by hand (from the phone's recorder
// folder) when the app could not find it.
export const attachRecordingFile = async ({ callId, uid, file }) => {
    if (!file) throw new Error('Pick the recording file.');
    if (!String(file.type || '').startsWith('audio/') && !/\.(m4a|mp3|amr|aac|wav|ogg|opus|3gp|awb)$/i.test(file.name)) throw new Error('That is not an audio file.');
    if (file.size > 25 * 1024 * 1024) throw new Error('Recording must be 25 MB or smaller.');
    return saveRecording({ callId, uid, file });
};

// A recording shared into the app from the phone's own Phone app (Google
// Phone on Motorola / Pixel keeps its recordings private, so they can only
// come in by Share). cb gets { path, name, size }.
export const onSharedRecording = (cb) => {
    if (!inApp()) return () => {};
    let seen = '';
    const take = (r) => { if (r?.path && r.path !== seen) { seen = r.path; cb(r); } };
    const h = KapPhone.addListener('sharedRecording', take);
    KapPhone.takeSharedRecording().then(r => r?.found && take(r)).catch(() => {});
    return () => { Promise.resolve(h).then(x => x?.remove?.()); };
};

export const attachSharedRecording = async ({ callId, uid, shared }) => {
    const { base64, name } = await KapPhone.readFile({ path: shared.path });
    return saveRecording({ callId, uid, base64, name: name || shared.name });
};

// Recording check (Profile): what the app can see on this phone.
// "All files access" (Android 11+): needed to read the phone recorder's files.
export const allFilesAccess = async () => (inApp() ? KapPhone.allFilesAccess().catch(() => ({ granted: true, needed: false })) : { granted: true, needed: false });
export const openAllFilesSettings = () => (inApp() ? KapPhone.openAllFilesSettings() : Promise.resolve());

export const scanRecordings = () => (inApp() ? KapPhone.scanRecordings({ since: Date.now() - 3 * 86400000 }) : Promise.resolve(null));

export const recordingUrl = (path) => getDownloadURL(ref(storage, path));

// The recordings folder the user picks once (Profile, or the prompt after
// sign-in), like TeleCRM's setting. Kept with a lasting read permission.
export const recordingsFolder = async () => (inApp() ? KapPhone.recordingsFolder().catch(() => ({ set: false })) : { set: true });
export const pickRecordingsFolder = () => (inApp() ? KapPhone.pickRecordingsFolder() : Promise.resolve({ picked: false }));
// Plain advice per phone brand: which folder to pick.
export const FOLDER_TIPS = [
    ['Oppo, Realme, OnePlus', 'Music › Recordings › Call Recordings'],
    ['Xiaomi, Redmi, Poco', 'MIUI › sound_recorder › call_rec'],
    ['Vivo', 'Recordings › Record › Call'],
    ['Samsung', 'Recordings › Call'],
    ['Motorola, Pixel (Google Phone app)', 'No folder: open the call in Phone › Recents, press Share on the recording, pick KAP ERP'],
];

// Incoming and missed calls from the phone's call log since `since` (ms).
export const recentIncoming = async (since) => {
    if (!inApp()) return [];
    try { return (await KapPhone.recentCalls({ since })).calls || []; } catch (e) { console.warn('incoming', e); return []; }
};
