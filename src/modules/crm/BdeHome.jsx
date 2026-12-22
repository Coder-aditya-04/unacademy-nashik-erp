// BDE home (Aditya, 14 Dec 2026): the field team's own screen in the
// board J / reel look. A BDE's job is only to fill enquiries (no quote,
// no admission, no pipeline), so this page is their whole login. It is
// about what they brought in: today, this month, how many
// visited and joined, their own enquiry list (date filled, course, the
// counsellor it went to, its status: Aditya, 22 Dec 2026), which schools work.
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { subscribeToLeads } from '../../services/leadService';
import { Tile, Card, Empty, Contact, Avatar, Count, Layer, Seg } from '../../components/j';
import { useToast } from '../../components/j/context';
import { createdMs, rangeFor, inRange, sparkBuckets, phoneOf, programLabel } from '../j/data';
import { isClosedStatus } from '../../utils/leadOptions';
import { useAcademicYear } from '../../components/AcademicYear';
import { createdInYear } from '../../utils/leadYear';
import { bdeStageOf } from '../../utils/bdeStats';
import { statusBg, statusText, filledOn, counsellorOf } from '../../utils/leadStatus';
import AddLead from './pages/AddLead';
import { Ico, ic } from '../../components/Ico';

const STAGES = {
    NEW: { l: 'Enquiry' },
    VIS: { l: 'Visited' },
    QUO: { l: 'Quote given' },
    JOIN: { l: 'Joined' },
    LOST: { l: 'Not joining' },
};
const stageOf = (l) => bdeStageOf(l, isClosedStatus);
const COLS = 'grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[92px_minmax(0,2.2fr)_minmax(0,1.1fr)_minmax(0,1.3fr)_130px_88px]';
const PAGE = 30;
const placeOf = (l) => String(l.sourceDetails?.school || l.school || l.sourceDetails?.location || l.location || '').trim() || 'Place not written';
// An enquiry belongs to the session it was made in (Aditya, 20 Dec 2026:
// last year's open enquiries no longer show when the current year is picked).
const inYear = (l, year) => createdInYear(l, year);
const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

