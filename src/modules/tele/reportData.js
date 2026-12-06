// Pure numbers behind the TeleCRM-style reports (Reports.jsx).
import { groupOf, RESULT } from './constants.js';
import { toMs } from '../../components/j/util.js';

export const groupCounts = (leads = []) => {
    const m = { FRESH: 0, ACTIVE: 0, WON: 0, LOST: 0 };
    leads.forEach(l => { m[groupOf(l.stage)] += 1; });
    return m;
};

const calls = (l) => (l.activity || []).filter(a => a.type === 'CALL');

export const callingSplit = (leads = []) => {
    const out = { connected: 0, attempted: 0, pending: 0 };
    leads.forEach(l => {
        const cs = calls(l);
        if (cs.some(a => a.result === 'CONNECTED') || l.lastResult === 'CONNECTED' || (l.connectedCalls || 0) > 0) out.connected += 1;
        else if (cs.length || (l.callCount || 0) > 0) out.attempted += 1;
        else out.pending += 1;
    });
    return out;
};

export const lostReasonRows = (leads = []) => {
    const m = {};
    leads.filter(l => groupOf(l.stage) === 'LOST').forEach(l => { const r = l.lostReason || 'Unknown Reason'; m[r] = (m[r] || 0) + 1; });
    return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([r, n]) => [r, n, '#D8734F']);
};

export const resultRows = (leads = []) => {
    const m = {};
    leads.forEach(l => calls(l).forEach(a => { m[a.result] = (m[a.result] || 0) + 1; }));
    return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([r, n]) => [`${RESULT[r]?.label || r}`, n, r === 'CONNECTED' ? 'var(--ok)' : '#9AA7B4']);
};

const ymdOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export const followUpRows = (leads = [], now = Date.now()) => {
    const today = ymdOf(now);
    const by = {};
    const row = (n) => (by[n] = by[n] || { name: n, late: 0, today: 0, upcoming: 0, done: 0 });
    leads.forEach(l => {
        const who = l.assignedToName || 'Not given to anyone';
        const due = String(l.nextFollowUp || '').slice(0, 10);
        if (due && groupOf(l.stage) !== 'LOST' && groupOf(l.stage) !== 'WON') {
            const r = row(who);
            if (due < today) r.late += 1; else if (due === today) r.today += 1; else r.upcoming += 1;
        }
        // A promise kept: a later call on or after the date given in an earlier call.
        let promised = '';
        (l.activity || []).forEach(a => {
            const at = toMs(a.at);
            if (a.type === 'CALL' && promised && at && ymdOf(at) >= promised) { row(a.by || who).done += 1; promised = ''; }
            if (a.type === 'CALL' && a.nextFollowUp) promised = String(a.nextFollowUp).slice(0, 10);
        });
    });
    return Object.values(by).sort((a, b) => b.late - a.late || b.today - a.today);
};
