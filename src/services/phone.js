// Calling from the ERP Android app (Capacitor). In a normal browser these
// fall back to a tel: link and an estimated talk time.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { ref, uploadString, uploadBytes, getDownloadURL } from 'firebase/storage';
import { doc, updateDoc } from 'firebase/firestore';
import { db, storage } from '../firebase';

const KapPhone = registerPlugin('KapPhone');
export const inApp = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

// Saved on every call, so the Manager sees who still has an old app or is
// calling from the website ("web").
let build = 'web';
if (inApp()) { build = 'app'; App.getInfo().then(i => { build = i.version || 'app'; }).catch(() => {}); }
export const appBuild = () => build;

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

export const phonePermissions = async () => (inApp() ? KapPhone.permissions().catch(() => null) : null);
export const openAppSettings = () => (inApp() ? KapPhone.openAppSettings().catch(() => {}) : Promise.resolve());

// Calls the app itself started, kept on the phone for a few hours, so the
// call-log sync does not save them a second time as "dialled from the phone".
const DIALLED = 'kap_dialled_calls';
export const markDialled = (number, at = Date.now()) => {
    try {
        const keep = Date.now() - 6 * 3600000;
        const list = JSON.parse(localStorage.getItem(DIALLED) || '[]').filter(d => d.at > keep);
        list.push({ n: tenDigits(number), at });
        localStorage.setItem(DIALLED, JSON.stringify(list.slice(-80)));
    } catch { /* storage blocked */ }
};
export const wasDialled = (number, at) => {
    try {
        const n = tenDigits(number);
        // The call-log row carries the time the call started, a little after the tap.
        return JSON.parse(localStorage.getItem(DIALLED) || '[]').some(d => d.n === n && at >= d.at - 60000 && at <= d.at + 5 * 60000);
    } catch { return false; }
};

// Places the call. Returns { startedAt, native }.
export const dial = async (number) => {
    const startedAt = Date.now();
    markDialled(number, startedAt);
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
        return r.found ? { talkSeconds: Number(r.talkSeconds) || 0, longest: Number(r.longest) || Number(r.talkSeconds) || 0, at: r.at, type: r.type } : { talkSeconds: 0, at: null, type: 'NOT_FOUND' };
    } catch (e) {
        console.warn('call log', e);
        return null;
    }
};

// Is a phone call going on right now? null when the app cannot tell.
export const callActive = async () => {
    if (!inApp()) return false;
    try { const r = await KapPhone.callState(); return r.known ? !!r.active : null; } catch { return null; }
};

// Tells the app when a call started from a plain tel: link ends ("callEnded"),
// without pulling the app to the front.
export const watchCall = (number) => (inApp() ? KapPhone.watch({ bringBack: false, number: tenDigits(number) }).catch(() => {}) : Promise.resolve());

// The call's real talk time from the phone's call log (20 Dec 2026 fix).
// The call log gets its row only once the call has ended, and many phones
// (Xiaomi, Oppo, Vivo) write it 2-10 s later. Reading it once, 1 s after the
// app came back, missed it, so talk time stayed 0 / an estimate. Now we wait
// while the call is still going (the person may open the app mid-call), then
// keep looking for up to `patience` ms. Returns the talkTimeFromLog shape,
// { type: 'NOT_FOUND' } when the row never came, or null without permission.
// When the call log gives nothing but the app timed the call itself, it returns
// { type: 'TIMER', offHook } instead (2 Jan 2027); see timerTalk in targets.js.
export const waitForCallLog = async (number, since, { patience = 30000, isLive = () => true } = {}) => {
    if (!inApp()) return null;
    const giveUp = Date.now() + 3 * 3600000;
    while (isLive() && Date.now() < giveUp && (await callActive()) === true) await wait(3000);
    const end = Date.now() + patience;
    let r = null;
    for (let step = 0; isLive(); step++) {
        r = await talkTimeFromLog(number, since);
        if (!r) break;
        if (r.type !== 'NOT_FOUND') return r;
        if (Date.now() >= end) break;
        await wait(step < 4 ? 1500 : 3000);
    }
    const t = await KapPhone.callTimer({ number: tenDigits(number), since }).catch(() => null);
    return t?.found ? { type: 'TIMER', offHook: Number(t.seconds) || 0, at: t.at, noLog: !r } : r;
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
    dropJob(callId); // shared or picked by hand: no need to look again
    return path;
};

// Finds the phone recorder's file for this call and uploads it to
// call_recordings/{uid}/{callId}.{ext}; saves the path on the call.
// The recorder often finishes writing a few seconds after the call ends,
// so it looks again after 4 s and 12 s before giving up.
// Recordings still to upload, kept on the phone (22 Dec 2026). The phone's
// recorder can finish its file late, and the app can be sent to the back (the
// next auto-dial) or closed before the upload ends: such calls lost their
// recording for good. Now each one is tried again on every call-log sync
// (app open, and every 3 minutes) for 6 hours.
const REC_JOBS = 'kap_rec_jobs';
const readJobs = () => { try { return JSON.parse(localStorage.getItem(REC_JOBS) || '[]'); } catch { return []; } };
const writeJobs = (list) => { try { localStorage.setItem(REC_JOBS, JSON.stringify(list.slice(-60))); } catch { /* storage blocked */ } };
const keepJob = (job) => writeJobs([...readJobs().filter(j => j.callId !== job.callId), { ...job, tries: 0 }]);
const dropJob = (callId) => writeJobs(readJobs().filter(j => j.callId !== callId));
let retrying = false;
export const retryRecordings = async () => {
    if (!inApp() || retrying) return;
    retrying = true;
    try {
        const keep = Date.now() - 6 * 3600000;
        for (const j of readJobs()) {
            if (j.since < keep || j.tries >= 12) { dropJob(j.callId); continue; }
            writeJobs(readJobs().map(x => (x.callId === j.callId ? { ...x, tries: (x.tries || 0) + 1 } : x)));
            await findAndUpload({ ...j, quick: true }).catch(e => console.warn('recording retry', e));
        }
    } finally { retrying = false; }
};

export const uploadRecording = async (job) => {
    if (!inApp() || !job?.callId || !job?.uid) return { uploaded: false, reason: 'not in app' };
    keepJob({ callId: job.callId, number: job.number, since: job.since, uid: job.uid, talkSeconds: job.talkSeconds || 0 });
    return findAndUpload(job);
};

const findAndUpload = async ({ callId, number, since, uid, talkSeconds = 0, quick = false }) => {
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
// The newest call this phone made to one of these numbers since `since`
// (ms), from the call log: { at, talkSeconds, number } or null. Used when a
// call is logged by hand, so it still gets its real talk time and recording.
export const lastOutgoingTo = async (numbers, since) => {
    if (!inApp()) return null;
    const want = new Set((numbers || []).map(tenDigits).filter(n => n.length === 10));
    if (!want.size) return null;
    try {
        const list = (await KapPhone.recentCalls({ since, outgoing: true })).calls || [];
        return list.filter(c => c.type === 'OUTGOING' && want.has(c.number)).sort((a, b) => b.at - a.at)[0] || null;
    } catch (e) { console.warn('call log', e); return null; }
};

// With outgoing, also calls dialled straight from the phone's own dialer.
export const recentIncoming = async (since, { outgoing = false } = {}) => {
    if (!inApp()) return [];
    try { return (await KapPhone.recentCalls({ since, outgoing })).calls || []; } catch (e) { console.warn('incoming', e); return []; }
};
