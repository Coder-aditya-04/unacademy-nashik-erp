// L3 · Admissions pipeline (design canvas board, approved 20 Nov 2026).
// Kanban of enquiries by stage. Dragging moves a card only where that is a
// plain status change (Enquiry ↔ Visited). Quote, Admit and Not joining open
// the existing flows, so fees and roll numbers keep one code path.
import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { subscribeToLeads, addInteraction } from '../../services/leadService';
import { subscribeAdmissions } from '../../services/cacheService';
import { Seg, Tile, Card, Empty, Contact, Avatar, Count, Layer } from '../../components/j';
import { useToast } from '../../components/j/context';
import { lakh, toMs, DAY } from '../../components/j/util';
import { CENTRES, CENTRE_NAME, inCentre, createdMs, rangeFor, yearRange, inRange, sparkBuckets, phoneOf, programLabel, ago } from '../j/data';
import { normaliseRole } from '../../utils/navItems';
import AddLead from './pages/AddLead';
import { HostelFeesSheet } from '../../components/j/HostelFees';
import { Ico, ic } from '../../components/Ico';
import { isClosedStatus, useLeadOptions, closeLabel } from '../../utils/leadOptions';
import { useAcademicYear } from '../../components/AcademicYear';
import { currentSessionKey } from '../../utils/academicYear';
import { inLeadYear, isOlderOpen, callBackInYear, prevSessionKey } from './leadYear';

const COLS = [
    { id: 'ENQ', l: 'Enquiry', c: '#7E9BC0' },
    { id: 'VIS', l: 'Visited', c: '#9C8FD0' },
    { id: 'QUO', l: 'Quote sent', c: '#E2BE4E' },
    { id: 'TOK', l: 'Token paid', c: '#D8734F' },
    { id: 'ADM', l: 'Admitted', c: '#8FAE7B' },
];
// Fewer cards at first on a phone, where a column shows about four at a time
// and drawing 150 cards held the page up (25 Dec 2026).
const COL_STEP = typeof matchMedia === 'function' && matchMedia('(max-width: 1023px)').matches ? 10 : 30;
const REASONS = ['Fees too high', 'Joined another institute', 'Distance or timing', 'Not ready this year', 'Could not reach', 'Other'];

const stageOf = (l, adm) => {
    if (adm) return ['ACTIVE', 'COMPLETED'].includes(adm.status) ? 'ADM' : 'TOK';
    if (['CONVERTED', 'TOKEN_PAID', 'UNDER_VERIFICATION', 'ADMISSION_TAKEN'].includes(l.status)) return 'TOK';
    if (Number(l.budgetQuoted) > 0 || (l.timeline || []).some(t => t.type === 'QUOTE')) return 'QUO';
    if (['VISITED', 'COUNSELLING_DONE'].includes(l.status) || (l.timeline || []).some(t => t.type === 'VISIT')) return 'VIS';
    return 'ENQ';
};
// Every staff name on a lead: counsellor (new and old field names) and telecaller.
const cityOf = (l) => String(l.city || '').trim().replace(/\b\w/g, c => c.toUpperCase());
const latestMs = (l) => Math.max(toMs(l.lastUpdated) || 0, createdMs(l) || 0);
const namesOf = (l) => [l.assignedByName, l.assignedToName, l.counsellorName, l.telecaller].filter(Boolean);
const isHot = (l) => {
    if (l.temperature) return l.temperature === 'HOT'; // a person's rating wins over the guess
    const last = toMs(l.lastUpdated) || createdMs(l) || 0;
    return l.status === 'INTERESTED' || Number(l.budgetQuoted) > 0 && Date.now() - last < 4 * DAY;
};
// Newest timeline line, for the "last thing that happened" text on a card.
const lastEvent = (l) => {
    const t = (l.timeline || []).filter(e => e && e.type !== 'CREATED' && e.type !== 'CHANGE' && !/^Lead created/.test(e.message || ''));
    if (!t.length) return null;
    return t.reduce((a, e) => ((toMs(e.date) || 0) >= (toMs(a.date) || 0) ? e : a));
};
const lastText = (l) => { const e = lastEvent(l); return e ? (e.result || e.note || e.message || '') : (l.source ? `Enquiry from ${String(l.source).replace(/_/g, ' ').toLowerCase()}` : 'New enquiry'); };
// Pastel fills for funnel bars and source share, dots in the stronger colour.
const SOFT = ['var(--t-blue)', 'var(--t-lilac)', 'var(--t-butter)', 'var(--t-coral)', 'var(--t-sage)'];
const SRC_BAR = ['#9DB58A', '#C5D3E3', '#F0E1A8', '#F2C3B0', '#D4CDEB', '#D9DED6'];
const SRC_DOT = ['#8FAE7B', '#7E9BC0', '#E2BE4E', '#D8734F', '#9C8FD0', '#B9C3BC'];
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// Reason sheet for "Not joining": keeps the history, asks why.
const NotJoining = ({ lead, onClose, onDone }) => {
    const { allClose } = useLeadOptions();
    const [stage, setStage] = useState('NOT_INTERESTED');
    const [why, setWhy] = useState('');
    const [note, setNote] = useState('');
    return (
        <Layer>
            <button type="button" aria-label="Close" onClick={onClose} className="fixed inset-0 z-[70] shell-fade" style={{ background: 'rgba(17,25,21,.32)' }} />
            <div role="dialog" aria-modal="true" aria-label="Not joining" className="fixed z-[71] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100%-32px)] max-w-[440px] rounded-[24px] p-6 shell-fade"
                style={{ background: 'var(--panel)', color: 'var(--ink)', boxShadow: '0 30px 70px rgba(29,42,34,.25)' }}>
                <p className="text-[18px] font-extrabold"><Ico e="🗑️" /> {ic(lead.studentName)} is not joining</p>
                <p className="text-[13px] mt-1" style={{ color: 'var(--muted)' }}>The enquiry and its history stay. You can bring it back later.</p>
                <p className="text-[12px] font-bold mt-4 mb-1.5" style={{ color: 'var(--muted)' }}>STAGE</p>
                <div className="flex flex-wrap gap-2">
                    {allClose.map(c => (
                        <button key={c.id} type="button" aria-pressed={stage === c.id} onClick={() => setStage(c.id)} className="jb-act"
                            style={{ background: stage === c.id ? 'var(--ink)' : 'var(--cream2)', color: stage === c.id ? 'var(--on-ink)' : 'var(--ink)' }}>{ic(c.label)}</button>
                    ))}
                </div>
                <p className="text-[12px] font-bold mt-4 mb-1.5" style={{ color: 'var(--muted)' }}>WHY (OPTIONAL)</p>
                <div className="flex flex-wrap gap-2">
                    {REASONS.map(r => (
                        <button key={r} type="button" aria-pressed={why === r} onClick={() => setWhy(why === r ? '' : r)} className="jb-act jb-act-line"
                            style={{ padding: '5px 10px', fontSize: 12.5, background: why === r ? 'var(--ink)' : undefined, color: why === r ? 'var(--on-ink)' : undefined }}>{ic(r)}</button>
                    ))}
                </div>
                <textarea rows={2} value={note} onChange={e => setNote(e.target.value)} maxLength={300} placeholder="Note (optional)" aria-label="Note" className="w-full mt-3 px-3 py-2 rounded-xl border text-[14px]" />
                <div className="flex gap-2 mt-3">
                    <button type="button" className="jb-act jb-act-line flex-1 justify-center" onClick={onClose}>Cancel</button>
                    <button type="button" className="jb-act jb-act-ink flex-1 justify-center" onClick={() => onDone(stage, why, note)}>Save</button>
                </div>
            </div>
        </Layer>
    );
};

