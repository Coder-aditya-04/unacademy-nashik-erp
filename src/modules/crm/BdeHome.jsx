// BDE home (Aditya, 14 Dec 2026): the field team's own screen in the
// board J / reel look. A BDE brings enquiries from schools and events, so
// the page is about what they brought in: today, this month, how many
// visited and joined, which schools work, and their own enquiry list.
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { subscribeToLeads } from '../../services/leadService';
import { Tile, Card, Empty, Contact, Avatar, Count, Layer, Seg } from '../../components/j';
import { useToast } from '../../components/j/context';
import { createdMs, rangeFor, inRange, sparkBuckets, phoneOf, programLabel, ago } from '../j/data';
import { isClosedStatus } from '../../utils/leadOptions';
import { useAcademicYear } from '../../components/AcademicYear';
import { sessionFor, currentSessionKey } from '../../utils/academicYear';
import AddLead from './pages/AddLead';
import { Ico, ic } from '../../components/Ico';

const STAGES = {
    NEW: { l: 'Enquiry', bg: 'var(--t-blue)' },
    VIS: { l: 'Visited', bg: 'var(--t-lilac, var(--t-blue))' },
    QUO: { l: 'Quote given', bg: 'var(--t-butter)' },
    JOIN: { l: 'Joined', bg: 'var(--t-sage)' },
    LOST: { l: 'Not joining', bg: 'var(--cream2)' },
};
const stageOf = (l) => {
    if (l.admissionId || ['CONVERTED', 'TOKEN_PAID', 'UNDER_VERIFICATION', 'ADMISSION_TAKEN'].includes(l.status)) return 'JOIN';
    if (isClosedStatus(l.status)) return 'LOST';
    if (Number(l.budgetQuoted) > 0 || (l.timeline || []).some(t => t.type === 'QUOTE')) return 'QUO';
    if (['VISITED', 'COUNSELLING_DONE'].includes(l.status) || (l.timeline || []).some(t => t.type === 'VISIT')) return 'VIS';
    return 'NEW';
};
const placeOf = (l) => String(l.sourceDetails?.school || l.school || l.sourceDetails?.location || l.location || '').trim() || 'Place not written';
const inYear = (l, year) => {
    if (!year || year === 'ALL') return true;
    const ms = createdMs(l);
    if (ms && sessionFor(new Date(ms)).key === year) return true;
    return year === currentSessionKey() && !isClosedStatus(l.status) && !l.admissionId;
};
const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

const BdeHome = ({ userProfile }) => {
    const navigate = useNavigate();
    const toast = useToast();
    const { session: year } = useAcademicYear();
    const [leads, setLeads] = useState(null);
    const [adding, setAdding] = useState(false);
    const [filter, setFilter] = useState('ALL');
    const [q, setQ] = useState('');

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

            <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-4 items-start">
                <Card title="🔎 My enquiries" sub="Open one to see its full timeline. Calls and WhatsApp go from your phone." delay={80}
                    right={<span className="text-[12.5px] font-bold px-3 py-1.5 rounded-full" style={{ background: 'var(--cream)' }}>{ic(`${list.length} shown`)}</span>}>
                    <div className="flex flex-col gap-3">
                        <label className="flex items-center gap-2 rounded-full px-4 h-[44px]" style={{ background: 'var(--cream)', boxShadow: 'inset 0 0 0 1px var(--line)' }}>
                            <Ico e="🔎" />
                            <span className="sr-only">Search my enquiries</span>
                            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Name, phone or school" className="flex-1 min-w-0 bg-transparent outline-none text-[14px]" />
                        </label>
                        <div className="overflow-x-auto -mx-1 px-1">
                            <Seg label="Stage" value={filter} onChange={setFilter} size="sm"
                                options={[{ value: 'ALL', label: 'All' }, ...Object.entries(STAGES).map(([value, s]) => ({ value, label: s.l }))]} />
                        </div>
                        {list.length === 0 ? (
                            <Empty emoji="📥">{v.all.length ? 'No enquiry matches this filter.' : 'Your enquiries will show here. Tap New enquiry after a school visit.'}</Empty>
                        ) : (
                            <ul className="flex flex-col gap-2">
                                {list.slice(0, 60).map((l, i) => {
                                    const s = STAGES[stageOf(l)];
                                    return (
                                        <li key={l.id} className="jb-rise flex items-center gap-3 rounded-[18px] px-3 py-2.5" style={{ background: 'var(--panel)', boxShadow: '0 0 0 1px var(--line)', animationDelay: `${Math.min(i, 10) * 25}ms` }}>
                                            <Avatar name={l.studentName} size={40} />
                                            <button type="button" onClick={() => navigate(`/staff/leads/${l.id}`)} className="flex-1 min-w-0 text-left">
                                                <b className="block text-[14.5px] truncate">{ic(l.studentName || 'Unknown')}</b>
                                                <span className="block text-[12.5px] truncate" style={{ color: 'var(--muted)' }}>{ic([placeOf(l), programLabel(l.courseInterest), ago(createdMs(l))].filter(Boolean).join(' · '))}</span>
                                            </button>
                                            <span className="hidden sm:inline text-[12px] font-bold px-2.5 py-1 rounded-full shrink-0" style={{ background: s.bg }}>{ic(s.l)}</span>
                                            <Contact name={l.studentName} phone={phoneOf(l)} />
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                        {list.length > 60 && <p className="text-[12.5px] text-center" style={{ color: 'var(--muted)' }}>{ic(`Showing the newest 60 of ${list.length}. Search to find the rest.`)}</p>}
                    </div>
                </Card>

                <div className="flex flex-col gap-4 min-w-0">
                    <Card title="📍 Schools and places" sub="Where your enquiries come from" delay={120}>
                        {v.places.length === 0 ? <Empty emoji="🏫">No places yet.</Empty> : (
                            <ul className="flex flex-col gap-3">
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
                    <Card title="🧭 Quick links" delay={160}>
                        <div className="grid grid-cols-2 gap-2.5">
                            <button type="button" className="jb-act jb-act-soft justify-center !py-3" onClick={() => navigate('/staff/calculator')}><Ico e="📊" /> Fee quote</button>
                            <button type="button" className="jb-act jb-act-soft justify-center !py-3" onClick={() => navigate('/staff/leads')}><Ico e="🎓" /> Pipeline</button>
                        </div>
                    </Card>
                </div>
            </div>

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
