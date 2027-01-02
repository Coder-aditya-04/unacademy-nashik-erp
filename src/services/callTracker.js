// Everyone except telecallers (counsellors, recovery, front desk, BDE,
// managers) calls parents from any Call button or tel: link in the app.
// In the Android app we note the call, and when the person comes back to the
// app we read the real talk time from the phone's call log, save the call and
// add it to today's talk-time target. Telecallers log calls in their queue,
// so their calls are not tracked here. In a browser this does nothing.
import { App } from '@capacitor/app';
import { addDoc, arrayUnion, collection, doc, getDoc, getDocsFromServer, increment, limit, query, serverTimestamp, setDoc, Timestamp, updateDoc, where } from 'firebase/firestore';
import { db } from '../firebase';
import { inApp, waitForCallLog, callActive, watchCall, onCallEnded, markDialled, wasDialled, uploadRecording, retryRecordings, ensurePermissions, recentIncoming, appBuild } from './phone';
import { bumpPerf, addTalk } from './perfService';
import { isCaller, isCounsellor, timerTalk } from '../utils/targets';

export const CALL_LOGGED = 'kap-call-logged';
let user = null;
let pending = null;
let listening = false;
let finishing = false;

// The call being made is kept on the phone too: a long call can push the app
// out of memory, and the call must still be saved when it opens again.
const PENDING_KEY = 'kap_pending_call';
const keepPending = (p) => { try { if (p) localStorage.setItem(PENDING_KEY, JSON.stringify(p)); else localStorage.removeItem(PENDING_KEY); } catch { /* storage blocked */ } };
const storedPending = () => { try { return JSON.parse(localStorage.getItem(PENDING_KEY) || 'null'); } catch { return null; } };

export const CALL_PERMISSION = 'kap-call-permission';
export const REC_MISSING = 'kap-recording-missing';
const wait = (ms) => new Promise(r => setTimeout(r, ms));

const finish = async () => {
    if (finishing || !pending || !user?.uid) return;
    // Back in the app while still on the call (looking at the student): the
    // call log has no row yet, so wait for the hang-up instead of saving a
    // 0-second call (20 Dec 2026 fix).
    if ((await callActive()) === true) return;
    if (pending.uid && pending.uid !== user.uid) { pending = null; keepPending(null); return; }
    finishing = true;
    const p = pending; pending = null; keepPending(null);
    await wait(800);
    // The call-log row lands up to ~10 s after the call ends on some phones,
    // so keep looking for 30 s. A missing row or a missing permission never
    // drops the call: it is saved anyway, so every call shows on Calls and recordings.
    const log = await waitForCallLog(p.phone, p.at, { patience: 30000 });
    finishing = false;
    const known = !!log && log.type !== 'NOT_FOUND';
    const timed = log?.type === 'TIMER'; // the call log gave nothing: the app's own timer
    if (!log || log.noLog) window.dispatchEvent(new CustomEvent(CALL_PERMISSION));
    const talkSeconds = timed ? timerTalk(log.offHook, false) : known ? Math.max(0, Math.round(log.talkSeconds || 0)) : 0;
    try {
        const ref = await addDoc(collection(db, 'calls'), {
            kind: isCounsellor(user.role) ? 'COUNSELLOR' : 'STAFF', role: String(user.role || '').toUpperCase(), phone: String(p.phone).replace(/\D/g, '').slice(-10), studentName: p.name || '',
            centerId: user.centerId || '', by: user.name || 'Staff', byUid: user.uid,
            startedAt: Timestamp.fromMillis(p.at), talkSeconds, talkSource: timed ? 'timer' : known ? 'calllog' : 'none', app: appBuild(),
            result: talkSeconds > 0 ? 'CONNECTED' : 'NO_ANSWER', note: '', recordingPath: null, createdAt: serverTimestamp(),
        });
        // The talk-time counter must never stop the recording upload.
        if (isCaller(user.role) && known) bumpPerf(user, { talkSeconds, connected: talkSeconds > 0, at: p.at }).catch(e => console.error('perf', e));
        window.dispatchEvent(new CustomEvent(CALL_LOGGED, { detail: { name: p.name, talkSeconds } }));
        // The phone's own call recorder file, so the Director can play it from
        // the laptop. When the call log could not be read, look for one anyway.
        if (talkSeconds > 0 || !known) uploadRecording({ callId: ref.id, number: p.phone, since: p.at, uid: user.uid, talkSeconds: timed ? 0 : log?.longest || talkSeconds })
            .then(u => { if (!u?.uploaded && talkSeconds > 0) window.dispatchEvent(new CustomEvent(REC_MISSING)); })
            .catch(e => console.error('recording', e));
    } catch (e) { console.error('call tracker', e); }
};

