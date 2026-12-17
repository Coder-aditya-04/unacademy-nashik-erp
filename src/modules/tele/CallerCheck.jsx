// Check every caller one by one (Aditya, 17 Dec 2026): the Manager picks a
// telecaller or counsellor from the leaderboard and sees their whole day:
// numbers, a call-by-call timeline with breaks, recordings, and their lead
// book (never called, not called for 3+ days, follow-ups overdue).
// Previous / Next walks through the team without going back to the list.
import React, { useEffect, useMemo, useState } from 'react';
import { Card, Empty } from '../../components/j';
import { RecordingPlayer } from '../../components/j/CallRecording';
import { timeLabel, dateLabel, ago } from '../j/data';
import { toMs } from '../../components/j/util';
import { fetchAssignedTo } from '../../services/teleService';
import { centreIds, managerCentre } from '../../services/scope';
import { STAGE, resultOf } from './constants';
import { workTime } from './workTime.js';
import { callerBook, dayTimeline, applyFilters, EMPTY } from './leadFilters';
import { LeadHistory } from './TeleCrm';
import { Ico, ic } from '../../components/Ico';

const mins = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}m` : `${Math.round((s || 0) / 60)}m`);
const stageOpen = (s) => STAGE[s || 'NEW']?.open !== false;
const LISTS = [
    { id: 'STALE', label: 'Not called 3+ days', x: { lastCall: 'NOT3', sort: 'OLDEST_CALL' } },
    { id: 'OVERDUE', label: 'Follow-up overdue', x: { follow: 'OVERDUE', sort: 'FOLLOW' } },
    { id: 'NEVER', label: 'Never called', x: { lastCall: 'NEVER', sort: 'SCORE' } },
];

const Stat = ({ k, v, bad }) => (
    <div className="rounded-2xl px-3 py-2" style={{ background: bad ? 'var(--t-coral)' : 'var(--cream)' }}>
        <span className="block text-[11.5px]" style={{ color: 'var(--muted)' }}>{ic(k)}</span>
        <b className="text-[18px] tabular-nums">{v}</b>
    </div>
);

const CallerCheck = ({ person, calls = [], multiDay = false, onPrev, onNext, onClose, user, pos }) => {
    const [leads, setLeads] = useState(null);
    const [list, setList] = useState('STALE');
    const [hist, setHist] = useState(null);
    useEffect(() => {
        let live = true;
        setLeads(null);
        fetchAssignedTo(person.uid, managerCentre() ? centreIds(managerCentre()) : null).then(r => live && setLeads(r)).catch(e => { console.error(e); if (live) setLeads([]); });
        return () => { live = false; };
    }, [person.uid]);
    const mine = useMemo(() => calls.filter(c => c.byUid === person.uid), [calls, person.uid]);
    const line = useMemo(() => dayTimeline(mine).reverse(), [mine]);
    const w = useMemo(() => workTime(mine), [mine]);
    const now = Date.now();
    const book = useMemo(() => (leads ? callerBook(leads, now, stageOpen) : null), [leads]); // eslint-disable-line react-hooks/exhaustive-deps
    const picked = LISTS.find(x => x.id === list);
    const listed = useMemo(() => (leads ? applyFilters(leads.filter(l => !l.archived), { ...EMPTY, ...picked.x }, now, stageOpen) : []), [leads, picked]); // eslint-disable-line react-hooks/exhaustive-deps
    const conn = mine.filter(c => c.result === 'CONNECTED').length;
    const talk = mine.reduce((s, c) => s + (c.talkSeconds || 0), 0);
    const hot = mine.filter(c => STAGE[c.stage]?.hot).length;
    const recs = mine.filter(c => c.recordingPath).length;

    return (
        <Card title={person.name}
            sub={`${person.role === 'COUNSELLOR' ? 'Counsellor' : 'Telecaller'}${pos ? ` · ${pos}` : ''}`}
            right={<div className="flex gap-1.5">
                <button type="button" className="jb-act jb-act-line" onClick={onPrev} aria-label="Previous caller">‹ Previous</button>
                <button type="button" className="jb-act jb-act-line" onClick={onNext} aria-label="Next caller">Next ›</button>
                <button type="button" className="jb-act jb-act-line" onClick={onClose} aria-label="Close">Close</button>
            </div>}>
            {hist && <LeadHistory lead={hist} user={user} onClose={() => setHist(null)} />}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
                <Stat k="Calls" v={ic(mine.length)} bad={mine.length === 0} />
                <Stat k="Connected" v={ic(mine.length ? `${conn} (${Math.round((conn / mine.length) * 100)}%)` : '0')} />
                <Stat k="Talk time" v={mins(talk)} />
                <Stat k="Working" v={mins(w.active)} />
                <Stat k="Breaks" v={mins(w.breaks)} bad={w.breaks > 3600} />
                <Stat k="Interested" v={ic(hot)} />
                <Stat k="Recorded" v={ic(`${recs}/${conn}`)} bad={conn > 0 && recs === 0} />
                <Stat k="First – last" v={<span className="text-[13px]">{ic(w.first ? `${timeLabel(w.first)} – ${timeLabel(w.last)}` : 'Not started')}</span>} />
            </div>

            <div className="grid gap-4 lg:grid-cols-2 mt-4">
                <div>
                    <p className="text-[12px] font-bold mb-2" style={{ color: 'var(--muted)' }}>CALL TIMELINE · NEWEST FIRST</p>
                    {line.length === 0 ? <Empty emoji="☕">No calls in this time.</Empty> : (
                        <ol className="space-y-1 max-h-[460px] overflow-y-auto pr-1">
                            {line.map(c => (
                                <li key={c.id}>
                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl px-3 py-1.5 text-[13px]" style={{ background: 'var(--cream)' }}>
                                        <span className="tabular-nums text-[12px] min-w-16" style={{ color: 'var(--muted)' }}>{ic(multiDay ? `${dateLabel(c.ms)} ` : '')}{timeLabel(c.ms)}</span>
                                        <b>{ic(c.studentName || c.phone)}</b>
                                        <span className="text-[12px]">{ic(resultOf(c).e)} {ic(resultOf(c).label)}</span>
                                        {c.stage && <span className="jb-tag jb-tag-soft">{ic(STAGE[c.stage]?.label)}</span>}
                                        <span className="ml-auto text-[12px] tabular-nums" style={{ color: 'var(--muted)' }}>{ic(c.talkSeconds ? mins(c.talkSeconds) : '0m')}</span>
                                        {c.recordingPath && <RecordingPlayer path={c.recordingPath} compact />}
                                        {c.note && <span className="basis-full text-[12px]" style={{ color: 'var(--sub)' }}>“{ic(c.note)}”</span>}
                                    </div>
                                    {c.isBreak && (
                                        <p className="text-[11.5px] font-bold px-3 py-0.5" style={{ color: 'var(--late, #B4442A)' }}><Ico e="⏸️" /> {ic(`${c.gapMin >= 60 ? `${Math.floor(c.gapMin / 60)}h ${c.gapMin % 60}m` : `${c.gapMin} min`} break before this call`)}</p>
                                    )}
                                </li>
                            ))}
                        </ol>
                    )}
                </div>
                <div>
                    <p className="text-[12px] font-bold mb-2" style={{ color: 'var(--muted)' }}>THEIR LEADS</p>
                    {!book ? <div className="jb-sk h-40 rounded-2xl" /> : (
                        <>
                            <div className="grid grid-cols-3 gap-2">
                                <Stat k="With them (open)" v={ic(`${book.open} / ${book.total}`)} />
                                <Stat k="Not called 3+ days" v={ic(book.stale3)} bad={book.stale3 > 0} />
                                <Stat k="Follow-up overdue" v={ic(book.overdue)} bad={book.overdue > 0} />
                                <Stat k="Never called" v={ic(book.never)} />
                                <Stat k="Follow-ups today" v={ic(book.today)} />
                            </div>
                            <div className="flex flex-wrap gap-1.5 mt-3">
                                {LISTS.map(x => <button key={x.id} type="button" aria-pressed={list === x.id} onClick={() => setList(x.id)} className={`jb-act ${list === x.id ? 'jb-act-ink' : 'jb-act-line'}`} style={{ padding: '5px 10px', fontSize: 12 }}>{ic(x.label)}</button>)}
                            </div>
                            <div className="space-y-1 mt-2 max-h-[330px] overflow-y-auto pr-1">
                                {listed.length === 0 ? <p className="text-[13px]" style={{ color: 'var(--muted)' }}>None. Good.</p> : listed.slice(0, 40).map(l => (
                                    <button key={l.id} type="button" onClick={() => setHist(l)} className="jb-row w-full text-left flex items-center gap-2 rounded-xl px-3 py-1.5" style={{ background: 'var(--cream)' }}>
                                        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: STAGE[l.stage || 'NEW']?.tone }} />
                                        <span className="flex-1 min-w-0"><b className="block text-[13px] truncate">{ic(l.studentName || l.phone)}</b>
                                            <span className="block text-[11.5px] truncate" style={{ color: 'var(--muted)' }}>{ic(`${STAGE[l.stage || 'NEW']?.label || ''} · ${toMs(l.lastCallAt) ? `last call ${ago(toMs(l.lastCallAt))}` : 'never called'}${l.nextFollowUp ? ` · ⏰ ${l.nextFollowUp}` : ''}${l.score ? ` · UNSAT ${l.score}` : ''}`)}</span></span>
                                        <span className="text-[12px] font-bold">History ›</span>
                                    </button>
                                ))}
                                {listed.length > 40 && <p className="text-[12px] px-1" style={{ color: 'var(--muted)' }}>{ic(`and ${listed.length - 40} more. See Leads tab with this caller picked.`)}</p>}
                            </div>
                        </>
                    )}
                </div>
            </div>
        </Card>
    );
};

export default CallerCheck;
