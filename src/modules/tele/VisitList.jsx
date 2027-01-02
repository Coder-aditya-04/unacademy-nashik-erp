// Centre visits by day (Aditya, 2 Jan 2027: "the visit day scheduled, how can
// they check that"). Who is coming today, tomorrow and later, who was booked
// but has not been marked visited, and who came in the last 7 days. The
// Manager sees the whole centre (VisitBoard, Telecalling › Visits); a caller
// sees their own leads (Calling queue › Visits).
import React, { useEffect, useMemo, useState } from 'react';
import { Card, Contact, Empty, Tile, Count } from '../../components/j';
import { Ico, ic } from '../../components/Ico';
import { dateLabel } from '../j/data';
import { fetchTeleLeads } from '../../services/teleService';
import { useMinute } from '../../components/j/useMinute';
import { STAGE } from './constants';
import { visitBuckets, visitDays, visitOn } from './leadFilters';
import { LeadHistory } from './TeleCrm';

const dayText = (d) => (d ? dateLabel(new Date(`${d}T00:00:00`).getTime()) : 'No date');
const clock = (t) => { const [h, m] = String(t).split(':').map(Number); return Number.isFinite(h) && Number.isFinite(m) ? `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` : ''; };
const GROUPS = [
    { id: 'TODAY', label: 'Today', e: '📅', tone: 'butter', empty: 'No visits booked for today.' },
    { id: 'TOMORROW', label: 'Tomorrow', e: '🗓️', tone: 'blue', empty: 'No visits booked for tomorrow.' },
    { id: 'LATER', label: 'Later', e: '🗓️', tone: 'lilac', empty: 'No later visits booked.' },
    { id: 'PAST', label: 'Day passed, not marked', e: '⚠️', tone: 'coral', empty: 'Nobody is waiting here.' },
    { id: 'CAME', label: 'Visited, last 7 days', e: '✅', tone: 'sage', empty: 'No visits marked in the last 7 days.' },
];

export const VisitList = ({ leads, onOpen, showCaller = false }) => {
    const now = useMinute();
    const [pick, setPick] = useState('TODAY');
    const b = useMemo(() => visitBuckets(leads || [], now), [leads, now]);
    const g = GROUPS.find(x => x.id === pick);
    const list = b[pick];
    return (
        <div className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                {GROUPS.map((x, i) => <Tile key={x.id} tone={x.tone} emoji={x.e} title={x.label} value={<Count value={b[x.id].length} />} sub={pick === x.id ? 'Shown below' : 'Tap to see'} delay={i * 40} onClick={() => setPick(x.id)} />)}
            </div>
            <Card title={`${g.label} · ${list.length}`} sub={pick === 'PAST' ? 'Call them: book a new day, or ask the counsellor to mark the visit.' : undefined}>
                {list.length === 0 ? <Empty emoji="🗓️">{g.empty}</Empty> : (
                    <ul className="space-y-1.5">
                        {list.map(l => {
                            const v = visitOn(l);
                            return (
                                <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl px-3 py-2.5" style={{ background: 'var(--cream)' }}>
                                    <span className="w-[84px] shrink-0 text-[13px] font-bold tabular-nums">{ic(pick === 'CAME' ? dayText(visitDays(l).at(-1)) : dayText(v.day))}<span className="block text-[12px] font-semibold" style={{ color: 'var(--muted)' }}>{ic(pick === 'CAME' ? '' : v.time ? clock(v.time) : 'Any time')}</span></span>
                                    <button type="button" className="flex-1 min-w-[170px] text-left" onClick={() => onOpen(l)}>
                                        <b className="block text-[14px] hover:underline">{ic(l.studentName || l.phone)}</b>
                                        <span className="block text-[12px]" style={{ color: 'var(--muted)' }}>{ic([l.phone, STAGE[l.stage]?.label, l.counsellorName ? `meets ${l.counsellorName}` : 'no counsellor picked', showCaller ? `booked by ${l.assignedToName || 'nobody'}` : ''].filter(Boolean).join(' · '))}</span>
                                    </button>
                                    <Contact name={l.studentName} phone={l.phone} size="sm" message={`Namaste, this is Unacademy Nashik. Your centre visit is on ${dayText(v.day)}${v.time ? ` at ${clock(v.time)}` : ''}.`} />
                                </li>
                            );
                        })}
                    </ul>
                )}
            </Card>
        </div>
    );
};

const STAGES_READ = ['VISIT_SCHEDULED', 'VISIT_RESCHEDULED', 'VISIT_AGREED', 'VISIT_PENDING'];
export const VisitBoard = ({ centre, user }) => {
    const [rows, setRows] = useState(null);
    const [err, setErr] = useState(false);
    const [tick, setTick] = useState(0);
    const [caller, setCaller] = useState('');
    const [cn, setCn] = useState('');
    const [hist, setHist] = useState(null);
    useEffect(() => {
        let live = true;
        setRows(null); setErr(false);
        Promise.all(STAGES_READ.map((stage, i) => fetchTeleLeads({ centerId: centre, stage }, { fresh: tick > 0 && i === 0 })))
            .then(r => live && setRows(r.flat().filter(l => !l.archived))).catch(e => { console.error('visits', e); if (live) { setRows([]); setErr(true); } });
        return () => { live = false; };
    }, [centre, tick]);
    const names = (k) => [...new Set((rows || []).map(l => l[k]).filter(Boolean))].sort();
    const shown = useMemo(() => (rows || []).filter(l => (!caller || l.assignedToName === caller) && (!cn || l.counsellorName === cn)), [rows, caller, cn]);
    return (
        <div className="space-y-4">
            {hist && <LeadHistory lead={hist} user={user} onClose={() => setHist(null)} />}
            <div className="flex flex-wrap items-center gap-2">
                <select value={caller} onChange={e => setCaller(e.target.value)} className="jb-input !w-auto" aria-label="Booked by"><option value="">Booked by anyone</option>{names('assignedToName').map(n => <option key={n}>{n}</option>)}</select>
                <select value={cn} onChange={e => setCn(e.target.value)} className="jb-input !w-auto" aria-label="Counsellor"><option value="">Every counsellor</option>{names('counsellorName').map(n => <option key={n}>{n}</option>)}</select>
                <button type="button" className="jb-act jb-act-line" onClick={() => setTick(t => t + 1)}><Ico e="🔄" /> Refresh</button>
            </div>
            {err && <p className="rounded-2xl p-3 text-[13.5px] font-semibold" style={{ background: 'var(--latebg)' }}>Could not load the visits. Check the internet and press Refresh.</p>}
            {rows === null ? <div className="jb-sk h-[320px] rounded-3xl" /> : !err && <VisitList leads={shown} showCaller onOpen={setHist} />}
        </div>
    );
};