// Called by the shell with the signed-in person.
export const setCallUser = (profile) => {
    user = profile || null;
    if (!inApp()) return;
    // Ask once for the phone, call log and recordings permissions, so the talk
    // time and recording of every call can be read (every role, not only telecallers).
    if (user?.uid) ensurePermissions().catch(e => console.warn('permissions', e));
    if (listening) return;
    listening = true;
    // A call that was going on when the app was closed or pushed out of memory.
    const left = storedPending();
    if (left && !pending && Date.now() - left.at < 6 * 3600000) pending = left;
    else if (left) keepPending(null);
    App.addListener('appStateChange', ({ isActive }) => { if (isActive && pending) finish(); if (isActive) setTimeout(syncIncoming, 1500); });
    // The phone tells us when the call ends, even if the app stays behind the dialer.
    onCallEnded(() => { if (pending) finish(); });
    setTimeout(() => { if (pending) finish(); syncIncoming(); }, 4000);
    // And every few minutes while the app is open, so calls made from the
    // phone's dialer reach the ERP without reopening the app.
    setInterval(() => { if (!document.hidden) syncIncoming(); }, 3 * 60000);
    // Any tel: link anywhere in the app counts too, so no Call button is missed.
    document.addEventListener('click', (e) => {
        const a = e.target?.closest?.('a[href^="tel:"]');
        if (!a || a.dataset.queue) return; // the calling queue logs its own calls
        const phone = decodeURIComponent(a.getAttribute('href').slice(4));
        // "Call parent" is the button's label, not a name (every such call was saved as "parent").
        const label = (a.title || '').replace(/^Call\s+/i, '');
        const name = a.dataset.name || (/^(parent|student|father|mother|lead)$/i.test(label) ? '' : label);
        noteCall({ phone, name });
    }, true);
};

// Called by every Call button just before the dialler opens.
export const noteCall = ({ phone, name }) => {
    if (!inApp() || !user?.uid || String(user.role || '').toUpperCase() === 'TELECALLER') return;
    if (String(phone || '').replace(/\D/g, '').length < 10) return;
    // Two hooks may report the same tap; keep the one that has a name.
    if (pending && Date.now() - pending.at < 3000 && pending.phone.replace(/\D/g, '').slice(-10) === String(phone).replace(/\D/g, '').slice(-10)) { if (name && !pending.name) pending.name = name; return; }
    pending = { phone: String(phone), name, at: Date.now(), uid: user.uid };
    keepPending(pending);
    markDialled(phone, pending.at);
    watchCall(phone);
};

// ---------------- Calls from the call log (Aditya, 6 Dec 2026) ----------------
// 20 Dec 2026: calls dialled straight from the phone's own dialer (not from a
// Call button in the app) to a number the ERP knows are saved too, with talk
// time and recording, like TeleCRM does. Calls the app started are skipped
// (they are saved by the app itself), and so is any call already saved.
// When a parent or student calls this phone, the call log has it. Each time
// the app opens we read new incoming and missed calls, and save the ones from
// a number the ERP knows (an enquiry, or a telecalling lead given to me), so
// they show on that lead's timeline with talk time and recording. Calls from
// other numbers (family, friends) are never saved.
// v2 key (22 Dec 2026): the first run after this update looks back 18 hours
// again, so today's calls saved without talk time get fixed too.
const SYNC_KEY = (uid) => `kap_calllog2_${uid}`;
let syncing = false;
const lastSync = (uid) => { try { return Number(localStorage.getItem(SYNC_KEY(uid))) || 0; } catch { return 0; } };
const setSync = (uid, ms) => { try { localStorage.setItem(SYNC_KEY(uid), String(ms)); } catch { /* storage blocked */ } };

