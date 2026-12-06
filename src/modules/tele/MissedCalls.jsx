// Missed calls (Aditya, 6 Dec 2026): a parent rang a staff phone and nobody
// picked up. The app saves these from the phone's call log for numbers that
// are already in the ERP (callTracker.syncIncoming). This page shows who
// missed each one and whether anyone has rung back since, so the Manager
// can follow up. Counsellors and telecallers see their own phone's calls;
// a Manager sees their centre; the Director sees everyone.
import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, onSnapshot, query, Timestamp, where } from 'firebase/firestore';
import { db } from '../../firebase';
import { Card, Contact, Empty, Seg, Tile, Count, Avatar } from '../../components/j';
import { DAY, dayStart, toMs } from '../../components/j/util';
import { Ico, ic } from '../../components/Ico';
import { normaliseRole } from '../../utils/navItems';
import { centreIds } from '../../services/scope';

const RANGES = [{ value: '1', label: 'Today' }, { value: '3', label: '3 days' }, { value: '7', label: '7 days' }];
const SHOW = [{ value: 'OPEN', label: 'Not called back' }, { value: 'ALL', label: 'All missed' }];
const ten = (p) => String(p || '').replace(/\D/g, '').slice(-10);
const when = (ms) => {
    const d = new Date(ms);
    const day = dayStart(ms) === dayStart() ? 'Today' : dayStart(ms) === dayStart() - DAY ? 'Yesterday' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    return `${day}, ${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;
};
const ago = (ms) => {
    const m = Math.max(1, Math.round((Date.now() - ms) / 60000));
    return m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`;
};