const BdeHome = ({ userProfile }) => {
    const navigate = useNavigate();
    const toast = useToast();
    const { session: year } = useAcademicYear();
    const [leads, setLeads] = useState(null);
    const [adding, setAdding] = useState(false);
    const [filter, setFilter] = useState('ALL');
    const [q, setQ] = useState('');
    const [shown, setShown] = useState(PAGE);

    useEffect(() => subscribeToLeads(userProfile, (d) => setLeads(Array.isArray(d) ? d : [])), [userProfile]);

    const v = useMemo(() => {
        const all = (leads || []).filter(l => inYear(l, year));
        const today = rangeFor('TODAY'), month = rangeFor('MONTH');
        const by = (s) => all.filter(l => stageOf(l) === s).length;
        const joined = by('JOIN');
        const visited = all.filter(l => ['VIS', 'QUO', 'JOIN'].includes(stageOf(l))).length;
        const places = {};
        all.forEach(l => {
            const p = placeOf(l);
            places[p] = places[p] || { name: p, n: 0, joined: 0 };
            places[p].n += 1;
            if (stageOf(l) === 'JOIN') places[p].joined += 1;
        });
        const buckets = sparkBuckets('MONTH');
        return {
            all,
            today: all.filter(l => inRange(createdMs(l), today)).length,
            month: all.filter(l => inRange(createdMs(l), month)).length,
            visited, joined,
            rate: all.length ? Math.round((joined / all.length) * 100) : 0,
            places: Object.values(places).sort((a, b) => b.n - a.n).slice(0, 6),
            spark: buckets.map(b => all.filter(l => inRange(createdMs(l), b)).length),
        };
    }, [leads, year]);

    const ql = q.trim().toLowerCase();
    const list = v.all
        .filter(l => filter === 'ALL' || stageOf(l) === filter)
        .filter(l => !ql || [l.studentName, l.parentPhone, l.phone, placeOf(l)].some(x => String(x || '').toLowerCase().includes(ql)));
    const first = String(userProfile?.name || 'there').split(' ')[0];
    const maxPlace = Math.max(1, ...v.places.map(p => p.n));

    if (leads === null) return <div className="flex flex-col gap-4">{[0, 1, 2].map(i => <div key={i} className="j-sk h-36" />)}</div>;

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="min-w-0">
                    <p className="text-[13.5px]" style={{ color: 'var(--muted)' }}>{ic(new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }))}</p>
                    <h1 className="text-[30px] sm:text-[34px] font-extrabold tracking-tight leading-tight">{ic(`${greeting()}, ${first}`)}</h1>
                    <p className="text-[13.5px]" style={{ color: 'var(--muted)' }}>{ic(v.all.length ? `${v.all.length} ${v.all.length === 1 ? "enquiry" : "enquiries"} brought in${year && year !== 'ALL' ? ` in ${year}` : ''}. ${v.joined} joined.` : 'Add the first enquiry from a school visit or event.')}</p>
                </div>
                <button type="button" className="jb-act jb-act-ink !py-3 !px-5" onClick={() => setAdding(true)}><Ico e="➕" /> New enquiry</button>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <Tile tone="blue" title="Today" emoji="📥" value={<Count value={v.today} />} sub={v.today ? 'Added today' : 'Nothing added yet today'} delay={0} />
                <Tile tone="butter" title="This month" emoji="📈" value={<Count value={v.month} />} sub="Enquiries this month" spark={v.spark} delay={60} />
                <Tile tone="lilac" title="Visited the centre" emoji="🏫" value={<Count value={v.visited} />} sub={v.all.length ? `${Math.round((v.visited / v.all.length) * 100)}% of your enquiries` : 'None yet'} delay={120} />
                <Tile tone="sage" title="Joined" emoji="🎓" value={<Count value={v.joined} />} sub={`${v.rate}% became admissions`} delay={180} />
            </div>

            <Card title="🔎 My enquiries" sub="Open one to see its full timeline. Calls and WhatsApp go from your phone." delay={80}
                right={<span className="text-[12.5px] font-bold px-3 py-1.5 rounded-full" style={{ background: 'var(--cream)' }}>{ic(`${list.length} ${list.length === 1 ? 'enquiry' : 'enquiries'}`)}</span>}>
                <div className="flex flex-col gap-3">
                    <label className="flex items-center gap-2 rounded-full px-4 h-[44px]" style={{ background: 'var(--cream)', boxShadow: 'inset 0 0 0 1px var(--line)' }}>
                        <Ico e="🔎" />
                        <span className="sr-only">Search my enquiries</span>
                        <input value={q} onChange={e => { setQ(e.target.value); setShown(PAGE); }} placeholder="Name, phone or school" className="flex-1 min-w-0 bg-transparent outline-none text-[14px]" />
                    </label>
                    <div className="overflow-x-auto -mx-1 px-1">
                        <Seg label="Stage" value={filter} onChange={(f) => { setFilter(f); setShown(PAGE); }} size="sm"
                            options={[{ value: 'ALL', label: 'All' }, ...Object.entries(STAGES).map(([value, s]) => ({ value, label: s.l }))]} />
                    </div>
                    {list.length === 0 ? (
                        <Empty emoji="📥">{v.all.length ? 'No enquiry matches this filter.' : 'Your enquiries will show here. Tap New enquiry after a school visit.'}</Empty>
                    ) : (
                        <div>
                            <div className={`hidden lg:grid gap-3 px-3 py-2 text-[12px] font-bold items-center ${COLS}`} style={{ color: 'var(--muted)' }}>
                                <span>Date</span><span>Student</span><span>Course</span><span>Counsellor</span><span>Status</span><span />
                            </div>
                            <ul className="flex flex-col">
                                {list.slice(0, shown).map((l, i) => {
                                    const stage = stageOf(l);
                                    const on = filledOn(createdMs(l));
                                    const counsellor = counsellorOf(l, userProfile);
                                    const course = programLabel(l.courseInterest);
                                    const open = () => navigate(`/staff/leads/${l.id}`);
                                    return (
                                        <li key={l.id} role="link" tabIndex={0} onClick={open} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) open(); }}
                                            className={`jb-rise cursor-pointer grid gap-x-3 gap-y-2 items-center px-3 py-3 rounded-2xl hover:bg-[var(--cream)] ${COLS}`}
                                            style={{ borderTop: i ? '1px solid var(--track)' : 'none', animationDelay: `${Math.min(i, 8) * 30}ms` }}>
                                            <span className="hidden lg:block text-[12.5px] whitespace-nowrap"><b className="block">{on?.day || '—'}</b><span className="block" style={{ color: 'var(--muted)' }}>{on?.time}</span></span>
                                            <div className="flex items-center gap-3 min-w-0">
                                                <Avatar name={l.studentName} size={38} />
                                                <div className="min-w-0">
                                                    <b className="block text-[14.5px] truncate">{ic(l.studentName || 'No name')}</b>
                                                    <span className="block text-[12px] truncate" style={{ color: 'var(--muted)' }}>{ic([phoneOf(l), placeOf(l)].filter(Boolean).join(' · '))}</span>
                                                </div>
                                            </div>
                                            <span className="hidden lg:block text-[13px] font-semibold truncate">{ic(course || '—')}</span>
                                            <span className="hidden lg:block text-[13px] font-semibold truncate" style={counsellor ? undefined : { color: 'var(--muted)' }}>{ic(counsellor || 'Not given yet')}</span>
                                            <span className="justify-self-end lg:justify-self-start text-right lg:text-left min-w-0">
                                                <span className="inline-block text-[11.5px] font-bold px-2.5 py-1 rounded-full whitespace-nowrap" style={{ background: statusBg(l.status) }}>{ic(statusText(l.status))}</span>
                                                {stage !== 'NEW' && <span className="block text-[11.5px] mt-0.5 lg:pl-2.5" style={{ color: 'var(--muted)' }}>{ic(STAGES[stage].l)}</span>}
                                            </span>
                                            <span className="lg:hidden text-[12px] min-w-0" style={{ color: 'var(--muted)' }}>
                                                <span className="block truncate">{ic([on?.day, course].filter(Boolean).join(' · '))}</span>
                                                <span className="block truncate">Counsellor: <b style={{ color: 'var(--ink)' }}>{ic(counsellor || 'Not given yet')}</b></span>
                                            </span>
                                            <span className="justify-self-end" onClick={(e) => e.stopPropagation()}><Contact name={l.studentName} phone={phoneOf(l)} size="sm" /></span>
                                        </li>
                                    );
                                })}
                            </ul>
                        </div>
                    )}
                    {list.length > shown && <div className="text-center"><button type="button" onClick={() => setShown(n => n + PAGE)} className="jb-act jb-act-soft">{ic(`Show more (${list.length - shown} left)`)}</button></div>}
                </div>
            </Card>

            <Card title="📍 Schools and places" sub="Where your enquiries come from" delay={120}>
                {v.places.length === 0 ? <Empty emoji="🏫">No places yet.</Empty> : (
                    <ul className="grid sm:grid-cols-2 gap-x-8 gap-y-3">
                        {v.places.map(p => (
                            <li key={p.name}>
                                <div className="flex items-baseline justify-between gap-2 text-[13.5px]">
                                    <b className="truncate">{ic(p.name)}</b>
                                    <span className="shrink-0" style={{ color: 'var(--muted)' }}>{ic(`${p.n} · ${p.joined} joined`)}</span>
                                </div>
                                <div className="h-2 rounded-full mt-1.5 overflow-hidden" style={{ background: 'var(--cream2)' }}>
                                    <div className="h-full rounded-full" style={{ width: `${(p.n / maxPlace) * 100}%`, background: 'var(--ok)', transition: 'width .6s cubic-bezier(.65,0,.35,1)' }} />
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </Card>

            {adding && (
                <Layer>
                    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 shell-fade" style={{ background: 'rgba(17,25,21,.4)' }}>
                        <div className="max-w-2xl w-full">
                            <AddLead userProfile={userProfile} initialData={null} onClose={() => setAdding(false)} onSuccess={() => { setAdding(false); toast('📥', 'Enquiry added'); }} />
                        </div>
                    </div>
                </Layer>
            )}
        </div>
    );
};

export default BdeHome;