// No internet is not "nobody has this number": stop, and try the call again on
// the next sync. It used to be skipped for good (22 Dec 2026).
const ifRefused = (e, value) => { if (e?.code === 'permission-denied') return value; throw e; };

const findCaller = async (phone, u) => {
    const one = async (q) => { try { const s = await getDocsFromServer(q); return s.empty ? null : { id: s.docs[0].id, ...s.docs[0].data() }; } catch (e) { return ifRefused(e, null); } };
    const tele = await one(query(collection(db, 'tele_leads'), where('assignedTo', '==', u.uid), where('phone', '==', phone), limit(1)))
        || await one(query(collection(db, 'tele_leads'), where('assignedTo', '==', u.uid), where('parentPhone', '==', phone), limit(1)));
    if (tele) return { kind: 'tele', lead: tele };
    const lead = await one(query(collection(db, 'leads'), where('phone', '==', phone), limit(5)))
        || await one(query(collection(db, 'leads'), where('parentPhone', '==', phone), limit(5)));
    return lead ? { kind: 'lead', lead } : null;
};

// My saved calls that could be this call-log row: same lead (or number),
// saved from a little before the call started until 20 minutes after it
// ended. A call logged by hand ("Log a call", or from the laptop while the
// call was made on the phone) is saved when the form is filled, minutes
// after the call, and with no talk time: that is the one to fix.
const savedCalls = async (c, hit, u) => {
    try {
        const by = hit.kind === 'tele' ? where('teleLeadId', '==', hit.lead.id) : where('phone', '==', c.number);
        const s = await getDocsFromServer(query(collection(db, 'calls'), where('byUid', '==', u.uid), by, limit(40)));
        const from = c.at - 2 * 60000, to = c.at + (c.talkSeconds || 0) * 1000 + 20 * 60000;
        return s.docs.map(d => ({ id: d.id, ...d.data(), ms: d.data().startedAt?.toMillis?.() || 0 }))
            .filter(d => d.ms >= from && d.ms <= to && d.direction !== 'IN')
            .sort((a, b) => Math.abs(a.ms - c.at) - Math.abs(b.ms - c.at));
    } catch (e) { return ifRefused(e, []); }
};

