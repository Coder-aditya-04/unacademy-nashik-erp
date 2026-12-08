// Monthly targets (Aditya, 7 Dec 2026). Each counsellor can set their own
// goal for the month, and the centre Manager (or Director) can give them a
// target. One doc per person per month: month_goals/{YYYY-MM}_{uid}.
//   own: { admissions, collection, at }        set by the counsellor
//   set: { admissions, collection, by, byUid, at }  set by the Manager
import { collection, doc, onSnapshot, query, setDoc, where, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { centreIds } from './scope';

const GOALS = 'month_goals';
export const monthKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
export const monthLabel = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }); };
const num = (v) => Math.max(0, Math.round(Number(v) || 0));
const who = (p) => ({ uid: p.uid, name: p.name || 'Counsellor', centerId: p.centerId || '' });

export const subscribeMyGoal = (uid, ym, cb) => onSnapshot(doc(db, GOALS, `${ym}_${uid}`),
    (s) => cb(s.exists() ? s.data() : null), (e) => { console.error('goal', e); cb(null); });

// centre: a centre id, or 'ALL' (Director).
export const subscribeGoals = (centre, ym, cb) => onSnapshot(
    query(collection(db, GOALS), where('month', '==', ym), ...(centre && centre !== 'ALL' ? [where('centerId', 'in', centreIds(centre))] : [])),
    (s) => cb(Object.fromEntries(s.docs.map(d => [d.data().uid, d.data()]))), (e) => { console.error('goals', e); cb({}); });

export const saveOwnGoal = (person, ym, { admissions, collection: money }) => setDoc(doc(db, GOALS, `${ym}_${person.uid}`), {
    ...who(person), month: ym, own: { admissions: num(admissions), collection: num(money), at: serverTimestamp() },
}, { merge: true });

export const saveTargetFor = (person, ym, { admissions, collection: money }, boss) => setDoc(doc(db, GOALS, `${ym}_${person.uid}`), {
    ...who(person), month: ym, set: { admissions: num(admissions), collection: num(money), by: boss?.name || 'Manager', byUid: boss?.uid || '', at: serverTimestamp() },
}, { merge: true });
