// Daily performance counters (perf_days/{YYYY-MM-DD}_{uid}) for the talk-time
// targets and the leaderboard. Each person's own app adds to their own day
// after every call; everyone on the team can read them for the leaderboard.
// The raw calls stay in `calls` for the Manager to check.
import { centreIds, managerCentre } from './scope';
import { collection, deleteField, doc, getDoc, getDocs, increment, onSnapshot, query, serverTimestamp, setDoc, Timestamp, updateDoc, where } from 'firebase/firestore';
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

// Saved calls from..to for the Manager's / Director's leaderboard (21 Dec 2026:
// talk time showed 0m for everyone). Only the fields the board needs are kept.
// Today is live; a longer period is read once and kept 10 minutes, so opening
// the page again does not pay for the whole month of calls again.
const msOf = (t) => (t?.toMillis ? t.toMillis() : t?.seconds ? t.seconds * 1000 : Number(t) || 0);
const slim = (s) => s.docs.map(d => { const c = d.data(); return { byUid: c.byUid, ms: msOf(c.startedAt), talkSeconds: c.talkSeconds, talkSource: c.talkSource, direction: c.direction, result: c.result }; });
const callsQuery = (from, to, centre) => {
    const start = new Date(`${from}T00:00:00`).getTime(), end = new Date(`${to}T00:00:00`).getTime() + 864e5;
    const c = String(centre || 'ALL').trim().toUpperCase();
    return query(collection(db, 'calls'), ...(c && c !== 'ALL' ? [where('centerId', 'in', centreIds(c))] : []),
        where('startedAt', '>=', Timestamp.fromMillis(start)), where('startedAt', '<', Timestamp.fromMillis(end)));
};
const callsCache = new Map(); // key -> { at, list }
export const subscribeBoardCalls = (from, to, centre, cb) => {
    const key = `calls:${from}:${to}:${centre}`;
    if (from === to && from === ymdLocal()) {
        return share(key, (emit) => onSnapshot(callsQuery(from, to, centre), (s) => emit(slim(s)), (e) => { console.error('board calls', e); emit(null); }), cb);
    }
    let live = true;
    const hit = callsCache.get(key);
    if (hit && Date.now() - hit.at < 10 * 60000) cb(hit.list);
    else getDocs(callsQuery(from, to, centre)).then(s => { const list = slim(s); callsCache.set(key, { at: Date.now(), list }); if (live) cb(list); })
        .catch(e => { console.error('board calls', e); if (live) cb(null); });
    return () => { live = false; };
};

// BDEs and the enquiries made from..to (Leaderboard, Manager / Director).
// Read once per period and kept 5 minutes; nothing here needs to be live.
const bdeCache = new Map();
export const fetchBdeBoardData = async (from, to, centre) => {
    const c = String(centre || 'ALL').trim().toUpperCase();
    const key = `${from}:${to}:${c}`;
    const hit = bdeCache.get(key);
    if (hit && Date.now() - hit.at < 5 * 60000) return hit.v;
    const start = new Date(`${from}T00:00:00`).getTime(), end = new Date(`${to}T00:00:00`).getTime() + 864e5;
    const [u, l] = await Promise.all([
        getDocs(query(collection(db, 'users'), where('role', 'in', ['BDE', 'Bde', 'bde']))),
        getDocs(query(collection(db, 'leads'), ...(c !== 'ALL' ? [where('centerId', 'in', centreIds(c))] : []),
            where('createdAt', '>=', Timestamp.fromMillis(start)), where('createdAt', '<', Timestamp.fromMillis(end)))),
    ]);
    const bdes = rows(u).filter(b => b.verified !== false && b.isActive !== false)
        .map(b => ({ uid: b.uid || b.id, name: b.name || b.email || 'BDE', centerId: String(b.centerId || '').trim().toUpperCase() }))
        .filter(b => c === 'ALL' || centreIds(c).includes(b.centerId));
    const leads = rows(l).map(x => ({
        id: x.id, bdeId: x.bdeId || '', bdeName: x.bdeName || '', source: x.source || '', sourceDetails: x.sourceDetails || '',
        status: x.status || '', admissionId: x.admissionId || '', budgetQuoted: x.budgetQuoted || 0, walkIn: x.walkIn ? { status: x.walkIn.status } : null,
        timeline: (x.timeline || []).filter(t => t?.type === 'QUOTE' || t?.type === 'VISIT').map(t => ({ type: t.type })),
        centerId: x.centerId || '', createdMs: msOf(x.createdAt),
    }));
    const v = { bdes, leads };
    bdeCache.set(key, { at: Date.now(), v });
    return v;
};

// Walk-ins from..to: a DONE walk-in counts as parents counselled.
export const subscribeWalkIns = (from, to, cb) => share(`walk:${from}:${to}`, (emit) => onSnapshot(
    query(collection(db, 'leads'), where('walkInDay', '>=', from), where('walkInDay', '<=', to), ...(managerCentre() ? [where('centerId', 'in', centreIds(managerCentre()))] : [])),
    (s) => emit(rows(s).map(l => ({ id: l.id, walkInDay: l.walkInDay, walkIn: l.walkIn, centerId: l.centerId }))), (e) => { console.error('walk-ins', e); emit([]); }), cb);

// Telecallers and counsellors (the people who have a talk-time target).
// Live, so a login that is switched off leaves the leaderboard at once.
export const subscribeCallers = (cb) => share('callers', (emit) => onSnapshot(
    query(collection(db, 'users'), where('role', 'in', ['TELECALLER', 'Telecaller', 'telecaller', 'COUNSELLOR', 'Counsellor', 'counsellor', 'COUNSELOR', 'Counselor', 'STAFF', 'Staff'])),
    (s) => emit(rows(s).filter(u => u.verified !== false && u.isActive !== false)
        .map(u => ({ uid: u.uid || u.id, name: u.name || u.email || 'Staff', role: String(u.role || '').toUpperCase().replace('COUNSELOR', 'COUNSELLOR').replace('STAFF', 'COUNSELLOR'), centerId: String(u.centerId || '').trim().toUpperCase() }))),
    (e) => { console.error('callers', e); emit([]); }), cb);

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
