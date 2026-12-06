// Everyone except telecallers (counsellors, recovery, front desk, BDE,
// managers) calls parents from any Call button or tel: link in the app.
// In the Android app we note the call, and when the person comes back to the
// app we read the real talk time from the phone's call log, save the call and
// add it to today's talk-time target. Telecallers log calls in their queue,
// so their calls are not tracked here. In a browser this does nothing.
import { App } from '@capacitor/app';
import { addDoc, arrayUnion, collection, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, Timestamp, updateDoc, where } from 'firebase/firestore';
import { db } from '../firebase';
import { inApp, talkTimeFromLog, uploadRecording, ensurePermissions, recentIncoming } from './phone';
import { bumpPerf } from './perfService';
import { isCaller, isCounsellor } from '../utils/targets';

export const CALL_LOGGED = 'kap-call-logged';
let user = null;
let pending = null;
let listening = false;

export const CALL_PERMISSION = 'kap-call-permission';
export const REC_MISSING = 'kap-recording-missing';
const wait = (ms) => new Promise(r => setTimeout(r, ms));

const finish = async () => {
    const p = pending; pending = null;
    if (!p || !user?.uid) return;
    // The call-log row can land a few seconds after the call ends, so look a
    // few times. A missing row or a missing permission never drops the call:
    // it is saved anyway, so every call shows on Calls and recordings.
    let log = null;
    for (const ms of [1500, 2500, 4000]) {
        await wait(ms);
        log = await talkTimeFromLog(p.phone, p.at);
        if (log && log.type !== 'NOT_FOUND') break;
    }
    const known = !!log && log.type !== 'NOT_FOUND';
    if (!log) window.dispatchEvent(new CustomEvent(CALL_PERMISSION));
    const talkSeconds = known ? Math.max(0, Math.round(log.talkSeconds || 0)) : 0;
    try {
        const ref = await addDoc(collection(db, 'calls'), {
            kind: isCounsellor(user.role) ? 'COUNSELLOR' : 'STAFF', role: String(user.role || '').toUpperCase(), phone: String(p.phone).replace(/\D/g, '').slice(-10), studentName: p.name || '',
            centerId: user.centerId || '', by: user.name || 'Staff', byUid: user.uid,
            startedAt: Timestamp.fromMillis(p.at), talkSeconds, talkSource: known ? 'calllog' : 'none',
            result: talkSeconds > 0 ? 'CONNECTED' : 'NO_ANSWER', note: '', recordingPath: null, createdAt: serverTimestamp(),
        });
        // The talk-time counter must never stop the recording upload.
        if (isCaller(user.role) && known) bumpPerf(user, { talkSeconds, connected: talkSeconds > 0, at: p.at }).catch(e => console.error('perf', e));
        window.dispatchEvent(new CustomEvent(CALL_LOGGED, { detail: { name: p.name, talkSeconds } }));
        // The phone's own call recorder file, so the Director can play it from
        // the laptop. When the call log could not be read, look for one anyway.
        if (talkSeconds > 0 || !known) uploadRecording({ callId: ref.id, number: p.phone, since: p.at, uid: user.uid, talkSeconds })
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
    App.addListener('appStateChange', ({ isActive }) => { if (isActive && pending) finish(); if (isActive) syncIncoming(); });
    setTimeout(syncIncoming, 4000);
    // Any tel: link anywhere in the app counts too, so no Call button is missed.
    document.addEventListener('click', (e) => {
        const a = e.target?.closest?.('a[href^="tel:"]');
        if (!a || a.dataset.queue) return; // the calling queue logs its own calls
        const phone = decodeURIComponent(a.getAttribute('href').slice(4));
        const name = a.dataset.name || (a.title || '').replace(/^Call\s+/i, '') || '';
        noteCall({ phone, name });
    }, true);
};

// Called by every Call button just before the dialler opens.
export const noteCall = ({ phone, name }) => {
    if (!inApp() || !user?.uid || String(user.role || '').toUpperCase() === 'TELECALLER') return;
    if (String(phone || '').replace(/\D/g, '').length < 10) return;
    // Two hooks may report the same tap; keep the one that has a name.
    if (pending && Date.now() - pending.at < 3000 && pending.phone.replace(/\D/g, '').slice(-10) === String(phone).replace(/\D/g, '').slice(-10)) { if (name && !pending.name) pending.name = name; return; }
    pending = { phone: String(phone), name, at: Date.now() };
};

// ---------------- Incoming calls (Aditya, 6 Dec 2026) ----------------
// When a parent or student calls this phone, the call log has it. Each time
// the app opens we read new incoming and missed calls, and save the ones from
// a number the ERP knows (an enquiry, or a telecalling lead given to me), so
// they show on that lead's timeline with talk time and recording. Calls from
// other numbers (family, friends) are never saved.
const SYNC_KEY = (uid) => `kap_incoming_${uid}`;
let syncing = false;
const lastSync = (uid) => { try { return Number(localStorage.getItem(SYNC_KEY(uid))) || 0; } catch { return 0; } };
const setSync = (uid, ms) => { try { localStorage.setItem(SYNC_KEY(uid), String(ms)); } catch { /* storage blocked */ } };

const findCaller = async (phone, u) => {
    const one = async (q) => { try { const s = await getDocs(q); return s.empty ? null : { id: s.docs[0].id, ...s.docs[0].data() }; } catch { return null; } };
    const tele = await one(query(collection(db, 'tele_leads'), where('assignedTo', '==', u.uid), where('phone', '==', phone), limit(1)));
    if (tele) return { kind: 'tele', lead: tele };
    const lead = await one(query(collection(db, 'leads'), where('phone', '==', phone), limit(5)))
        || await one(query(collection(db, 'leads'), where('parentPhone', '==', phone), limit(5)));
    return lead ? { kind: 'lead', lead } : null;
};

export const syncIncoming = async () => {
    const u = user;
    if (!inApp() || !u?.uid || syncing) return;
    syncing = true;
    try {
        const now = Date.now();
        // First run on this phone: only the last 12 hours, not the whole history.
        const since = Math.max(lastSync(u.uid), now - 12 * 3600000);
        const list = (await recentIncoming(since)).sort((a, b) => a.at - b.at);
        for (const c of list) {
            const id = `in_${u.uid}_${c.at}`;
            const ref = doc(db, 'calls', id);
            if ((await getDoc(ref).catch(() => null))?.exists()) continue;
            const hit = await findCaller(c.number, u);
            if (!hit) continue;
            const talk = Math.max(0, Math.round(c.talkSeconds || 0));
            const at = Timestamp.fromMillis(c.at);
            await setDoc(ref, {
                kind: String(u.role || '').toUpperCase() === 'TELECALLER' ? 'TELE' : isCounsellor(u.role) ? 'COUNSELLOR' : 'STAFF',
                role: String(u.role || '').toUpperCase(), direction: 'IN', phone: c.number, studentName: hit.lead.studentName || '',
                centerId: hit.lead.centerId || u.centerId || '', by: u.name || 'Staff', byUid: u.uid,
                ...(hit.kind === 'tele' ? { teleLeadId: hit.lead.id } : { leadId: hit.lead.id }),
                startedAt: at, talkSeconds: talk, talkSource: 'calllog', result: talk > 0 ? 'CONNECTED' : 'MISSED',
                note: talk > 0 ? 'Incoming call' : 'Missed call', recordingPath: null, createdAt: serverTimestamp(),
            });
            if (hit.kind === 'tele') {
                updateDoc(doc(db, 'tele_leads', hit.lead.id), {
                    lastCallAt: at, activity: arrayUnion({ type: 'CALL', role: 'Telecaller', callId: id, result: talk > 0 ? 'CONNECTED' : 'MISSED', stage: hit.lead.stage || 'NEW', note: talk > 0 ? 'Incoming call' : 'Missed call', talkSeconds: talk, at, by: u.name || 'Telecaller' }),
                }).catch(e => console.warn('incoming tele', e));
            }
            if (talk > 0 && isCaller(u.role)) bumpPerf(u, { talkSeconds: talk, connected: true, at: c.at }).catch(e => console.error('perf', e));
            if (talk > 0) uploadRecording({ callId: id, number: c.number, since: c.at, uid: u.uid, talkSeconds: talk }).catch(e => console.error('recording', e));
            window.dispatchEvent(new CustomEvent(CALL_LOGGED, { detail: { name: hit.lead.studentName, talkSeconds: talk, incoming: true } }));
        }
        setSync(u.uid, list.length ? Math.max(since, ...list.map(c => c.at)) : now - 60000);
    } catch (e) { console.error('incoming calls', e); }
    syncing = false;
};
