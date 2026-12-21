// Telecalling overview for the Manager and Director, laid out like the
// TeleCRM dashboard the team already knows (Aditya, 21 Dec 2026): one strip
// of call numbers with the change from the period before, lead status by
// stage, a call report per caller (TeleCRM's columns) and outcome / hour
// charts. Reads only the calls of the period (plus the one before) and one
// count query per stage, so it stays cheap on the Firebase bill.
import React, { useEffect, useMemo, useState } from 'react';
import { Seg, Card, Empty, Avatar } from '../../components/j';
import { toMs, dayStart } from '../../components/j/util';
import { timeLabel } from '../j/data';
import { subscribeCalls, countLeadsByStage } from '../../services/teleService';
import { STAGES, STAGE, GROUPS, groupOf, RESULTS } from './constants';
import { workTime } from './workTime.js';
import { Ico, ic } from '../../components/Ico';
import CallerCheck from './CallerCheck';
import './tele.css';

const RANGES = [{ value: 'TODAY', label: 'Today', days: 1, back: 0 }, { value: 'YESTERDAY', label: 'Yesterday', days: 1, back: 1 }, { value: 'WEEK', label: '7 days', days: 7, back: 0 }, { value: 'MONTH', label: '30 days', days: 30, back: 0 }];
// The change from the period before is shown only for one day: comparing
// 7 or 30 days would read twice as many calls (Firebase bill).
const PREV = { TODAY: 'vs yesterday', YESTERDAY: 'vs the day before' };
const TEAMS = [{ value: 'TELE', label: 'Telecallers' }, { value: 'COUNSELLOR', label: 'Counsellors' }, { value: 'ALL', label: 'Everyone' }];
const teamOf = (c) => (c.kind === 'COUNSELLOR' ? 'COUNSELLOR' : c.kind === 'STAFF' ? 'STAFF' : 'TELE');
const dur = (s) => { s = Math.round(s || 0); if (s < 60) return `${s}s`; const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return h ? `${h}h ${m}m` : `${m}m`; };
const isOut = (c) => c.direction !== 'IN';
const connected = (c) => c.result === 'CONNECTED' || (c.direction === 'IN' && c.result !== 'MISSED');

// Numbers for one list of calls (unit-free, so the strip and the report share it).
const sum = (list) => {
    const out = list.filter(isOut);
    const conn = list.filter(connected);
    const talk = list.reduce((s, c) => s + (c.talkSeconds || 0), 0);
    return {
        n: list.length, conn: conn.length, notConn: out.filter(c => c.result !== 'CONNECTED').length,
        unique: new Set(list.map(c => c.teleLeadId || c.leadId || c.phone || c.studentName).filter(Boolean)).size,
        talk, avg: conn.length ? talk / conn.length : 0,
        missed: list.filter(c => c.direction === 'IN' && c.result === 'MISSED').length,
        incoming: list.filter(c => c.direction === 'IN').length,
        interested: list.filter(c => STAGE[c.stage]?.hot).length,
    };
};

const Delta = ({ now, before, good = 'up', fmt = (x) => x }) => {
    if (before == null) return null;
    const d = now - before;
    if (!d) return <span className="tc-delta" style={{ color: 'var(--muted)' }}>no change</span>;
    const up = d > 0; const ok = (good === 'up') === up;
    return <span className="tc-delta" style={{ color: ok ? 'var(--ok)' : 'var(--late)' }}>{ic(`${up ? '▲' : '▼'} ${fmt(Math.abs(d))}`)}</span>;
};

const COLS = [
    ['name', 'Caller'], ['n', 'Total calls'], ['conn', 'Connected'], ['notConn', 'Not connected'], ['unique', 'Unique leads'],
    ['talk', 'Talk time'], ['avg', 'Avg. call'], ['missed', 'Missed'], ['work', 'Working'], ['breaks', 'Breaks'], ['interested', 'Interested'], ['first', 'First call'], ['last', 'Last call'],
];

