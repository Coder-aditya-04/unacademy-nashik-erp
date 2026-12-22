// Which team a call belongs to, and one row per caller, for the Telecalling
// Overview and Calls tabs. The team is the caller's own (their login's role),
// never how the call was logged: a counsellor's calls from the calling queue
// and from the call button used to land in two different teams, so the same
// person showed twice with different totals (Aditya, 22 Dec 2026).
export const OFF = 'SWITCHED_OFF';

export const teamOfRole = (role) => {
    const r = String(role || '').trim().toUpperCase();
    if (!r) return null;
    if (r === 'TELECALLER') return 'TELE';
    return ['COUNSELLOR', 'COUNSELOR', 'STAFF'].includes(r) ? 'COUNSELLOR' : 'STAFF';
};

// staff: every login as { [uid]: { name, role, active } }. A login that is
// gone falls back to what was saved on the call.
export const teamOfCall = (c, staff = {}) => teamOfRole(staff[c.byUid]?.role) || teamOfRole(c.role)
    || (c.kind === 'COUNSELLOR' ? 'COUNSELLOR' : c.kind === 'STAFF' ? 'STAFF' : 'TELE');

// One group per caller. `people` (callers switched on now) are listed even
// with no calls, so one who has not started stands out. Calls of switched-off
// logins go into a single last line, so the totals still add up.
export const groupByCaller = (calls, { people = [], staff = {}, team = 'ALL' } = {}) => {
    const by = {};
    people.filter(p => team === 'ALL' || teamOfRole(p.role) === team).forEach(p => { by[p.uid] = { uid: p.uid, name: p.name, list: [] }; });
    calls.forEach(c => {
        const off = staff[c.byUid]?.active === false;
        const uid = off ? OFF : c.byUid;
        (by[uid] || (by[uid] = { uid, name: off ? 'Switched-off logins' : staff[uid]?.name || c.by || 'Caller', list: [] })).list.push(c);
    });
    return Object.values(by);
};

/* One sum for every Telecalling screen (Overview, Calls & recordings and the
   caller-by-caller check). Each used to add up its own way, so the same person
   showed different numbers from tab to tab (Aditya, 22 Dec 2026). */
const isOut = (c) => c.direction !== 'IN';
export const isMissed = (c) => c.direction === 'IN' && c.result === 'MISSED';
// Answered, by the parent or, for a call from them, by us. Talk time read from
// the phone's call log counts too: when it arrives after the form was saved as
// "No answer", only the talk time on the call is corrected.
export const isConnected = (c) => c.result === 'CONNECTED' || (c.direction === 'IN' && c.result !== 'MISSED') || (c.talkSource === 'calllog' && c.talkSeconds > 0);

export const callTotals = (list, isHot = () => false) => {
    const conn = list.filter(isConnected).length;
    const talk = list.reduce((s, c) => s + (Number(c.talkSeconds) || 0), 0);
    return {
        n: list.length, conn, notConn: list.filter(c => isOut(c) && !isConnected(c)).length,
        unique: new Set(list.map(c => c.teleLeadId || c.leadId || c.phone || c.studentName).filter(Boolean)).size,
        talk, avg: conn ? talk / conn : 0,
        missed: list.filter(isMissed).length,
        interested: list.filter(c => isHot(c.stage)).length,
        recorded: list.filter(c => c.recordingPath).length,
    };
};

// 45s, 14m, 2h 5m.
export const talkLabel = (s) => {
    s = Math.round(s || 0);
    if (s < 60) return `${s}s`;
    const m = Math.round(s / 60);
    return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
};
