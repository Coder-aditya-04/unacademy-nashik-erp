// Team chat inside the ERP: one room for the whole team, one per centre, and
// one-to-one chats (room dm__{uidA}__{uidB}, uids sorted; Aditya, 6 Dec 2026).
// Messages live in chat_rooms/{room}/messages; rules let each person write
// only as themselves and only in rooms of their own centre.
import { addDoc, collection, doc, getDocs, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { db } from '../firebase';
import { CENTERS } from '../utils/centers';
import { share } from './perfService';

export const CHAT_SEEN = 'kap-chat-seen';
const SHORT = { UN_COLLEGE: 'College Road', UN_NASHIK_RD: 'Nashik Road', PRAYAS: 'Prayaas' };

// Rooms this person can open.
export const chatRooms = (profile) => {
    const role = String(profile?.role || '').toUpperCase();
    const centre = String(profile?.centerId || '').toUpperCase();
    const all = role === 'DIRECTOR' || role === 'ACCOUNTANT' || !centre || centre === 'ALL';
    const centres = all ? Object.keys(CENTERS).filter(c => c !== 'PRAYAS') : (CENTERS[centre] ? [centre] : []);
    return [{ id: 'ALL', label: '🏢 Whole team' }, ...centres.map(c => ({ id: c, label: `📍 ${SHORT[c] || c}` }))];
};

const msgs = (room) => collection(db, 'chat_rooms', room, 'messages');
const rows = (s) => s.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }));

export const subscribeRoom = (room, cb) => share(`chat:${room}`, (emit) => onSnapshot(query(msgs(room), orderBy('createdAt', 'desc'), limit(150)), (s) => emit(rows(s).reverse()), (e) => { console.error('chat', e); emit([]); }), cb);
export const subscribeLatest = (room, cb) => share(`chatLast:${room}`, (emit) => onSnapshot(query(msgs(room), orderBy('createdAt', 'desc'), limit(1)), (s) => emit(rows(s)[0] || null), () => emit(null)), cb);

export const sendChat = async (room, profile, text) => {
    const t = String(text || '').trim().slice(0, 1000);
    if (!t) return null;
    return addDoc(msgs(room), { text: t, by: String(profile?.name || 'Staff').slice(0, 80), byUid: profile.uid, role: String(profile?.role || '').toUpperCase().slice(0, 30), createdAt: serverTimestamp() });
};

const seenKey = (uid, room) => `kap_chat_seen_${uid}_${room}`;
export const chatSeenAt = (uid, room) => { try { return Number(localStorage.getItem(seenKey(uid, room))) || 0; } catch { return 0; } };
export const markChatSeen = (uid, room, ms = Date.now()) => {
    try { localStorage.setItem(seenKey(uid, room), String(ms)); } catch { /* storage blocked */ }
    window.dispatchEvent(new CustomEvent(CHAT_SEEN, { detail: { room } }));
};

// ---------------- One-to-one chats ----------------
export const dmRoom = (a, b) => `dm__${[a, b].sort().join('__')}`;
export const isDm = (room) => String(room).startsWith('dm__');
export const dmOther = (room, me) => String(room).split('__').slice(1).find(u => u !== me) || '';

// Everyone I can message: verified staff, newest names first.
export const fetchPeople = async (meUid) => {
    const s = await getDocs(query(collection(db, 'users'), where('verified', '==', true)));
    return s.docs.filter(d => d.data().isActive !== false).map(d => ({ uid: d.data().uid || d.id, name: d.data().name || d.data().email || 'Staff', role: String(d.data().role || '').toUpperCase(), centerId: d.data().centerId || '' }))
        .filter(p => p.uid !== meUid && p.uid && !p.uid.startsWith('metadata') && p.role && !['STUDENT', 'PARENT'].includes(p.role))
        .sort((a, b) => a.name.localeCompare(b.name));
};

// My one-to-one chats, newest first (chat_threads/{room}).
export const subscribeMyChats = (uid, cb) => share(`dms:${uid}`, (emit) => onSnapshot(
    query(collection(db, 'chat_threads'), where('members', 'array-contains', uid)),
    (s) => emit(s.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) })).sort((a, b) => (b.lastAt?.toMillis?.() || 0) - (a.lastAt?.toMillis?.() || 0))),
    (e) => { console.error('dms', e); emit([]); }), cb);

export const sendDm = async (room, profile, other, text) => {
    const r = await sendChat(room, profile, text);
    if (!r) return null;
    const t = String(text || '').trim().slice(0, 1000);
    await setDoc(doc(db, 'chat_threads', room), {
        members: [profile.uid, other.uid].sort(),
        names: { [profile.uid]: String(profile.name || 'Staff').slice(0, 80), [other.uid]: String(other.name || 'Staff').slice(0, 80) },
        lastText: t.slice(0, 140), lastBy: profile.uid, lastAt: serverTimestamp(),
    });
    return r;
};
