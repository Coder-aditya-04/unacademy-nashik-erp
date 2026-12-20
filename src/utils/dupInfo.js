// "This number is already in the system" (Aditya, 20 Dec 2026): when a BDE,
// counsellor or the front desk types a phone number, show every earlier
// record of it, wherever it is (an enquiry on the Admissions board, a
// student's admission, a telecalling lead), with who has it, how many
// counselling sessions were done and which stage it is at.
// Pure functions (no React, no Firestore) so they can be unit tested.
import { sessionFor } from './academicYear.js';

const toMs = (v) => {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return v;
    if (v instanceof Date) return isNaN(v) ? null : v.getTime();
    if (typeof v.toMillis === 'function') return v.toMillis();
    if (typeof v.seconds === 'number') return v.seconds * 1000;
    const t = new Date(v).getTime();
    return isNaN(t) ? null : t;
};

// The ways a stored number may be written (old imports kept +91, 91 or a 0).
export const phoneVariants = (value) => {
    const p = String(value || '').replace(/\D/g, '').slice(-10);
    if (p.length !== 10) return [];
    return [p, `+91${p}`, `91${p}`, `0${p}`, `+91 ${p}`];
};

const words = (s) => String(s || '').toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

const WON = ['CONVERTED', 'TOKEN_PAID', 'UNDER_VERIFICATION', 'ADMISSION_TAKEN'];
// Enquiry stage, in the words the board uses.
export const leadStage = (l, isClosed = () => false, closeLabel = () => null) => {
    const s = String(l?.status || '').toUpperCase();
    if (l?.admissionId || WON.includes(s)) return 'Joined';
    if (isClosed(s)) return closeLabel(s) || words(s) || 'Closed';
    if (Number(l?.budgetQuoted) > 0 || (l?.timeline || []).some(t => t?.type === 'QUOTE')) return 'Quote given';
    if (['VISITED', 'COUNSELLING_DONE'].includes(s) || (l?.timeline || []).some(t => t?.type === 'VISIT')) return 'Visited';
    if (s === 'FOLLOW_UP') return 'Follow-up';
    return 'Enquiry';
};

// Counselling sessions done on an enquiry: each Visit or Counselling entry in
// its timeline. A front-desk walk-in that reached a counsellor counts once
// when nothing else was written.
export const sessionsDone = (l) => {
    const n = (l?.timeline || []).filter(t => ['VISIT', 'COUNSELLING'].includes(String(t?.type || '').toUpperCase())).length;
    if (n) return n;
    return ['WITH', 'DONE'].includes(String(l?.walkIn?.status || '').toUpperCase()) ? 1 : 0;
};

const lastOf = (list, pick) => {
    let best = null;
    (list || []).forEach(x => { const ms = toMs(pick(x)); if (ms != null && (best == null || ms > best)) best = ms; });
    return best;
};

// One card line for each earlier record. kind: LEAD | ADMISSION | TELE.
// opts: { isClosed, closeLabel, teleStageLabel }
export const describeRecord = (kind, r, opts = {}) => {
    const created = toMs(r?.createdAt) ?? toMs(r?.enrollmentDate);
    const base = {
        kind, id: r?.id, name: String(r?.studentName || '').trim() || 'Name not written',
        createdMs: created, session: created != null ? sessionFor(new Date(created)).key : null,
        centerId: r?.centerId || '',
    };
    if (kind === 'ADMISSION') {
        return {
            ...base, label: 'Admission', owner: r?.counsellorName || r?.bookedByName || 'Not written',
            stage: words(r?.status) || 'Admission', sessions: null, calls: null,
            roll: r?.rollNo || r?.rollNumber || null, course: r?.course || r?.courseName || '',
            leadId: r?.leadId || null,
        };
    }
    if (kind === 'TELE') {
        const stage = String(r?.stage || 'NEW').toUpperCase();
        const visits = (r?.activity || []).filter(a => a?.type === 'VISIT').length;
        return {
            ...base, label: 'Telecalling', owner: r?.assignedToName || 'Not given to a caller yet',
            stage: (opts.teleStageLabel && opts.teleStageLabel(stage)) || words(stage),
            sessions: visits, calls: Number(r?.callCount) || 0,
            campaign: r?.campaignName || r?.uploadName || '',
            lastMs: toMs(r?.lastCallAt) ?? lastOf(r?.activity, a => a?.at),
        };
    }
    const tl = r?.timeline || [];
    return {
        ...base, label: r?.teleLeadId ? 'Enquiry (from telecalling)' : 'Enquiry',
        owner: r?.assignedByName || r?.assignedToName || 'Not assigned',
        addedBy: r?.bdeName || r?.sourceDetails?.enteredBy || (tl.find(t => t?.type === 'CREATED')?.by) || '',
        source: r?.source || '',
        stage: leadStage(r, opts.isClosed, opts.closeLabel),
        sessions: sessionsDone(r),
        calls: tl.filter(t => String(t?.type || '').toUpperCase() === 'CALL').length,
        quote: Number(r?.budgetQuoted) || null,
        nextFollowUp: r?.nextFollowUp || null,
        lastMs: lastOf(tl, t => t?.date) ?? toMs(r?.lastUpdated),
    };
};

// All records of one number, newest first, with the same student counted
// once: an admission hides its own enquiry's twin only when they are linked,
// and a telecalling lead that moved to Admissions shows as that enquiry.
export const describeMatches = ({ leads = [], adms = [], teles = [] } = {}, opts = {}) => {
    const seen = new Set();
    const out = [];
    const add = (kind, r) => { const key = `${kind}:${r?.id}`; if (!r || seen.has(key)) return; seen.add(key); out.push(describeRecord(kind, r, opts)); };
    adms.forEach(a => add('ADMISSION', a));
    leads.forEach(l => add('LEAD', l));
    teles.filter(t => !t?.promotedLeadId || !leads.some(l => l.id === t.promotedLeadId)).forEach(t => add('TELE', t));
    const rank = { ADMISSION: 0, LEAD: 1, TELE: 2 };
    return out.sort((a, b) => rank[a.kind] - rank[b.kind] || (b.createdMs || 0) - (a.createdMs || 0));
};
