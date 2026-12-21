// Daily performance counters (perf_days/{YYYY-MM-DD}_{uid}) for the talk-time
// targets and the leaderboard. Each person's own app adds to their own day
// after every call; everyone on the team can read them for the leaderboard.
// The raw calls stay in `calls` for the Manager to check.
import { centreIds, managerCentre } from './scope';
import { collection, deleteField, doc, getDoc, getDocs, increment, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore';
import { db } from '../firebase';
import { DEFAULT_TARGETS, cleanTargets, ymdLocal } from '../utils/targets';

export const PERF = 'perf_days';
export const perfId = (day, uid) => `${day}_${uid}`;

const base = (user, day) => ({
    uid: user.uid, day, name: user.name || user.email || 'Staff',
    role: String(user.role || '').toUpperCase(), centerId: user.centerId || '',
});

// Adds one call (and its talk time) to today's counters.
export const bumpPerf = async (user, { talkSeconds = 0, connected = false, warm = false, at = Date.now() } = {}) => {
    if (!user?.uid) return;
    const day = ymdLocal(new Date(at));
    const secs = Math.max(0, Math.min(4 * 3600, Math.round(Number(talkSeconds) || 0)));
    await setDoc(doc(db, PERF, perfId(day, user.uid)), {
        ...base(user, day), talkSeconds: increment(secs), calls: increment(1),
        connected: increment(connected ? 1 : 0), warm: increment(warm ? 1 : 0), updatedAt: serverTimestamp(),
    }, { merge: true });
};

// The talk time of a call already counted changed (phone's call log came in later).
export const addTalk = async (user, seconds, at = Date.now()) => {
    if (!user?.uid || !(seconds > 0)) return;
    const day = ymdLocal(new Date(at));
    await setDoc(doc(db, PERF, perfId(day, user.uid)), { ...base(user, day), talkSeconds: increment(Math.min(4 * 3600, Math.round(seconds))), updatedAt: serverTimestamp() }, { merge: true });
};

// A counsellor's parent counselled that did not come through the front desk.
export const addSession = async (user, delta = 1) => {
    const day = ymdLocal();
    await setDoc(doc(db, PERF, perfId(day, user.uid)), { ...base(user, day), sessionsManual: increment(delta > 0 ? 1 : -1), updatedAt: serverTimestamp() }, { merge: true });
};

// "Why I could not finish my calls today", written by the person.
export const saveReason = async (user, reason, day = ymdLocal()) => {
    await setDoc(doc(db, PERF, perfId(day, user.uid)), { ...base(user, day), reason: String(reason || '').slice(0, 300), reasonAt: serverTimestamp() }, { merge: true });
};

// The Manager's note after the review meeting.
export const saveManagerNote = async (row, note, manager, day = ymdLocal()) => {
    const ref = doc(db, PERF, perfId(day, row.uid));
    const snap = await getDoc(ref);
    if (!snap.exists()) return false;
    await updateDoc(ref, { managerNote: String(note || '').slice(0, 300), managerBy: manager?.name || 'Manager' });
    return true;
};

const rows = (s) => s.docs.map(d => ({ id: d.id, ...d.data() }));

// The header bell, the target card and the leaderboard all watch the same
// data. One Firestore listener per query is shared between them (several
// identical listeners opened and closed together upset the Firestore SDK).
const shared = new Map(); // key -> { cbs:Set, last, stop, timer }
export const share = (key, open, cb) => {
    let e = shared.get(key);
    if (!e) {
        e = { cbs: new Set(), last: undefined, stop: null, timer: null };
        shared.set(key, e);
        e.stop = open((v) => { e.last = v; e.cbs.forEach(f => f(v)); });
    }
    clearTimeout(e.timer);
    e.cbs.add(cb);
    if (e.last !== undefined) cb(e.last);
    return () => {
        e.cbs.delete(cb);
        // Keep it a moment: the next page usually wants the same data.
        if (!e.cbs.size) e.timer = setTimeout(() => { if (!e.cbs.size) { e.stop?.(); shared.delete(key); } }, 30000);
    };
};

// Days from..to (inclusive), all centres; the page filters by centre.
export const subscribePerf = (from, to, cb) => share(`perf:${from}:${to}`, (emit) => onSnapshot(
    query(collection(db, PERF), where('day', '>=', from), where('day', '<=', to)),
    (s) => emit(rows(s)), (e) => { console.error('perf', e); emit([]); }), cb);

// Walk-ins from..to: a DONE walk-in counts as parents counselled.
export const subscribeWalkIns = (from, to, cb) => share(`walk:${from}:${to}`, (emit) => onSnapshot(
    query(collection(db, 'leads'), where('walkInDay', '>=', from), where('walkInDay', '<=', to), ...(managerCentre() ? [where('centerId', 'in', centreIds(managerCentre()))] : [])),
    (s) => emit(rows(s).map(l => ({ id: l.id, walkInDay: l.walkInDay, walkIn: l.walkIn, centerId: l.centerId }))), (e) => { console.error('walk-ins', e); emit([]); }), cb);

// Telecallers and counsellors (the people who have a talk-time target).
export const fetchCallers = async () => {
    const s = await getDocs(query(collection(db, 'users'), where('role', 'in', ['TELECALLER', 'Telecaller', 'telecaller', 'COUNSELLOR', 'Counsellor', 'COUNSELOR', 'Counselor', 'STAFF', 'Staff'])));
    return rows(s).filter(u => u.verified !== false && u.isActive !== false)
        .map(u => ({ uid: u.uid || u.id, name: u.name || u.email || 'Staff', role: String(u.role || '').toUpperCase().replace('COUNSELOR', 'COUNSELLOR').replace('STAFF', 'COUNSELLOR'), centerId: String(u.centerId || '').trim().toUpperCase() }));
};

// New enquiries given to me today that nobody has followed up yet.
export const subscribeMyNewLeads = (uid, cb) => share(`new:${uid}`, (emit) => onSnapshot(
    query(collection(db, 'leads'), where('assignedTo', '==', uid)),
    (s) => {
        const start = new Date(); start.setHours(0, 0, 0, 0);
        const ms = (v) => (v?.toMillis ? v.toMillis() : v?.seconds ? v.seconds * 1000 : v ? new Date(v).getTime() : 0);
        // Already met at the desk = not a new enquiry any more.
        emit(rows(s).filter(l => ['NEW', 'ASSIGNED'].includes(String(l.status || 'NEW').toUpperCase()) && ms(l.createdAt) >= start.getTime()
            && !['WITH', 'DONE'].includes(l.walkIn?.status)));
    }, (e) => { console.error('new leads', e); emit([]); }), cb);

export const TARGETS_DOC = () => doc(db, 'settings', 'targets');
export const subscribeTargets = (cb) => share('targets', (emit) => onSnapshot(TARGETS_DOC(), (s) => emit(cleanTargets(s.exists() ? s.data() : DEFAULT_TARGETS)), () => emit(DEFAULT_TARGETS)), cb);
// Team values only: merge, so each person's own value (people.{uid}) stays.
export const saveTargets = async (t, user) => {
    const { telecallerMin, counsellorMin, sessionMin } = cleanTargets(t);
    return setDoc(TARGETS_DOC(), { telecallerMin, counsellorMin, sessionMin, updatedBy: user?.name || 'Manager', updatedAt: serverTimestamp() }, { merge: true });
};
// One person's own daily talk time in minutes; null puts them back on the team value.
export const savePersonTarget = async (uid, minutes, user) => {
    if (!uid) throw new Error('No person');
    const n = minutes === null || minutes === '' ? null : Math.round(Number(minutes));
    if (n !== null && !(Number.isFinite(n) && n >= 0 && n <= 900)) throw new Error('Minutes must be 0 to 900');
    return setDoc(TARGETS_DOC(), { people: { [uid]: n === null ? deleteField() : n }, updatedBy: user?.name || 'Manager', updatedAt: serverTimestamp() }, { merge: true });
};
