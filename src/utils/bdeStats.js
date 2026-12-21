// BDE (field team) numbers: enquiries they filled and how many of those
// parents came to the centre. Used by the BDE's own home and, for the
// Manager and Director, by the Leaderboard (Aditya, 21 Dec 2026).
// Pure helpers, unit tested in tests/unit/bdeStats.test.mjs.

const JOINED = ['CONVERTED', 'TOKEN_PAID', 'UNDER_VERIFICATION', 'ADMISSION_TAKEN'];
const FALLBACK_CLOSED = ['LOST', 'REJECTED', 'CLOSED', 'NOT_INTERESTED', 'JUNK'];
const fallbackClosed = (s) => FALLBACK_CLOSED.includes(String(s || '').toUpperCase());

// NEW enquiry, VIS visited, QUO quote given, JOIN joined, LOST not joining.
export const bdeStageOf = (l, isClosed = fallbackClosed) => {
    const status = String(l?.status || '').toUpperCase();
    const tl = Array.isArray(l?.timeline) ? l.timeline : [];
    if (l?.admissionId || JOINED.includes(status)) return 'JOIN';
    if (isClosed(status)) return 'LOST';
    if (Number(l?.budgetQuoted) > 0 || tl.some(t => t?.type === 'QUOTE')) return 'QUO';
    if (['VISITED', 'COUNSELLING_DONE'].includes(status) || tl.some(t => t?.type === 'VISIT') || l?.walkIn?.status === 'DONE') return 'VIS';
    return 'NEW';
};

// Came to the centre at some point (a quote or an admission means they did).
export const bdeVisited = (l, isClosed) => {
    if (['VIS', 'QUO', 'JOIN'].includes(bdeStageOf(l, isClosed))) return true;
    const tl = Array.isArray(l?.timeline) ? l.timeline : [];
    return l?.walkIn?.status === 'DONE' || tl.some(t => t?.type === 'VISIT');
};

const norm = (s) => String(s || '').trim().toLowerCase();
const enteredBy = (l) => (typeof l?.sourceDetails === 'string' ? l.sourceDetails : l?.sourceDetails?.enteredBy) || '';

// Which BDE brought this enquiry: their id, else their name (older forms).
export const bdeOfLead = (l, bdes = []) => {
    if (l?.bdeId) return bdes.find(b => b.uid === l.bdeId) || { uid: l.bdeId, name: l.bdeName || 'BDE' };
    const name = norm(l?.bdeName) || (['BDE', 'BDE_FORM'].includes(String(l?.source || '').toUpperCase()) ? norm(enteredBy(l)) : '');
    if (!name) return null;
    return bdes.find(b => norm(b.name) === name) || null;
};

/**
 * One row per BDE: enquiries filled in the period, how many of them visited
 * (and joined), and how many were filled today.
 * bdes:  [{ uid, name, centerId }]
 * leads: enquiries created in the period, each with createdMs
 */
export const buildBdeBoard = ({ bdes = [], leads = [], todayStart = 0, isClosed } = {}) => {
    const rows = new Map(bdes.map(b => [b.uid, { uid: b.uid, name: b.name || 'BDE', centerId: b.centerId || '', filled: 0, visited: 0, joined: 0, today: 0, lastAt: 0 }]));
    for (const l of leads) {
        const b = bdeOfLead(l, bdes);
        if (!b) continue;
        if (!rows.has(b.uid)) rows.set(b.uid, { uid: b.uid, name: b.name || 'BDE', centerId: l.centerId || '', filled: 0, visited: 0, joined: 0, today: 0, lastAt: 0 });
        const r = rows.get(b.uid);
        const ms = Number(l.createdMs) || 0;
        r.filled += 1;
        if (bdeVisited(l, isClosed)) r.visited += 1;
        if (bdeStageOf(l, isClosed) === 'JOIN') r.joined += 1;
        if (todayStart && ms >= todayStart) r.today += 1;
        r.lastAt = Math.max(r.lastAt, ms);
    }
    return [...rows.values()]
        .map(r => ({ ...r, visitPct: r.filled ? Math.round((r.visited / r.filled) * 100) : 0 }))
        .sort((a, b) => b.filled - a.filled || b.visited - a.visited || String(a.name).localeCompare(String(b.name)));
};