const Overview = ({ centre, people, user, onOpenLeads }) => {
    const [range, setRange] = useState('TODAY');
    const [team, setTeam] = useState('TELE');
    const [who, setWho] = useState('');
    const [sort, setSort] = useState(['n', -1]);
    const [check, setCheck] = useState('');
    const [calls, setCalls] = useState(null);
    const [counts, setCounts] = useState(null);
    const r = RANGES.find(x => x.value === range);
    // This period and the one before it, in one listener.
    const end = dayStart(Date.now()) + 864e5 - r.back * 864e5;
    const start = end - r.days * 864e5;
    const compare = !!PREV[range];
    const prevStart = compare ? start - r.days * 864e5 : start;
    useEffect(() => { setCalls(null); return subscribeCalls(centre, prevStart, setCalls); }, [centre, prevStart]);
    const [tick, setTick] = useState(0);
    useEffect(() => {
        let live = true; setCounts(null);
        countLeadsByStage(centre, STAGES.map(s => s.id), { fresh: tick > 0 }).then(c => live && setCounts(c)).catch(() => live && setCounts({}));
        return () => { live = false; };
    }, [centre, tick]);

    const v = useMemo(() => {
        const inTeam = (c) => (team === 'ALL' ? true : teamOf(c) === team) && (!who || c.byUid === who);
        const all = (calls || []).filter(inTeam);
        const cur = all.filter(c => { const t = toMs(c.startedAt) || 0; return t >= start && t < end; });
        const prev = all.filter(c => { const t = toMs(c.startedAt) || 0; return t >= prevStart && t < start; });
        // Every caller of the team shows, so one who has not started stands out.
        const by = {};
        if (!who) people.filter(p => team === 'ALL' || (team === 'COUNSELLOR') === (p.role === 'COUNSELLOR')).forEach(p => { by[p.uid] = { uid: p.uid, name: p.name, list: [] }; });
        cur.forEach(c => { (by[c.byUid] || (by[c.byUid] = { uid: c.byUid, name: c.by || 'Caller', list: [] })).list.push(c); });
        const rows = Object.values(by).map(x => { const s = sum(x.list); const w = workTime(x.list); return { ...x, ...s, work: w.active, breaks: w.breaks, first: w.first, last: w.last }; });
        const [k, dir] = sort;
        rows.sort((a, b) => (k === 'name' ? dir * String(a.name).localeCompare(String(b.name)) : dir * ((a[k] ?? -1) - (b[k] ?? -1))) || String(a.name).localeCompare(String(b.name)));
        const hours = Array.from({ length: 13 }, (_, i) => ({ h: 8 + i, n: cur.filter(c => new Date(toMs(c.startedAt)).getHours() === 8 + i).length }));
        const outcomes = RESULTS.map(x => ({ ...x, n: cur.filter(c => isOut(c) && c.result === x.id).length })).filter(x => x.n);
        const missed = cur.filter(c => c.direction === 'IN' && c.result === 'MISSED').length;
        if (missed) outcomes.push({ id: 'MISSED', label: 'Missed call from them', n: missed });
        return { cur, now: sum(cur), before: compare && calls ? sum(prev) : null, rows, hours, outcomes };
    }, [calls, people, team, who, start, end, prevStart, compare, sort]);

    const groups = useMemo(() => {
        if (!counts) return null;
        const g = Object.fromEntries(GROUPS.map(x => [x.id, 0]));
        STAGES.forEach(s => { g[groupOf(s.id)] += counts[s.id] || 0; });
        return g;
    }, [counts]);
    const totalLeads = groups ? Object.values(groups).reduce((a, b) => a + b, 0) : 0;
    const callers = people.filter(p => team === 'ALL' || (team === 'COUNSELLOR') === (p.role === 'COUNSELLOR'));

    const s = v.now, b = v.before;
    const KPIS = [
        ['📞', 'Total calls', s.n, b?.n, 'up', (x) => x],
        ['✅', 'Connected', s.conn, b?.conn, 'up', (x) => x, s.n ? `${Math.round((s.conn / s.n) * 100)}% of calls` : ''],
        ['📵', 'Not connected', s.notConn, b?.notConn, 'down', (x) => x, 'No answer, busy, off'],
        ['👥', 'Unique leads', s.unique, b?.unique, 'up', (x) => x, 'Different people called'],
        ['⏱️', 'Talk time', s.talk, b?.talk, 'up', dur, ''],
        ['🕘', 'Avg. call', s.avg, b?.avg, 'up', dur, 'Per connected call'],
    ];

    return (
        <div className="space-y-5">
            <div className="tc-bar">
                <Seg size="sm" label="Days" value={range} onChange={(x) => { setRange(x); setCheck(''); }} options={RANGES} />
                <Seg size="sm" label="Team" value={team} onChange={(x) => { setTeam(x); setWho(''); setCheck(''); }} options={TEAMS} />
                <select value={who} onChange={e => { setWho(e.target.value); setCheck(''); }} className="jb-input !w-auto !py-1.5" aria-label="Caller">
                    <option value="">All callers</option>
                    {callers.map(p => <option key={p.uid} value={p.uid}>{ic(p.name)}</option>)}
                </select>
                <span className="tc-bar-note">{ic(calls === null ? 'Loading calls…' : compare ? `Change ${PREV[range]} shown in each box` : '')}</span>
            </div>

            {/* The TeleCRM-style number strip */}
            <section className="jb-card jb-rise tc-strip" aria-label="Call numbers">
                {KPIS.map(([e, label, val, before, good, fmt, sub]) => (
                    <div key={label} className="tc-kpi">
                        <span className="tc-kpi-label"><Ico e={e} /> {ic(label)}</span>
                        <b className="tc-kpi-val">{calls === null ? '…' : ic(fmt === dur ? dur(val) : Math.round(val).toLocaleString('en-IN'))}</b>
                        <span className="tc-kpi-sub">{calls !== null && <Delta now={val} before={before} good={good} fmt={fmt === dur ? dur : (x) => Math.round(x)} />}{ic(sub ? ` ${sub}` : '')}</span>
                    </div>
                ))}
            </section>

            <Card title="Call report" sub="TeleCRM columns, one row per caller. Tap a column to sort, tap a name to check that person call by call."
                right={<span className="text-[12.5px] font-semibold" style={{ color: 'var(--muted)' }}>{ic(`${v.rows.length} callers`)}</span>}>
                {calls === null ? <div className="jb-sk h-[220px] rounded-2xl" /> : v.rows.length === 0 ? <Empty emoji="🎧">No callers or calls for this choice.</Empty> : (
                    <div className="overflow-x-auto -mx-1 px-1">
                        <table className="tc-table" style={{ minWidth: 1040 }}>
                            <thead><tr>{COLS.map(([k, h]) => (
                                <th key={k} aria-sort={sort[0] === k ? (sort[1] > 0 ? 'ascending' : 'descending') : 'none'}>
                                    <button type="button" onClick={() => setSort(([sk, sd]) => [k, sk === k ? -sd : (k === 'name' ? 1 : -1)])}>{ic(h)}{sort[0] === k ? ic(sort[1] > 0 ? ' ▲' : ' ▼') : ''}</button>
                                </th>))}</tr></thead>
                            <tbody>
                                {v.rows.map(x => (
                                    <tr key={x.uid} aria-selected={check === x.uid}>
                                        <td><button type="button" className="tc-name" onClick={() => setCheck(c => (c === x.uid ? '' : x.uid))}><Avatar name={x.name} size={28} /><span>{ic(x.name)}</span></button></td>
                                        <td className="tc-num tc-strong">{x.n}</td>
                                        <td className="tc-num" style={{ color: 'var(--ok)' }}>{x.conn}</td>
                                        <td className="tc-num">{x.notConn}</td>
                                        <td className="tc-num">{x.unique}</td>
                                        <td className="tc-num tc-strong">{dur(x.talk)}</td>
                                        <td className="tc-num">{x.conn ? dur(x.avg) : '–'}</td>
                                        <td className="tc-num" style={{ color: x.missed ? 'var(--late)' : 'inherit' }}>{x.missed}</td>
                                        <td className="tc-num">{x.n ? dur(x.work) : '–'}</td>
                                        <td className="tc-num" style={{ color: x.breaks > 3600 ? 'var(--late)' : 'inherit' }}>{x.n ? dur(x.breaks) : '–'}</td>
                                        <td className="tc-num">{x.interested}</td>
                                        <td className="tc-num tc-muted">{x.first ? timeLabel(x.first) : 'Not started'}</td>
                                        <td className="tc-num tc-muted">{x.last ? timeLabel(x.last) : '–'}</td>
                                    </tr>
                                ))}
                            </tbody>
                            {v.rows.length > 1 && (
                                <tfoot><tr>
                                    <td>Total</td><td className="tc-num">{s.n}</td><td className="tc-num">{s.conn}</td><td className="tc-num">{s.notConn}</td><td className="tc-num">{s.unique}</td>
                                    <td className="tc-num">{dur(s.talk)}</td><td className="tc-num">{s.conn ? dur(s.avg) : '–'}</td><td className="tc-num">{s.missed}</td><td /><td /><td className="tc-num">{s.interested}</td><td /><td />
                                </tr></tfoot>
                            )}
                        </table>
                    </div>
                )}
            </Card>

            {check && (() => {
                const ids = v.rows.map(x => x.uid);
                const i = Math.max(0, ids.indexOf(check));
                const p = people.find(x => x.uid === check) || { uid: check, name: v.rows[i]?.name || 'Caller', role: team === 'COUNSELLOR' ? 'COUNSELLOR' : 'TELECALLER' };
                const go = (d) => setCheck(ids[(i + d + ids.length) % ids.length]);
                return <CallerCheck key={check} person={p} calls={v.cur} multiDay={range !== 'TODAY'} user={user} pos={`${i + 1} of ${ids.length}`}
                    onPrev={() => go(-1)} onNext={() => go(1)} onClose={() => setCheck('')} />;
            })()}

            <div className="jb-grid21">
                <Card title="Lead status" sub={`All telecalling leads of this centre, by stage${totalLeads ? ` · ${totalLeads.toLocaleString('en-IN')} leads` : ''}`}
                    right={<div className="flex gap-2">
                        <button type="button" className="jb-act jb-act-line" style={{ padding: '6px 10px', fontSize: 12.5 }} onClick={() => setTick(t => t + 1)} aria-label="Refresh lead counts"><Ico e="🔄" /></button>
                        {onOpenLeads && <button type="button" className="jb-act jb-act-line" style={{ padding: '6px 12px', fontSize: 12.5 }} onClick={onOpenLeads}>Open leads ›</button>}
                    </div>}>
                    {!groups ? <div className="jb-sk h-[220px] rounded-2xl" /> : (
                        <>
                            <div className="tc-groups">
                                {GROUPS.map(g => (
                                    <div key={g.id} className="tc-group" style={{ background: g.tone }}>
                                        <span>{ic(g.label)}</span><b>{groups[g.id].toLocaleString('en-IN')}</b>
                                        <small>{totalLeads ? `${Math.round((groups[g.id] / totalLeads) * 100)}%` : '0%'}</small>
                                    </div>
                                ))}
                            </div>
                            <div className="tc-stack" aria-hidden="true">
                                {STAGES.filter(st => counts[st.id]).map(st => <span key={st.id} style={{ width: `${(counts[st.id] / Math.max(1, totalLeads)) * 100}%`, background: st.tone }} title={st.label} />)}
                            </div>
                            <ul className="tc-stages">
                                {STAGES.filter(st => counts[st.id]).sort((a, b2) => counts[b2.id] - counts[a.id]).map(st => (
                                    <li key={st.id}>
                                        <span className="tc-dot" style={{ background: st.tone }} />
                                        <span className="tc-stage-name">{ic(st.label)}</span>
                                        <span className="tc-stage-bar"><span style={{ width: `${(counts[st.id] / Math.max(1, totalLeads)) * 100}%`, background: st.tone }} /></span>
                                        <b className="tc-num">{counts[st.id].toLocaleString('en-IN')}</b>
                                    </li>
                                ))}
                                {totalLeads === 0 && <li className="tc-muted">No telecalling leads at this centre yet.</li>}
                            </ul>
                        </>
                    )}
                </Card>

                <div className="space-y-5">
                    <Card title="Call outcomes" sub={ic(RANGES.find(x => x.value === range)?.label)}>
                        {v.outcomes.length === 0 ? <p className="text-[13px]" style={{ color: 'var(--muted)' }}>No calls yet.</p> : (
                            <ul className="tc-stages">
                                {v.outcomes.sort((a, b2) => b2.n - a.n).map(o => (
                                    <li key={o.id}>
                                        <span className="tc-stage-name">{ic(o.label)}</span>
                                        <span className="tc-stage-bar"><span style={{ width: `${(o.n / Math.max(1, s.n)) * 100}%`, background: o.id === 'CONNECTED' ? 'var(--ok)' : o.id === 'MISSED' ? 'var(--late)' : 'var(--muted)' }} /></span>
                                        <b className="tc-num">{o.n}</b>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </Card>
                    <Card title="Calls by hour" sub="8 AM to 8 PM">
                        {(() => { const peak = Math.max(1, ...v.hours.map(h => h.n)); return (
                            <div className="flex items-end gap-1.5 h-[130px]">
                                {v.hours.map(h => (
                                    <div key={h.h} className="flex-1 flex flex-col items-center gap-1">
                                        <span className="text-[10.5px] tabular-nums" style={{ color: 'var(--muted)' }}>{h.n || ''}</span>
                                        <div className="w-full rounded-md jb-grow" style={{ height: `${(h.n / peak) * 90}px`, minHeight: 3, background: h.n ? 'var(--ok)' : 'var(--track)' }} />
                                        <span className="text-[10px]" style={{ color: 'var(--muted)' }}>{h.h > 12 ? h.h - 12 : h.h}</span>
                                    </div>
                                ))}
                            </div>
                        ); })()}
                    </Card>
                </div>
            </div>
        </div>
    );
};

export default Overview;
