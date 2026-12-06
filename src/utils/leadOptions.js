// Lead stages and rating options the Director or Manager can change
// (Aditya, 6 Dec 2026: "add other stages like lost, duplicate… customise the
// rating option"). Saved in settings/lead_options:
//   closeStages: [{ id, label }]   extra "closed" stages (on top of the built-in ones)
//   temps: [{ id, label, emoji }]  the rating words (Hot / Warm / Cold by default)
//   stars: true|false              show the 1 to 5 stars
//   lostReasons: [string]          asked when a lead is set to Lost (TeleCRM's list by default)
// The shared lists (tele STAGES, timeline TEMPS, CLOSED_STATUSES) are updated in
// place, so every screen that already reads them picks the change up.
import { useSyncExternalStore } from 'react';
import { doc, onSnapshot, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { TEMPS, TEMP } from './timeline';
import { STAGES, STAGE, LOST_REASONS } from '../modules/tele/constants';

// Built-in ways an enquiry can end. They work in telecalling and on Admissions.
export const BUILTIN_CLOSE = [
    { id: 'NOT_INTERESTED', label: 'Not interested' },
    { id: 'LOST', label: 'Lost' },
    { id: 'DUPLICATE', label: 'Duplicate' },
    { id: 'WRONG_NUMBER', label: 'Wrong number' },
    { id: 'JOINED_ELSEWHERE', label: 'Joined elsewhere' },
    { id: 'NEXT_YEAR', label: 'Next year' },
    { id: 'NOT_ELIGIBLE', label: 'Not eligible' },
];
const BASE_CLOSED = ['NOT_INTERESTED', 'REJECTED', 'LOST', 'CLOSED', 'REFUNDED', ...BUILTIN_CLOSE.map(s => s.id)];
// Statuses that end an Admissions enquiry (shared, updated in place).
export const CLOSED_STATUSES = [...new Set(BASE_CLOSED)];
export const isClosedStatus = (s) => CLOSED_STATUSES.includes(String(s || '').toUpperCase());

const DEFAULT_TEMPS = TEMPS.map(t => ({ ...t }));
const TAGS = ['jb-tag-late', 'jb-tag-next', 'jb-tag-soft', 'jb-tag-ok'];
export const slug = (s) => String(s || '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30);

let state = { closeStages: [], temps: DEFAULT_TEMPS, stars: true, lostReasons: LOST_REASONS, loaded: false };
export const lostReasons = () => state.lostReasons;
let version = 0;
const listeners = new Set();
const emit = () => { version += 1; listeners.forEach(f => f()); };

// Every closed stage: built-in plus the custom ones.
export const closeStages = () => [...BUILTIN_CLOSE, ...state.closeStages.filter(c => !BUILTIN_CLOSE.some(b => b.id === c.id))];
export const closeLabel = (id) => closeStages().find(s => s.id === id)?.label;

export const applyLeadOptions = (data = {}) => {
    const custom = (Array.isArray(data.closeStages) ? data.closeStages : [])
        .map(c => ({ id: slug(c.id || c.label), label: String(c.label || '').trim() }))
        .filter(c => c.id && c.label);
    const temps = (Array.isArray(data.temps) && data.temps.length ? data.temps : DEFAULT_TEMPS)
        .map((t, i) => ({ id: slug(t.id || t.label), label: String(t.label || '').trim(), emoji: t.emoji || '', tag: DEFAULT_TEMPS.find(d => d.id === slug(t.id || t.label))?.tag || TAGS[i % TAGS.length] }))
        .filter(t => t.id && t.label);
    const reasons = (Array.isArray(data.lostReasons) ? data.lostReasons : []).map(r => String(r || '').trim()).filter(Boolean);
    state = { closeStages: custom, temps, stars: data.stars !== false, lostReasons: reasons.length ? reasons : LOST_REASONS, loaded: true };

    // Rating words: replace the shared list in place.
    TEMPS.splice(0, TEMPS.length, ...temps);
    Object.keys(TEMP).forEach(k => { if (!temps.some(t => t.id === k) && !DEFAULT_TEMPS.some(d => d.id === k)) delete TEMP[k]; });
    temps.forEach(t => { TEMP[t.id] = t; });

    // Closed stages: telecalling gets each one as a stage too.
    closeStages().forEach(c => {
        if (!STAGE[c.id]) { const s = { id: c.id, label: c.label, tone: '#B7A99A', open: false, custom: true }; STAGES.push(s); STAGE[c.id] = s; }
        else if (STAGE[c.id].custom) STAGE[c.id].label = c.label;
    });
    CLOSED_STATUSES.splice(0, CLOSED_STATUSES.length, ...new Set([...BASE_CLOSED, ...custom.map(c => c.id)]));
    emit();
};

let started = false;
export const startLeadOptions = () => {
    if (started) return;
    started = true;
    onSnapshot(doc(db, 'settings', 'lead_options'), (s) => applyLeadOptions(s.exists() ? s.data() : {}), () => { started = false; });
};

export const saveLeadOptions = (data, user) => setDoc(doc(db, 'settings', 'lead_options'), {
    closeStages: (data.closeStages || []).map(c => ({ id: slug(c.id || c.label), label: String(c.label).trim() })).filter(c => c.id && c.label),
    temps: (data.temps || []).map(t => ({ id: slug(t.id || t.label), label: String(t.label).trim(), emoji: String(t.emoji || '').trim().slice(0, 4) })).filter(t => t.id && t.label),
    stars: data.stars !== false,
    lostReasons: (data.lostReasons || []).map(r => String(r || '').trim().slice(0, 60)).filter(Boolean),
    updatedAt: serverTimestamp(), updatedBy: user?.name || user?.email || '',
});

const subscribe = (f) => { startLeadOptions(); listeners.add(f); return () => listeners.delete(f); };
// Re-renders the caller when the options change. Returns the current options.
export const useLeadOptions = () => {
    const v = useSyncExternalStore(subscribe, () => version);
    return { ...state, allClose: closeStages(), temps: TEMPS, version: v };
};
