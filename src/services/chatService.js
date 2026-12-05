// Team chat inside the ERP: one room for the whole team and one per centre.
// Messages live in chat_rooms/{room}/messages; rules let each person write
// only as themselves and only in rooms of their own centre.
import { addDoc, collection, limit, onSnapshot, orderBy, query, serverTimestamp } from 'firebase/firestore';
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
