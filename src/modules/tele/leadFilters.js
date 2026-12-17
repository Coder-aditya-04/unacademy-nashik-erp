// TeleCRM-style lead filters (Aditya, 17 Dec 2026): the Manager and the
// callers narrow leads by last call, follow-up, rating, UNSAT score, calls
// made and source, and pick an order. Pure helpers so they can be unit
// tested (tests/unit/leadFilters.test.mjs) and shared by the Leads tab and
// the Calling queue.
const DAY = 864e5;
const msOf = (v) => (v?.toMillis ? v.toMillis() : v?.seconds ? v.seconds * 1000 : typeof v === 'number' ? v : v ? new Date(v).getTime() || 0 : 0);
const ymd = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const startOfDay = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
// The first number in the score ("142", "88 / 200" -> 88); null if none.
export const scoreOf = (l) => { const m = String(l?.score ?? l?.unsatScore ?? '').match(/\d+(\.\d+)?/); return m ? Number(m[0]) : null; };

// Whole days since the lead was last called (null = never called).
export const daysSinceCall = (l, now = Date.now()) => {
    const t = msOf(l?.lastCallAt);
    if (!t) return null;
    return Math.floor((startOfDay(now) - startOfDay(t)) / DAY);
};

export const LAST_CALL = [
    { value: '', label: 'Any last call' },
    { value: 'NEVER', label: 'Never called' },
    { value: 'TODAY', label: 'Called today' },
    { value: 'NOT3', label: 'Not called for 3+ days' },
    { value: 'NOT7', label: 'Not called for 7+ days' },
];
export const FOLLOW = [
    { value: '', label: 'Any follow-up' },
    { value: 'OVERDUE', label: 'Follow-up overdue' },
    { value: 'TODAY', label: 'Follow-up today' },
    { value: 'TOMORROW', label: 'Follow-up tomorrow' },
    { value: 'NONE', label: 'No follow-up set' },
];
export const CALLS_MADE = [
    { value: '', label: 'Any calls made' },
    { value: '0', label: 'Not called yet' },
    { value: '1-2', label: 'Called 1–2 times' },
    { value: '3+', label: 'Called 3+ times' },
];
// Rating choices: the Director's own rating words (TEMPS, editable in
// Stages & ratings), then 3+ stars and Not rated.
export const ratingChoices = (temps = []) => [
    { value: '', label: 'Any rating' },
    ...temps.map(t => ({ value: t.id, label: t.label })),
    { value: 'STAR3', label: '3+ stars' },
    { value: 'NONE', label: 'Not rated' },
];
export const SORTS = [
    { value: 'RECENT', label: 'Latest activity first' },
    { value: 'OLDEST_CALL', label: 'Longest without a call' },
    { value: 'SCORE', label: 'UNSAT score, high to low' },
    { value: 'FOLLOW', label: 'Follow-up date' },
    { value: 'NEWEST', label: 'Newest added' },
];
export const EMPTY = { lastCall: '', follow: '', calls: '', rating: '', scoreMin: '', scoreMax: '', source: '', cls: '', sort: 'RECENT' };
export const activeCount = (x = {}) => ['lastCall', 'follow', 'calls', 'rating', 'scoreMin', 'scoreMax', 'source', 'cls'].filter(k => x[k] !== '' && x[k] != null).length;

const isOpen = (l, stageOpen) => (stageOpen ? stageOpen(l.stage || 'NEW') : true);
export const followDay = (l) => (l?.nextFollowUp ? String(l.nextFollowUp).slice(0, 10) : '');