export const syncIncoming = async () => {
    const u = user;
    if (!inApp() || !u?.uid || syncing) return;
    syncing = true;
    let upTo = null;
    let hold = Infinity; // earliest call still waiting for its after-call form
    let doing = null; // the call being worked on, tried again if this stops
    try {
        // On a call now: its row is written only after it ends, with the time it
        // started, so wait for that.
        if ((await callActive()) === true) { syncing = false; return; }
        const now = Date.now();
        // First run on this phone: only the last 18 hours, not the whole history.
        const since = Math.max(lastSync(u.uid), now - 18 * 3600000);
        const list = (await recentIncoming(since, { outgoing: true })).sort((a, b) => a.at - b.at);
        upTo = since;
        const claimed = new Set();
        for (const c of list) {
            const out = c.type === 'OUTGOING';
            // Started from a Call button in the app a moment ago: the after-call
            // form saves it. Look at it again on a later sync, once it is saved.
            if (out && now - c.at < 15 * 60000 && (wasDialled(c.number, c.at) || (pending && pending.phone.replace(/\D/g, '').slice(-10) === c.number))) { hold = Math.min(hold, c.at); continue; }
            doing = c.at;
            upTo = Math.max(upTo, c.at);
            const id = `${out ? 'out' : 'in'}_${u.uid}_${c.at}`;
            const ref = doc(db, 'calls', id);
            if ((await getDoc(ref).catch(() => null))?.exists()) continue;
            const hit = await findCaller(c.number, u);
            if (!hit) continue;
            const talk = Math.max(0, Math.round(c.talkSeconds || 0));
            if (out) {
                const near = (await savedCalls(c, hit, u)).filter(d => !claimed.has(d.id));
                if (near.some(d => d.talkSource === 'calllog' && Math.abs(d.ms - c.at) < 120000)) continue; // already right
                const fix = near.find(d => d.talkSource !== 'calllog');
                if (fix) {
                    // Saved by hand without the phone's numbers: put in the real
                    // talk time and the recording (22 Dec 2026 fix).
                    claimed.add(fix.id);
                    await updateDoc(doc(db, 'calls', fix.id), { talkSeconds: talk, talkSource: 'calllog' }).catch(e => console.warn('talk fix', e));
                    // What the app's own timer already counted is not counted again.
                    const more = talk - (fix.talkSource === 'timer' ? Number(fix.talkSeconds) || 0 : 0);
                    if (isCaller(u.role) && more > 0) addTalk(u, more, fix.ms || c.at).catch(e => console.error('perf', e));
                    if (talk > 0 && !fix.recordingPath) uploadRecording({ callId: fix.id, number: c.number, since: c.at, uid: u.uid, talkSeconds: talk }).catch(e => console.error('recording', e));
                    continue;
                }
                if (near.length) continue; // a call logged with its talk time already
                // Not logged yet: give the person 20 minutes to fill the form
                // (on the laptop, or by hand), then save it from the call log.
                if (now - c.at < 20 * 60000) { hold = Math.min(hold, c.at); continue; }
            }
            const at = Timestamp.fromMillis(c.at);
            const result = talk > 0 ? 'CONNECTED' : out ? 'NO_ANSWER' : 'MISSED';
            const note = out ? 'Called from the phone' : talk > 0 ? 'Incoming call' : 'Missed call';
            await setDoc(ref, {
                kind: String(u.role || '').toUpperCase() === 'TELECALLER' ? 'TELE' : isCounsellor(u.role) ? 'COUNSELLOR' : 'STAFF',
                role: String(u.role || '').toUpperCase(), direction: out ? 'OUT' : 'IN', phone: c.number, studentName: hit.lead.studentName || '',
                centerId: hit.lead.centerId || u.centerId || '', by: u.name || 'Staff', byUid: u.uid,
                ...(hit.kind === 'tele' ? { teleLeadId: hit.lead.id } : { leadId: hit.lead.id }),
                startedAt: at, talkSeconds: talk, talkSource: 'calllog', result,
                note, recordingPath: null, app: appBuild(), createdAt: serverTimestamp(),
            });
            if (hit.kind === 'tele') {
                updateDoc(doc(db, 'tele_leads', hit.lead.id), {
                    // Counted, or the queue keeps offering it as a lead nobody has called.
                    ...(out ? { callCount: increment(1), lastResult: result } : {}),
                    lastCallAt: at, activity: arrayUnion({ type: 'CALL', role: 'Telecaller', callId: id, result, stage: hit.lead.stage || 'NEW', note, talkSeconds: talk, at, by: u.name || 'Telecaller' }),
                }).catch(e => console.warn('call log tele', e));
            }
            if (isCaller(u.role) && (talk > 0 || out)) bumpPerf(u, { talkSeconds: talk, connected: talk > 0, at: c.at }).catch(e => console.error('perf', e));
            if (talk > 0) uploadRecording({ callId: id, number: c.number, since: c.at, uid: u.uid, talkSeconds: talk }).catch(e => console.error('recording', e));
            window.dispatchEvent(new CustomEvent(CALL_LOGGED, { detail: { name: hit.lead.studentName, talkSeconds: talk, incoming: !out } }));
        }
        // Nothing new: look back 3 hours next time, not 1 minute. A row carries the
        // time its call started and can land after this read, so a 4-minute call
        // just ended was never saved (22 Dec 2026).
        setSync(u.uid, list.length ? Math.min(upTo, hold - 1) : Math.max(since, now - 3 * 3600000));
    } catch (e) {
        console.error('incoming calls', e);
        if (doing != null) setSync(u.uid, Math.min(upTo, hold - 1, doing - 1));
    }
    syncing = false;
    retryRecordings().catch(e => console.warn('recording retry', e));
};
