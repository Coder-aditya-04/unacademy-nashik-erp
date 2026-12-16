// Missed calls from parents that nobody has rung back (Aditya, 6 Dec 2026).
// Shared by the Missed calls page and the alerts bell.
import { collection, onSnapshot, query, Timestamp, where } from 'firebase/firestore';
import { db } from '../firebase';
import { centreIds } from './scope';
import { share } from './perfService';

const ten = (p) => String(p || '').replace(/\D/g, '').slice(-10);
const msOf = (t) => (t?.toMillis ? t.toMillis() : t?.seconds ? t.seconds * 1000 : Number(t) || 0);

// Calls this person may see since `since`: their own, their centre (Manager) or all (Director).
// The phone header and the desk header each show an alerts bell, so the same
// list is asked for twice at once: share one listener (each listener pays for
// every call in it). `since` is rounded down to the hour so both asks match.
export const subscribeVisibleCalls = (profile, sinceIn, cb) => {
    const role = String(profile?.role || '').toUpperCase();
    const since = Math.floor(Number(sinceIn) / 3600000) * 3600000;
    const centre = String(profile?.centerId || 'UN_COLLEGE').toUpperCase();
    const uid = profile?.uid || '-';
    const parts = [where('startedAt', '>=', Timestamp.fromMillis(since))];
    if (role === 'MANAGER') parts.push(where('centerId', 'in', centreIds(centre)));
    else if (role !== 'DIRECTOR') parts.push(where('byUid', '==', uid));
    const key = `visibleCalls:${role === 'DIRECTOR' ? 'ALL' : role === 'MANAGER' ? centre : uid}:${since}`;
    return share(key, (emit) => onSnapshot(query(collection(db, 'calls'), ...parts),
        (s) => emit(s.docs.map(d => ({ id: d.id, ...d.data() }))),
        (e) => { console.error('calls', e); emit([]); }), cb);
};

// Each missed incoming call with the first later call to that number (or null).
export const missedWithCallBack = (calls = []) => {
    const all = calls.map(c => ({ ...c, ms: msOf(c.startedAt), p: ten(c.phone) }));
    return all.filter(c => c.direction === 'IN' && c.result === 'MISSED').map(c => ({
        ...c,
        back: all.filter(o => o.p === c.p && o.ms > c.ms && !(o.direction === 'IN' && o.result === 'MISSED')).sort((a, b) => a.ms - b.ms)[0] || null,
    }));
};