const AdmissionsPipeline = ({ userProfile, onList }) => {
    const navigate = useNavigate();
    const toast = useToast();
    const role = normaliseRole(userProfile?.role);
    const seesAll = role === 'DIRECTOR';
    const [leads, setLeads] = useState(null);
    const [hostel, setHostel] = useState(false);
    const [admissions, setAdmissions] = useState([]);
    const [centre, setCentre] = useState(seesAll ? 'ALL' : (userProfile?.centerId || 'ALL'));
    const [mine, setMine] = useState(role === 'COUNSELLOR' ? 'MINE' : 'ALL');
    const [drag, setDrag] = useState(null);
    const [over, setOver] = useState(null);
    const [moved, setMoved] = useState({});
    const [drop, setDrop] = useState(null);
    const [src, setSrc] = useState(null);
    const [phoneCol, setPhoneCol] = useState('ENQ');
    const [adding, setAdding] = useState(false);
    const [q, setQ] = useState('');
    const [person, setPerson] = useState('ALL'); // counsellor or telecaller name (Director / Manager)
    const bossView = ['DIRECTOR', 'MANAGER'].includes(role);
    const [city, setCity] = useState('ALL');
    // Cards drawn per column; "Show more" adds more (21 Dec 2026: the board
    // stopped at 30 with no way to reach the rest).
    const [colLim, setColLim] = useState({});
    const limOf = (id) => colLim[id] || COL_STEP;
    const more = (id) => setColLim(m => ({ ...m, [id]: (m[id] || COL_STEP) + COL_STEP * 2 }));

    const { session: year } = useAcademicYear();
    const older = false; // older sessions' enquiries never show on the current year (Aditya, 20 Dec 2026)
    useEffect(() => subscribeToLeads(userProfile, (d) => setLeads(Array.isArray(d) ? d : [])), [userProfile]);
    useEffect(() => {
        if (!['DIRECTOR', 'MANAGER', 'ACCOUNTANT'].includes(role)) return undefined;
        return subscribeAdmissions(role === 'DIRECTOR' ? 'ALL' : (userProfile?.centerId || 'ALL'), (d) => setAdmissions(d || []));
    }, [role, userProfile?.centerId]);

    const v = useMemo(() => {
        const admBy = {};
        admissions.forEach(a => { if (a.leadId) admBy[a.leadId] = a; });
        // Same filters as the board, without the year: used for call-backs and
        // to count the older open enquiries behind the "Older open leads" switch.
        const scoped = (leads || []).filter(l => inCentre(l, centre) && (mine === 'ALL' || l.assignedTo === userProfile?.uid) && (person === 'ALL' || namesOf(l).includes(person)) && (city === 'ALL' || cityOf(l) === city));
        const all = scoped.filter(l => inLeadYear(l, year, older));
        const olderN = scoped.filter(l => isOlderOpen(l, year)).length;
        const open = all.filter(l => !isClosedStatus(l.status));
        const month = rangeFor('MONTH');
        const stageFull = (l) => stageOf(l, admBy[l.id] || (l.admissionId ? { status: l.status === 'CONVERTED' ? 'ACTIVE' : 'TOKEN_PAID' } : null));
        // Newest first: a just-added enquiry, or one that just moved, is at the top of its column.
        const cards = open.map(l => ({ l, adm: admBy[l.id], stage: moved[l.id] || stageFull(l) }))
            .sort((x, y) => latestMs(y.l) - latestMs(x.l))
            .filter(c => c.stage !== 'ADM' || inRange(createdMs(c.adm || c.l), month) || inRange(toMs(c.l.lastUpdated), month));
        const t = todayStr();
        const callBack = scoped.filter(l => !isClosedStatus(l.status) && callBackInYear(l, year, older) && l.nextFollowUp && l.nextFollowUp <= t && !['CONVERTED', 'TOKEN_PAID'].includes(l.status))
            .sort((x, y) => Number(isHot(y)) - Number(isHot(x)));
        const buckets = sparkBuckets('MONTH');
        const monthLeads = all.filter(l => inRange(createdMs(l), month));
        const joined = (l) => !!(l.admissionId || ['CONVERTED', 'TOKEN_PAID', 'ADMISSION_TAKEN'].includes(l.status));
        const session = yearRange(year); // the header's year; all time for 'All sessions'
        const sess = all.filter(l => inRange(createdMs(l), session));
        const reached = (l, i) => ['ENQ', 'VIS', 'QUO', 'TOK', 'ADM'].indexOf(stageFull(l)) >= i || (i <= 3 && joined(l));
        const funnel = COLS.map((c, i) => ({ ...c, n: sess.filter(l => reached(l, i)).length }));
        const srcMap = {};
        sess.forEach(l => {
            const s = String(l.source || 'Other').replace(/_/g, ' ').toLowerCase().replace(/^\w/, x => x.toUpperCase());
            srcMap[s] = srcMap[s] || { s, n: 0, j: 0 }; srcMap[s].n += 1; if (joined(l)) srcMap[s].j += 1;
        });
        const srcs = Object.values(srcMap).sort((x, y) => y.n - x.n).slice(0, 6);
        // Sent to me by a telecaller and not yet past the visit: shown on top so
        // the counsellor has the profile ready when the parents walk in.
        const fromTele = (leads || []).filter(l => l.assignedTo === userProfile?.uid && l.teleLeadId && !isClosedStatus(l.status) && ['ENQ', 'VIS'].includes(stageFull(l)))
            .sort((x, y) => String(x.nextFollowUp || '9').localeCompare(String(y.nextFollowUp || '9'))).slice(0, 6);
        // Families the front desk says are waiting for me right now.
        const atDesk = (leads || []).filter(l => l.walkInDay === todayStr() && (l.walkIn?.counsellorUid || l.assignedTo) === userProfile?.uid && ['WAITING', 'WITH'].includes(l.walkIn?.status));
        return {
            atDesk, cards, callBack, fromTele, funnel, srcs, sessN: sess.length, olderN,
            newN: monthLeads.length, joinedN: monthLeads.filter(joined).length,
            hotN: callBack.filter(isHot).length,
            visitsN: open.filter(l => stageOf(l, admBy[l.id]) === 'VIS').length,
            quoteSum: cards.filter(c => c.stage !== 'ADM').reduce((x, c) => x + (Number(c.l.budgetQuoted) || 0), 0),
            sparkV: buckets.map(b => all.filter(l => stageFull(l) !== 'ENQ' && inRange(createdMs(l), b)).length),
            spark: buckets.map(b => all.filter(l => inRange(createdMs(l), b)).length),
            sparkJ: buckets.map(b => all.filter(l => joined(l) && inRange(toMs(l.lastUpdated) || createdMs(l), b)).length),
        };
    }, [leads, admissions, centre, mine, person, city, moved, userProfile?.uid, year, older]);
    const byCol = useMemo(() => {
        const m = {};
        v.cards.forEach(c => { (m[c.stage] = m[c.stage] || []).push(c); });
        return m;
    }, [v.cards]);

    const move = async (lead, to) => {
        setDrag(null); setOver(null);
        const from = stageOf(lead);
        if (to === from) return;
        if (to === 'QUO') { navigate(`/staff/leads/${lead.id}`); return; }
        if (to === 'TOK' || to === 'ADMIT') {
            navigate('/staff/take-admission', { state: { lead: { ...lead }, quote: { finalFee: lead.budgetQuoted || 0, selectedProgram: lead.courseInterest } } });
            return;
        }
        if (to === 'DROP') { setDrop(lead); return; }
        if (!['ENQ', 'VIS'].includes(to) || !['ENQ', 'VIS'].includes(from)) { toast('ℹ️', 'Open the enquiry to change this stage.'); return; }
        setMoved(m => ({ ...m, [lead.id]: to }));
        const r = await addInteraction(lead.id, { type: to === 'VIS' ? 'VISIT' : 'NOTE', result: to === 'VIS' ? 'Visited the centre' : 'Moved back to enquiry', newStatus: to === 'VIS' ? 'VISITED' : 'FOLLOW_UP' }, userProfile);
        if (r.success) toast('✅', `${lead.studentName} moved to ${to === 'VIS' ? 'Visited' : 'Enquiry'}`);
        else { setMoved(m => { const n = { ...m }; delete n[lead.id]; return n; }); toast('⚠️', 'Could not save. Try again.'); }
    };
    const notJoining = async (stage, why, note) => {
        const lead = drop; setDrop(null);
        const label = closeLabel(stage) || 'Not interested';
        const r = await addInteraction(lead.id, { type: 'NOTE', result: `Not joining: ${label}${why ? ` (${why})` : ''}`, note, newStatus: stage }, userProfile);
        toast(r.success ? '🗑️' : '⚠️', r.success ? `${lead.studentName} marked ${label.toLowerCase()}` : 'Could not save. Try again.');
    };

    const dragging = drag != null;
    const maxF = Math.max(1, v.funnel[0]?.n || 1);
    const srcTotal = Math.max(1, v.srcs.reduce((x, s) => x + s.n, 0));
    const pctWord = (x) => (x >= 0.45 && x <= 0.55 ? 'half' : `${Math.round(x * 100)}%`);

    return (
        <div className="flex flex-col gap-5">
            <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4 jb-rise">
                <div>
                    <h2 className="jb-h text-[32px] sm:text-[42px] leading-tight">Admissions</h2>
                    <p className="jb-sub text-[14.5px] mt-1">{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })} · {ic(v.cards.length)} {ic(v.cards.length === 1 ? 'student' : 'students')} in the pipeline{ic(centre === 'ALL' || seesAll ? '' : ` · ${CENTRE_NAME[centre]}`)}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {seesAll && <Seg label="Centre" options={CENTRES} value={centre} onChange={setCentre} />}
                    <Seg label="Whose" value={mine} onChange={setMine} pillBg="var(--ink)" onInk="var(--on-ink)"
                        options={[{ value: 'MINE', label: 'Mine' }, { value: 'ALL', label: role === 'COUNSELLOR' ? 'Team' : 'Everyone' }]} />
                    <select value={city} onChange={e => setCity(e.target.value)} aria-label="City" className="jb-input !w-auto !rounded-full max-w-[170px]">
                        <option value="ALL">All cities</option>
                        {[...new Set((leads || []).map(cityOf).filter(Boolean))].sort().map(c => <option key={c}>{ic(c)}</option>)}
                    </select>
                    {bossView && (
                        <select value={person} onChange={e => setPerson(e.target.value)} aria-label="Counsellor or telecaller" className="jb-input !w-auto !rounded-full max-w-[220px]">
                            <option value="ALL">All counsellors and telecallers</option>
                            {[...new Set((leads || []).flatMap(namesOf))].sort((a, b) => a.localeCompare(b)).map(n => <option key={n} value={n}>{n}</option>)}
                        </select>
                    )}
                    <button type="button" className="jb-act jb-act-ink !py-3 !px-5" onClick={() => setAdding(true)}>＋ New enquiry</button>
                </div>
            </div>

            <div className="jb-rise relative">
                <span aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-[16px]"><Ico e="🔎" /></span>
                <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search leads: name, phone, roll no or school" aria-label="Find an enquiry"
                    className="jb-input w-full !pl-11 !rounded-full" style={{ minHeight: 48 }} />
            </div>
            {q.trim().length >= 2 && (() => {
                const t = q.trim().toLowerCase(), d = t.replace(/\D/g, '');
                const admOf = {}; admissions.forEach(a => { if (a.leadId) admOf[a.leadId] = a; });
                const hits = (leads || []).filter(l => person === 'ALL' || namesOf(l).includes(person)).filter(l => {
                    const a = admOf[l.id];
                    const text = [l.studentName, l.parentName, l.fatherName, l.schoolName, a?.rollNumber, a?.studentName].filter(Boolean).join(' ').toLowerCase();
                    const nums = [l.phone, l.parentPhone, l.studentPhone, l.alternatePhone, a?.rollNumber].map(x => String(x || '').replace(/\D/g, '')).join(' ');
                    return text.includes(t) || (d.length >= 3 && nums.includes(d));
                }).slice(0, 30);
                return (
                    <Card title={`${hits.length === 30 ? '30+' : hits.length} found`} sub="Tap to open">
                        {hits.length === 0 ? <Empty emoji="🔎">No enquiry matches “{q.trim()}”.</Empty> : (
                            <div className="flex flex-col gap-1.5">
                                {hits.map(l => {
                                    const a = admOf[l.id];
                                    return (
                                        <div key={l.id} className="flex items-center gap-3 rounded-2xl px-3 py-2.5" style={{ background: 'var(--cream)' }}>
                                            <Link to={a ? `/staff/student/${a.id}` : `/staff/leads/${l.id}`} className="flex-1 min-w-0">
                                                <b className="text-[14px] block truncate">{ic(l.studentName || 'No name')}{ic(a?.rollNumber ? ` · ${a.rollNumber}` : '')}</b>
                                                <span className="text-[12.5px] block truncate" style={{ color: 'var(--muted)' }}>{[phoneOf(l), programLabel(l.courseInterest), CENTRE_NAME[l.centerId], COLS.find(c => c.id === stageOf(l, a))?.l].filter(Boolean).join(' · ')}</span>
                                            </Link>
                                            {phoneOf(l) && <Contact name={l.studentName} phone={phoneOf(l)} size="sm" />}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </Card>
                );
            })()}

            {leads === null ? (
                <div className="flex flex-col gap-4" aria-busy="true"><div className="jb-grid4"><div className="jb-sk h-36" /><div className="jb-sk h-36" /><div className="jb-sk h-36" /><div className="jb-sk h-36" /></div><div className="jb-sk h-96" /></div>
            ) : (<>
                {v.atDesk.length > 0 && (
                    <section className="jb-card jb-rise" style={{ padding: 16, background: 'var(--t-butter)' }} aria-label="Waiting at the front desk">
                        <div className="flex items-center justify-between gap-2 mb-2.5 px-1">
                            <b className="text-[15px]"><Ico e="🛎️" /> Waiting at the front desk for you</b>
                            <span className="text-[12.5px]" style={{ color: 'var(--sub)' }}>Open the profile before you meet them</span>
                        </div>
                        <div className="flex gap-2.5 overflow-x-auto jb-scroll pb-1">
                            {v.atDesk.map(l => (
                                <Link key={l.id} to={`/staff/leads/${l.id}`} className="jb-lift shrink-0 w-[230px] rounded-2xl px-3.5 py-3" style={{ background: 'var(--panel)' }}>
                                    <b className="text-[14px] block truncate">{ic(l.studentName)}</b>
                                    <span className="text-[12px] block truncate" style={{ color: 'var(--sub)' }}>{ic(programLabel(l.courseInterest) || 'Course not set')}{ic(l.hostelInterest ? ' · hostel' : '')}</span>
                                    <span className="text-[12px] font-bold block mt-1">{ic(l.walkIn.status === 'WITH' ? '🤝 Called in' : `⏳ Waiting since ${new Date(l.walkIn.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`)}</span>
                                </Link>
                            ))}
                        </div>
                    </section>
                )}

                {v.fromTele.length > 0 && (
                    <section className="jb-card jb-rise" style={{ padding: 16 }} aria-label="Sent to you from telecalling">
                        <div className="flex items-center justify-between gap-2 mb-2.5 px-1">
                            <b className="text-[15px]"><Ico e="📥" /> Sent to you from telecalling</b>
                            <span className="text-[12.5px]" style={{ color: 'var(--muted)' }}>Open one when the parents come in</span>
                        </div>
                        <div className="flex gap-2.5 overflow-x-auto jb-scroll pb-1">
                            {v.fromTele.map(l => {
                                const t = todayStr(); const d = l.nextFollowUp ? String(l.nextFollowUp).slice(0, 10) : '';
                                return (
                                    <Link key={l.id} to={`/staff/leads/${l.id}`} className="jb-lift shrink-0 w-[230px] rounded-2xl px-3.5 py-3" style={{ background: d && d <= t ? 'var(--t-butter)' : 'var(--cream)' }}>
                                        <b className="text-[14px] block truncate">{ic(l.studentName)}{ic(isHot(l) ? ' 🔥' : '')}</b>
                                        <span className="text-[12px] block truncate" style={{ color: 'var(--sub)' }}>{ic(programLabel(l.courseInterest) || 'Course not set')}{ic(l.telecaller ? ` · from ${l.telecaller}` : '')}</span>
                                        <span className="text-[12px] font-bold block mt-1">{ic(d ? (d === t ? '🏫 Visiting today' : d < t ? `⏰ Visit was ${new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : `🗓️ Visit ${new Date(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}`) : 'No visit date yet')}</span>
                                    </Link>
                                );
                            })}
                        </div>
                    </section>
                )}

                {year === currentSessionKey() && v.olderN > 0 && (
                    <p className="text-[12.5px] px-1" style={{ color: 'var(--muted)' }}>
                        {ic(`Showing enquiries made in ${year} (from 1 December) only. ${v.olderN} older open ${v.olderN === 1 ? 'enquiry is' : 'enquiries are'} in ${prevSessionKey(year)}: pick that year at the top to see ${v.olderN === 1 ? 'it' : 'them'}.`)}
                    </p>
                )}

                <div className="jb-grid4">
                    <Tile tone="blue" title="Enquiries" emoji="📞" spark={v.spark} value={<Count value={v.sessN} />} sub={`▲ ${v.newN} this month`} />
                    <Tile tone="lilac" title="Visits" emoji="🏫" delay={60} spark={v.sparkV} value={<Count value={v.funnel[1]?.n || 0} />}
                        sub={v.sessN ? `${pctWord((v.funnel[1]?.n || 0) / v.sessN)} of enquiries came in` : 'Nobody has visited yet'} />
                    <Tile tone="sage" title="Admitted" emoji="🎓" delay={120} spark={v.sparkJ} value={<Count value={v.funnel[4]?.n || 0} />}
                        sub={v.sessN ? `${Math.round(((v.funnel[4]?.n || 0) / v.sessN) * 100)}% of enquiries joined` : 'This session'} />
                    <div className="jb-rise flex flex-col rounded-[24px] p-5" style={{ background: 'var(--pine)', color: '#FFFFFF', animationDelay: '180ms', minHeight: 150 }}>
                        <div className="flex justify-between"><span className="text-[14px] font-bold" style={{ color: '#C9D8BC' }}>Call back today</span><span aria-hidden="true" className="text-[20px]"><Ico e="📞" /></span></div>
                        <p className="text-[40px] font-extrabold leading-none mt-2"><Count value={v.callBack.length} /></p>
                        <p className="text-[12.5px] mt-1 mb-3" style={{ color: '#DCE8D2' }}>{ic(v.callBack.length ? `${v.hotN ? `${v.hotN} hot · ` : ''}leads and quotes waiting for a reply` : 'No call-backs due today')}</p>
                        <button type="button" disabled={!v.callBack.length} className="jb-act mt-auto self-start max-w-full !whitespace-normal text-left" style={{ background: '#FFFFFF', color: '#1D2A22' }}
                            onClick={() => v.callBack[0] && navigate(`/staff/leads/${v.callBack[0].id}`)}>{ic(v.callBack.length ? 'Start with the hottest →' : 'All done')}</button>
                    </div>
                </div>

                {/* Phones: one stage at a time, next step on each card (design P1) */}
                <section className="md:hidden flex flex-col gap-3" aria-label="Pipeline">
                    <div className="flex gap-1.5 overflow-x-auto jb-scroll p-1 rounded-full" style={{ background: 'var(--panel)', boxShadow: '0 0 0 1px var(--line)' }} role="tablist">
                        {COLS.map(c => {
                            const n = (byCol[c.id] || []).length;
                            const on = phoneCol === c.id;
                            return (
                                <button key={c.id} type="button" role="tab" aria-selected={on} onClick={() => setPhoneCol(c.id)} className="shrink-0 rounded-full px-3.5 py-2 text-[13.5px] font-bold whitespace-nowrap transition-colors"
                                    style={{ background: on ? 'var(--ink)' : 'transparent', color: on ? 'var(--on-ink)' : 'var(--ink)' }}>
                                    {ic(c.l.split(' ')[0])} <span className="ml-0.5 text-[11px] px-1.5 rounded-full" style={{ background: on ? 'rgba(255,255,255,.18)' : 'var(--cream2)' }}>{n}</span>
                                </button>
                            );
                        })}
                    </div>
                    {(byCol[phoneCol] || []).length === 0 && <Empty emoji="🌿">Nobody at this stage right now.</Empty>}
                    {(byCol[phoneCol] || []).slice(0, limOf(phoneCol)).map(({ l, adm }, i) => {
                        const next = { ENQ: ['Mark visited →', () => move(l, 'VIS')], VIS: ['Send quote →', () => navigate(`/staff/leads/${l.id}`)], QUO: ['Take admission →', () => move(l, 'TOK')], TOK: ['Open →', () => navigate(adm ? `/staff/student/${adm.id}` : `/staff/leads/${l.id}`)], ADM: ['Open profile →', () => navigate(adm ? `/staff/student/${adm.id}` : `/staff/leads/${l.id}`)] }[phoneCol];
                        return (
                            <article key={l.id} className="jb-card jb-rise" style={{ padding: 16, animationDelay: `${Math.min(i, 8) * 30}ms` }}>
                                <Link to={adm ? `/staff/student/${adm.id}` : `/staff/leads/${l.id}`} className="flex items-start gap-3">
                                    <Avatar name={l.studentName} size={44} />
                                    <span className="min-w-0 flex-1">
                                        <b className="text-[15px] block truncate">{ic(l.studentName)}{ic(isHot(l) ? ' 🔥' : '')}</b>
                                        <span className="text-[12.5px] block truncate" style={{ color: 'var(--muted)' }}>{[programLabel(l.courseInterest) || 'Course not set', CENTRE_NAME[l.centerId]].filter(Boolean).join(' · ')}</span>
                                    </span>
                                    {Number(l.budgetQuoted) > 0 && <b className="text-[14px] tabular-nums">{lakh(l.budgetQuoted)}</b>}
                                </Link>
                                <p className="text-[12.5px] mt-2 truncate" style={{ color: 'var(--sub)' }}><Ico e="🕑" /> {lastText(l)} · {ago(toMs(l.lastUpdated) || createdMs(l))}</p>
                                <div className="flex items-center gap-2 mt-3">
                                    <Contact name={l.studentName} phone={phoneOf(l)} message={`Namaste, this is Unacademy Nashik about ${l.studentName}'s admission enquiry.`} />
                                    <button type="button" className="jb-act jb-act-ink flex-1 justify-center" style={{ padding: '11px 12px' }} onClick={next[1]}>{ic(next[0])}</button>
                                </div>
                            </article>
                        );
                    })}
                    {(byCol[phoneCol] || []).length > limOf(phoneCol) && <button type="button" className="jb-act jb-act-line justify-center" onClick={() => more(phoneCol)}>{ic(`Show more (${(byCol[phoneCol] || []).length - limOf(phoneCol)} left)`)}</button>}
                </section>

                <Card className="hidden md:block" title="Pipeline" sub="Drag a card to move it on. Roll number comes after Accounts verifies." delay={120}
                    right={<div className="flex flex-wrap items-center justify-end gap-2">
                        <span className="text-[13px] whitespace-nowrap" style={{ color: 'var(--muted)' }}>Quotes in the pipeline <b className="text-[16px]" style={{ color: 'var(--ink)' }}>{lakh(v.quoteSum)}</b></span>
                        {onList && <button type="button" className="jb-act jb-act-line" style={{ padding: '6px 12px', fontSize: 12.5 }} onClick={() => onList('list')}><Ico e="📋" /> Full list</button>}
                        <button type="button" className="jb-act jb-act-line" style={{ padding: '6px 12px', fontSize: 12.5 }} onClick={() => setHostel(true)}><Ico e="🏠" /> Hostel fees</button>
                    </div>}>
                    <div className="grid grid-flow-col auto-cols-[minmax(190px,1fr)] gap-3 overflow-x-auto pb-2 jb-scroll">
                        {COLS.map((col) => {
                            const cards = byCol[col.id] || [];
                            return (
                                <section key={col.id} aria-label={col.l}
                                    onDragOver={(e) => { e.preventDefault(); setOver(col.id); }} onDrop={(e) => { e.preventDefault(); const l = (leads || []).find(x => x.id === drag); if (l) move(l, col.id); }}
                                    className="rounded-[20px] p-2.5 flex flex-col gap-2 min-h-[320px] max-h-[560px] overflow-y-auto jb-scroll transition-colors duration-300"
                                    style={{ background: over === col.id && dragging ? 'var(--t-sage)' : 'var(--cream)' }}>
                                    <header className="sticky -top-2.5 z-[1] px-1.5 pt-1 pb-1.5 rounded-xl" style={{ background: "inherit" }}>
                                        <div className="flex items-center gap-2">
                                            <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full" style={{ background: col.c }} />
                                            <b className="text-[14px] flex-1">{ic(col.l)}</b>
                                            <span className="jb-tag jb-tag-soft !bg-[var(--panel)]">{ic(cards.length)}</span>
                                        </div>
                                        <p className="text-[12px] mt-0.5 pl-[18px]" style={{ color: 'var(--muted)' }}>{lakh(cards.reduce((x, c) => x + (Number(c.l.budgetQuoted) || 0), 0))} in quotes</p>
                                    </header>
                                    {cards.length === 0 && <p className="text-[12.5px] text-center py-6" style={{ color: 'var(--muted)' }}>Nobody at this stage right now.</p>}
                                    {cards.slice(0, limOf(col.id)).map(({ l, adm }, i) => (
                                        <article key={l.id} draggable onDragStart={() => setDrag(l.id)} onDragEnd={() => { setDrag(null); setOver(null); }}
                                            className="jb-rise jb-lift rounded-2xl p-3 cursor-grab active:cursor-grabbing"
                                            style={{ background: 'var(--panel)', boxShadow: 'var(--card-sh)', animationDelay: `${Math.min(i, 8) * 30}ms`, opacity: drag === l.id ? .5 : 1 }}>
                                            <Link to={adm ? `/staff/student/${adm.id}` : `/staff/leads/${l.id}`} className="block" aria-label={`Open ${l.studentName}`}>
                                                <div className="flex items-start gap-1.5">
                                                    <b className="text-[14px] flex-1 leading-snug">{ic(l.studentName)}</b>
                                                    {isHot(l) && <span aria-label="Hot" title="Hot"><Ico e="🔥" /></span>}
                                                    {l.temperature === 'COLD' && <span aria-label="Cold" title="Cold"><Ico e="🧊" /></span>}
                                                    {Number(l.budgetQuoted) > 0 && <b className="text-[13px] tabular-nums whitespace-nowrap">{lakh(l.budgetQuoted)}</b>}
                                                </div>
                                                <p className="text-[12px] mt-0.5" style={{ color: 'var(--muted)' }}>{[programLabel(l.courseInterest) || 'Course not set', CENTRE_NAME[l.centerId]].filter(Boolean).join(' · ')}{l.stars ? <span className="inline-flex items-center gap-px ml-1.5 align-[-1px]" aria-label={`${l.stars} stars`}>{Array.from({ length: l.stars }, (_, k) => <Ico key={k} n="Star" size={11} color="#E0A526" fill="currentColor" />)}</span> : null}</p>
                                                {col.id === 'TOK' && (!adm || !['ACTIVE', 'COMPLETED'].includes(adm.status))
                                                    ? <span className="inline-block mt-1.5 text-[11.5px] font-bold px-2 py-0.5 rounded-md" style={{ background: 'var(--t-sage)' }}><Ico e="✅" /> Waiting for Accounts</span>
                                                    : l.remarks ? <span className="inline-block mt-1.5 text-[11.5px] font-bold px-2 py-0.5 rounded-md max-w-full truncate" style={{ background: 'var(--t-butter)' }}>{ic(l.remarks)}</span> : null}
                                            </Link>
                                            <div className="flex items-center gap-1.5 mt-2.5">
                                                <Avatar name={l.assignedByName || l.assignedToName || l.telecaller || '?'} size={24} />
                                                <span className="text-[11.5px] flex-1 truncate" style={{ color: 'var(--muted)' }} title={`${lastText(l)} · ${ago(toMs(l.lastUpdated) || createdMs(l))}`}>{lastText(l)}</span>
                                                <Contact name={l.studentName} phone={phoneOf(l)} size="sm" message={`Namaste, this is Unacademy Nashik about ${l.studentName}'s admission enquiry.`} />
                                            </div>
                                        </article>
                                    ))}
                                    {cards.length > limOf(col.id) && <button type="button" className="jb-act jb-act-line !py-1.5 text-[12.5px]" onClick={() => more(col.id)}>{ic(`Show more (${cards.length - limOf(col.id)} left)`)}</button>}
                                </section>
                            );
                        })}
                    </div>
                    {/* Drop zones slide up while dragging */}
                    <div className="grid grid-cols-2 gap-3 overflow-hidden transition-all duration-300" style={{ maxHeight: dragging ? 120 : 0, marginTop: dragging ? 12 : 0, opacity: dragging ? 1 : 0 }}>
                        {[['ADMIT', '🎓', 'Admit', 'Opens the admission form; Accounts then verifies', 'var(--t-sage)'], ['DROP', '🗑️', 'Not joining', 'Asks for a reason, keeps the history', 'var(--t-coral)']].map(([id, e, t, s, bg]) => (
                            <div key={id} onDragOver={(ev) => { ev.preventDefault(); setOver(id); }} onDrop={(ev) => { ev.preventDefault(); const l = (leads || []).find(x => x.id === drag); if (l) move(l, id); }}
                                className="rounded-[20px] p-4 flex items-center gap-3 transition-transform duration-200" style={{ background: bg, transform: over === id ? 'scale(1.02)' : 'none', outline: over === id ? '2px dashed var(--ink)' : 'none' }}>
                                <span aria-hidden="true" className="text-[24px]">{ic(e)}</span>
                                <div><b className="text-[14px]">{ic(t)}</b><p className="text-[12px]" style={{ color: 'var(--sub)' }}>{ic(s)}</p></div>
                            </div>
                        ))}
                    </div>
                </Card>

                <div className="jb-grid21">
                    <Card title={year === 'ALL' ? 'Funnel, all sessions' : year === currentSessionKey() ? "This session's funnel" : `${year} funnel`} right={<span className="text-[12.5px]" style={{ color: 'var(--muted)' }}>how many move to the next step</span>} delay={200}>
                        <div className="flex flex-col gap-3">
                            {v.funnel.map((f, i) => {
                                const step = i && v.funnel[i - 1].n ? Math.round((f.n / v.funnel[i - 1].n) * 100) : null;
                                return (
                                <div key={f.id} className="flex items-center gap-3">
                                    <span className="w-[96px] text-[13.5px] font-semibold">{ic(i === 0 ? 'Enquiries' : f.l)}</span>
                                    <div className="flex-1 h-[30px] rounded-xl overflow-hidden" style={{ background: 'var(--cream)' }}>
                                        <div className="jb-growx h-full rounded-xl flex items-center px-3 text-[13px] font-bold" style={{ width: `${Math.max(6, (f.n / maxF) * 100)}%`, background: SOFT[i], color: 'var(--ink)', animationDelay: `${i * 80}ms` }}>{ic(f.n)}</div>
                                    </div>
                                    <span className="w-[54px] text-right text-[13px] font-bold" style={{ color: step == null ? 'var(--muted)' : step >= 60 ? 'var(--ok)' : 'var(--late)' }}>{ic(step == null ? '' : `${step}%`)}</span>
                                </div>
                                );
                            })}
                        </div>
                    </Card>
                    <Card title="Where enquiries come from" sub="Tap one to see how many joined" delay={260}>
                        {v.srcs.length === 0 && <Empty emoji="🌱">No enquiries this session yet.</Empty>}
                        {v.srcs.length > 0 && (
                            <div className="flex h-3 rounded-full overflow-hidden gap-[3px] mb-3" aria-hidden="true">
                                {v.srcs.map((s, i) => <span key={s.s} className="jb-growx h-full rounded-[3px]" style={{ width: `${(s.n / srcTotal) * 100}%`, background: SRC_BAR[i], animationDelay: `${i * 60}ms` }} />)}
                            </div>
                        )}
                        <ul className="flex flex-col">
                            {v.srcs.map((s, i) => {
                                const on = (src || v.srcs[0]?.s) === s.s;
                                return (
                                    <li key={s.s} style={{ borderTop: i ? '1px solid var(--track)' : 'none' }}>
                                        <button type="button" onClick={() => setSrc(s.s)} aria-pressed={on} className="w-full flex items-center gap-2.5 text-left rounded-xl px-3 py-2.5 transition-colors text-[13.5px]" style={{ background: on ? 'var(--cream)' : 'transparent' }}>
                                            <span aria-hidden="true" className="w-2 h-2 rounded-full" style={{ background: SRC_DOT[i] }} />
                                            <span className={`flex-1 ${on ? 'font-bold' : 'font-semibold'}`}>{ic(s.s)}</span>
                                            <span className="tabular-nums" style={{ color: 'var(--sub)' }}>{Math.round((s.n / srcTotal) * 100)}%</span>
                                            {on && <b className="jb-pop tabular-nums w-[78px] text-right" style={{ color: 'var(--ok)' }}>{Math.round((s.j / s.n) * 100)}% joined</b>}
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    </Card>
                </div>
            </>)}

            {adding && (
                <Layer>
                    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 shell-fade" style={{ background: 'rgba(17,25,21,.4)' }}>
                        <div className="max-w-2xl w-full">
                            <AddLead userProfile={userProfile} initialData={null} onClose={() => setAdding(false)} onSuccess={() => { setAdding(false); toast('📥', 'Enquiry added'); }} />
                        </div>
                    </div>
                </Layer>
            )}
            {hostel && <HostelFeesSheet onClose={() => setHostel(false)} />}
            {drop && <NotJoining lead={drop} onClose={() => setDrop(null)} onDone={notJoining} />}
        </div>
    );
};

export default AdmissionsPipeline;
