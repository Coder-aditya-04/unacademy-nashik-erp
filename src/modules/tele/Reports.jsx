// TeleCRM-style reports (6 Dec 2026): Fresh / Active / Won / Lost totals,
// simple bar lists (lost reasons, call results), calling progress and the
// follow-ups table per caller. Pure display: callers pass the leads.
import React from 'react';
import { Ico, ic } from '../../components/Ico';
import { GROUPS } from './constants';
import { groupCounts, callingSplit, followUpRows } from './reportData';

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);


export const GroupTotals = ({ leads = [], onPick, picked }) => {
    const m = groupCounts(leads);
    return (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" aria-label="Leads by group">
            {GROUPS.map(g => (
                <button key={g.id} type="button" disabled={!onPick} aria-pressed={picked === g.id} onClick={() => onPick?.(picked === g.id ? '' : g.id)}
                    className="rounded-2xl px-3.5 py-2.5 text-left press" style={{ background: g.tone, outline: picked === g.id ? '2px solid var(--ink)' : 'none' }}>
                    <span className="block text-[12px] font-bold" style={{ color: 'var(--sub)' }}>{ic(g.label)}</span>
                    <b className="text-[22px] tabular-nums leading-tight">{ic(m[g.id])}</b>
                    <span className="text-[12px] ml-1.5" style={{ color: 'var(--sub)' }}>{ic(`${pct(m[g.id], leads.length)}%`)}</span>
                </button>
            ))}
        </div>
    );
};

// rows: [[label, n, colour?]]
export const BarList = ({ rows, empty = 'Nothing yet.' }) => {
    const total = rows.reduce((s, r) => s + r[1], 0);
    const peak = Math.max(1, ...rows.map(r => r[1]));
    if (!total) return <p className="text-[13px] py-3" style={{ color: 'var(--muted)' }}>{ic(empty)}</p>;
    return (
        <ul className="flex flex-col gap-2">
            {rows.filter(r => r[1] > 0).map(([label, n, colour]) => (
                <li key={label} className="grid items-center gap-2" style={{ gridTemplateColumns: 'minmax(110px, 38%) 1fr auto' }}>
                    <span className="text-[13px] truncate">{ic(label)}</span>
                    <span className="h-[10px] rounded-full overflow-hidden" style={{ background: 'var(--track)' }}>
                        <span className="block h-full rounded-full jb-grow" style={{ width: `${(n / peak) * 100}%`, background: colour || 'var(--ok)' }} />
                    </span>
                    <span className="text-[12.5px] tabular-nums font-bold">{ic(n)} <span style={{ color: 'var(--muted)', fontWeight: 400 }}>{ic(`${pct(n, total)}%`)}</span></span>
                </li>
            ))}
        </ul>
    );
};

// TeleCRM's "Campaign calling report": connected / attempted / not called yet.

export const CallingProgress = ({ leads = [] }) => {
    const s = callingSplit(leads);
    const n = leads.length || 1;
    const done = s.connected + s.attempted;
    const parts = [['Connected', s.connected, 'var(--ok)'], ['Tried, not connected', s.attempted, '#E2BE4E'], ['Not called yet', s.pending, 'var(--track)']];
    return (
        <div>
            <div className="flex items-baseline gap-2 mb-2">
                <b className="text-[26px] tabular-nums">{ic(`${pct(done, leads.length)}%`)}</b>
                <span className="text-[13px]" style={{ color: 'var(--muted)' }}>{ic(`of ${leads.length} leads called at least once`)}</span>
            </div>
            <div className="flex h-[14px] rounded-full overflow-hidden" role="img" aria-label={parts.map(p => `${p[0]} ${p[1]}`).join(', ')}>
                {parts.map(([l, k, c]) => (k ? <span key={l} style={{ width: `${(k / n) * 100}%`, background: c }} /> : null))}
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[12.5px]">
                {parts.map(([l, k, c]) => <span key={l} className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: c }} />{ic(l)} <b className="tabular-nums">{ic(k)}</b></span>)}
            </div>
        </div>
    );
};



// Follow-ups per caller: Late / Today / Upcoming, and Done (a call made on or
// after a promised date). Promised dates are "YYYY-MM-DD" or "YYYY-MM-DD HH:mm".

export const FollowUps = ({ leads = [], people = [] }) => {
    // Every caller of the centre or campaign gets a row, even with nothing
    // promised yet (Aditya, 19 Dec 2026: Harun was missing).
    const got = followUpRows(leads);
    const seen = new Set(got.map(r => r.name));
    const rows = [...got, ...[...new Set(people.filter(Boolean))].filter(n => !seen.has(n)).map(name => ({ name, late: 0, today: 0, upcoming: 0, done: 0 }))];
    if (!rows.length) return <p className="text-[13px] py-3" style={{ color: 'var(--muted)' }}>No call-backs promised.</p>;
    return (
        <div className="overflow-x-auto -mx-1 px-1">
            <table className="w-full text-[13px]" style={{ minWidth: 420 }}>
                <thead><tr className="text-left text-[12px]" style={{ color: 'var(--muted)' }}>{['Caller', 'Late', 'Today', 'Upcoming', 'Done'].map(h => <th key={h} className="px-2 py-1.5 font-semibold">{ic(h)}</th>)}</tr></thead>
                <tbody>{rows.map(r => (
                    <tr key={r.name} style={{ borderTop: '1px solid var(--line)' }}>
                        <td className="px-2 py-2 font-bold">{ic(r.name)}</td>
                        <td className="px-2 py-2 tabular-nums font-bold" style={{ color: r.late ? 'var(--late)' : 'inherit' }}>{ic(r.late)}</td>
                        <td className="px-2 py-2 tabular-nums">{ic(r.today)}</td>
                        <td className="px-2 py-2 tabular-nums">{ic(r.upcoming)}</td>
                        <td className="px-2 py-2 tabular-nums" style={{ color: r.done ? 'var(--ok)' : 'inherit' }}>{r.done ? <><Ico e="✅" /> {ic(r.done)}</> : '0'}</td>
                    </tr>))}</tbody>
            </table>
        </div>
    );
};
