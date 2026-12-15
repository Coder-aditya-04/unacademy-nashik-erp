// Calls made from the app to a student's numbers, for the full timeline.
import { useEffect, useState } from 'react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../firebase';

const last10 = (p) => String(p || '').replace(/\D/g, '').slice(-10);
const talk = (s) => { s = Math.round(Number(s) || 0); return s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`; };

// Every call made from the app to these numbers, with its recording, so the
// timeline plays it right there. Director sees all; Manager their centre;
// everyone else their own calls (the same people the database lets read them).
export const usePhoneCalls = (phones = [], user) => {
    const key = [...new Set(phones.map(last10).filter(p => p.length === 10))].sort().join(',');
    const [calls, setCalls] = useState([]);
    useEffect(() => {
        if (!key || !user?.uid) return undefined;
        let live = true;
        const role = String(user.role || '').toUpperCase();
        const scope = role === 'DIRECTOR' ? [] : role === 'MANAGER' && user.centerId ? [where('centerId', '==', user.centerId)] : [where('byUid', '==', user.uid)];
        getDocs(query(collection(db, 'calls'), where('phone', 'in', key.split(',').slice(0, 10)), ...scope))
            .then(snap => live && setCalls(snap.docs.map(d => ({ id: d.id, ...d.data() }))))
            .catch(e => console.warn('timeline calls', e));
        return () => { live = false; };
    }, [key, user?.uid, user?.role, user?.centerId]);
    return calls;
};

const msOf = (v) => (v?.toMillis ? v.toMillis() : v?.seconds ? v.seconds * 1000 : v instanceof Date ? v.getTime() : Number(v) || 0);

// Adds the app's calls to timeline events, skipping calls already on it.
export const withCalls = (events, calls) => {
    const have = new Set(events.map(e => e.callId).filter(Boolean));
    const extra = calls.filter(c => !have.has(c.id)).map(c => ({
        ms: msOf(c.startedAt) || msOf(c.createdAt), kind: 'call', emoji: '📞',
        title: c.direction === 'IN' ? (c.talkSeconds > 0 ? `Incoming call · ${talk(c.talkSeconds)}` : 'Missed call from them') : c.talkSeconds > 0 ? `Call · ${talk(c.talkSeconds)}` : 'Call · not answered',
        detail: c.note || '', by: c.by || '', role: c.role || '', recordingPath: c.recordingPath || null, callId: null, call: c,
    }));
    return extra.length ? [...events, ...extra].sort((a, b) => b.ms - a.ms) : events;
};