export const matches = (l, x = EMPTY, now = Date.now(), stageOpen = null) => {
    const d = daysSinceCall(l, now);
    const n = Number(l.callCount || 0);
    if (x.lastCall === 'NEVER' && (d !== null || n > 0)) return false;
    if (x.lastCall === 'TODAY' && d !== 0) return false;
    // "Not called for 3+ days": open leads only, counting never-called leads
    // added 3+ days ago too (they have waited just as long).
    if (x.lastCall === 'NOT3' || x.lastCall === 'NOT7') {
        const lim = x.lastCall === 'NOT3' ? 3 : 7;
        if (!isOpen(l, stageOpen)) return false;
        const waited = d !== null ? d : Math.floor((startOfDay(now) - startOfDay(msOf(l.createdAt) || now)) / DAY);
        if (waited < lim) return false;
    }
    const f = followDay(l), today = ymd(now), tomorrow = ymd(now + DAY);
    if (x.follow === 'OVERDUE' && !(f && f < today && isOpen(l, stageOpen))) return false;
    if (x.follow === 'TODAY' && f !== today) return false;
    if (x.follow === 'TOMORROW' && f !== tomorrow) return false;
    if (x.follow === 'NONE' && f) return false;
    if (x.calls === '0' && n !== 0) return false;
    if (x.calls === '1-2' && (n < 1 || n > 2)) return false;
    if (x.calls === '3+' && n < 3) return false;
    const temp = String(l.temperature || '').toUpperCase();
    if (x.rating && x.rating !== 'STAR3' && x.rating !== 'NONE' && temp !== String(x.rating).toUpperCase()) return false;
    if (x.rating === 'STAR3' && Number(l.stars || 0) < 3) return false;
    if (x.rating === 'NONE' && (temp || Number(l.stars || 0) > 0)) return false;
    const s = scoreOf(l);
    if (x.scoreMin !== '' && x.scoreMin != null && (s === null || s < Number(x.scoreMin))) return false;
    if (x.scoreMax !== '' && x.scoreMax != null && (s === null || s > Number(x.scoreMax))) return false;
    if (x.source && (l.uploadName || l.source || '') !== x.source) return false;
    if (x.cls && String(l.currentClass || '') !== x.cls) return false;
    return true;
};

export const sortLeads = (list, sort = 'RECENT') => {
    const a = list.slice();
    const act = (l) => msOf(l.lastCallAt) || msOf(l.createdAt);
    if (sort === 'OLDEST_CALL') return a.sort((x, y) => (msOf(x.lastCallAt) || msOf(x.createdAt)) - (msOf(y.lastCallAt) || msOf(y.createdAt)));
    if (sort === 'SCORE') return a.sort((x, y) => (scoreOf(y) ?? -1) - (scoreOf(x) ?? -1));
    if (sort === 'FOLLOW') return a.sort((x, y) => (followDay(x) || '9999').localeCompare(followDay(y) || '9999'));
    if (sort === 'NEWEST') return a.sort((x, y) => msOf(y.createdAt) - msOf(x.createdAt));
    return a.sort((x, y) => act(y) - act(x));
};

export const applyFilters = (list, x = EMPTY, now = Date.now(), stageOpen = null) => sortLeads(list.filter(l => matches(l, x, now, stageOpen)), x.sort);

// Choices for the Source and Class boxes, from the leads themselves.
export const choices = (list, key) => [...new Set(list.map(l => (key === 'source' ? (l.uploadName || l.source || '') : String(l[key] || ''))).filter(Boolean))].sort();

// One caller's lead book (the "check one by one" view): how many leads, by
// stage, how many waiting 3+ days, overdue follow-ups, never called.
export const callerBook = (leads = [], now = Date.now(), stageOpen = null) => {
    const open = leads.filter(l => !l.archived && isOpen(l, stageOpen));
    return {
        total: leads.filter(l => !l.archived).length,
        open: open.length,
        never: open.filter(l => !Number(l.callCount || 0)).length,
        stale3: open.filter(l => matches(l, { ...EMPTY, lastCall: 'NOT3' }, now, stageOpen)).length,
        overdue: open.filter(l => matches(l, { ...EMPTY, follow: 'OVERDUE' }, now, stageOpen)).length,
        today: open.filter(l => followDay(l) === ymd(now)).length,
    };
};

// A caller's day as a timeline: each call with the gap since the one
// before; gaps over 15 minutes are breaks (same rule as Work time).
export const dayTimeline = (calls = []) => {
    const t = calls.map(c => ({ ...c, ms: msOf(c.startedAt) })).filter(c => c.ms).sort((a, b) => a.ms - b.ms);
    return t.map((c, i) => {
        const gap = i ? Math.max(0, c.ms - t[i - 1].ms - (t[i - 1].talkSeconds || 0) * 1000) : 0;
        return { ...c, gapMin: Math.round(gap / 60000), isBreak: gap > 15 * 60000 };
    });
};