const MissedCalls = ({ userProfile }) => {
    const role = normaliseRole(userProfile?.role);
    const boss = role === 'DIRECTOR' || role === 'MANAGER';
    const [calls, setCalls] = useState(null);
    const [days, setDays] = useState('3');
    const [show, setShow] = useState('OPEN');
    const [who, setWho] = useState('');

    useEffect(() => {
        setCalls(null);
        const since = Timestamp.fromMillis(dayStart() - (Number(days) - 1) * DAY);
        const parts = [where('startedAt', '>=', since)];
        if (!boss) parts.push(where('byUid', '==', userProfile?.uid || '-'));
        else if (role === 'MANAGER') parts.push(where('centerId', 'in', centreIds(String(userProfile?.centerId || 'UN_COLLEGE').toUpperCase())));
        return onSnapshot(query(collection(db, 'calls'), ...parts),
            (s) => setCalls(s.docs.map(d => ({ id: d.id, ...d.data() }))),
            (e) => { console.error('missed calls', e); setCalls([]); });
    }, [days, boss, role, userProfile?.uid, userProfile?.centerId]);

    const v = useMemo(() => {
        const all = (calls || []).map(c => ({ ...c, ms: toMs(c.startedAt) || 0, p: ten(c.phone) }));
        const missed = all.filter(c => c.direction === 'IN' && c.result === 'MISSED')
            .map(c => {
                // Any later call with this number, by anyone we can see, counts as a call back.
                const back = all.filter(o => o.p === c.p && o.ms > c.ms && !(o.direction === 'IN' && o.result === 'MISSED'))
                    .sort((a, b) => a.ms - b.ms)[0] || null;
                return { ...c, back };
            })
            .sort((a, b) => Number(!!a.back) - Number(!!b.back) || b.ms - a.ms);
        const people = [...new Map(missed.map(c => [c.byUid, c.by || 'Staff'])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
        const open = missed.filter(c => !c.back);
        const shown = missed.filter(c => (show === 'ALL' || !c.back) && (!who || c.byUid === who));
        const backed = missed.filter(c => c.back);
        const avgBack = backed.length ? Math.round(backed.reduce((s, c) => s + (c.back.ms - c.ms), 0) / backed.length / 60000) : null;
        return { missed, open, shown, people, backed, avgBack };
    }, [calls, show, who]);

    return (
        <div className="flex flex-col gap-5">
            <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4 jb-rise">
                <div>
                    <h2 className="jb-h text-[32px] sm:text-[42px] leading-tight">Missed calls</h2>
                    <p className="jb-sub text-[14.5px] mt-1">{ic(boss ? 'Parents who rang a staff phone and nobody picked up. Call back the red ones first.' : 'Parents who rang your phone while you were busy. Call them back.')}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Seg size="sm" label="Days" options={RANGES} value={days} onChange={setDays} />
                    <Seg size="sm" label="Show" options={SHOW} value={show} onChange={setShow} pillBg="var(--ink)" onInk="var(--on-ink)" />
                </div>
            </div>

            <div className="jb-grid4">
                <Tile tone="coral" emoji="📵" title="Not called back" value={<Count value={v.open.length} />} sub={v.open.length ? `Oldest waiting ${ago(Math.min(...v.open.map(c => c.ms)))}` : 'All done'} onClick={v.open.length ? () => setShow('OPEN') : undefined} />
                <Tile tone="sage" emoji="✅" title="Called back" value={<Count value={v.backed.length} />} sub={v.avgBack != null ? `On average after ${v.avgBack < 60 ? `${v.avgBack} min` : `${Math.round(v.avgBack / 60)} h`}` : 'None yet'} delay={60} />
                <Tile tone="butter" emoji="☎️" title="Missed in all" value={<Count value={v.missed.length} />} sub={RANGES.find(r => r.value === days)?.label} delay={120} />
                <Tile tone="blue" emoji="👥" title={boss ? 'Staff who missed' : 'Your phone'} value={<Count value={boss ? v.people.length : v.missed.length} />} sub={boss ? 'Pick one below to see theirs' : 'Missed calls on this phone'} delay={180} />
            </div>

            <Card title={show === 'OPEN' ? 'Waiting for a call back' : 'Every missed call'} sub="Only numbers already in the ERP are listed. The list fills in when the app is opened on that phone."
                right={boss && v.people.length > 1 ? (
                    <select value={who} onChange={e => setWho(e.target.value)} className="jb-act jb-act-line" aria-label="Staff">
                        <option value="">Everyone</option>
                        {v.people.map(([uid, n]) => <option key={uid} value={uid}>{ic(n)}</option>)}
                    </select>
                ) : null}>
                {calls === null ? <div className="jb-sk h-40 rounded-2xl" /> : v.shown.length === 0 ? (
                    <Empty emoji="🎉">{show === 'OPEN' ? 'Every missed call has been called back.' : 'No missed calls in this time.'}</Empty>
                ) : (
                    <ul className="flex flex-col gap-2">
                        {v.shown.map(c => {
                            const link = c.leadId ? `/staff/leads/${c.leadId}` : null;
                            return (
                                <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl px-3 py-2.5" style={{ background: c.back ? 'var(--cream)' : 'var(--t-coral)' }}>
                                    <Avatar name={c.studentName || c.p} size={34} />
                                    <div className="min-w-0 flex-1">
                                        <b className="block text-[14px] truncate">{link ? <Link to={link} className="hover:underline">{ic(c.studentName || 'Parent')}</Link> : ic(c.studentName || 'Parent')}</b>
                                        <span className="block text-[12px]" style={{ color: 'var(--sub)' }}>{ic(`${when(c.ms)} · ${c.p}${boss ? ` · rang ${c.by || 'staff'}` : ''}`)}</span>
                                    </div>
                                    {c.back ? (
                                        <span className="text-[12px] font-semibold px-2.5 py-1 rounded-full" style={{ background: 'var(--t-sage)' }}>
                                            <Ico e="✅" /> {ic(`Called back by ${c.back.by || 'staff'} · ${when(c.back.ms)}${c.back.result === 'CONNECTED' || (c.back.talkSeconds || 0) > 0 ? '' : ' (no answer)'}`)}
                                        </span>
                                    ) : (
                                        <span className="text-[12px] font-bold px-2.5 py-1 rounded-full" style={{ background: 'var(--panel)', color: 'var(--late, #B4442A)' }}>
                                            <Ico e="⏰" /> {ic(`Waiting ${ago(c.ms)}`)}
                                        </span>
                                    )}
                                    <Contact name={c.studentName} phone={c.p} size="sm" message={`Namaste, this is Unacademy Nashik. We missed your call about ${c.studentName || 'the admission'}.`} />
                                </li>
                            );
                        })}
                    </ul>
                )}
            </Card>
        </div>
    );
};

export default MissedCalls;
