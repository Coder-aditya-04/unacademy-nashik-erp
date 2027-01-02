// Telecalling CRM and campaigns (Aditya after the manager meeting, 5 Dec 2026).
// - Every telecalling lead lives here. It moves to the Admissions board only
//   once the parents have visited the centre.
// - A campaign is a named set of leads given to a team of telecallers. The
//   Manager can give leads to a different caller for a fresh call, and sees
//   each campaign's numbers, centre by centre.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, Empty, Tile, Count, Avatar, Layer, Contact } from '../../components/j';
import { RecordingPlayer } from '../../components/j/CallRecording';
import { RESULT } from './constants';
import { getCounsellorsByCenter } from '../../services/userService';
import { assignLead } from '../../services/leadService';
import { useToast } from '../../components/j/context';
import { ago, dateLabel, programLabel } from '../j/data';
import { AfterCall } from './TeleQueue';
import { inApp, dial as phoneDial, onCallEnded } from '../../services/phone';
import { ratingText } from '../../utils/timeline';
import { toMs } from '../../components/j/util';
import { subscribeLeads } from '../../services/cacheService';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../../firebase';
import { centreIds, managerCentre } from '../../services/scope';
import {
    subscribeCampaigns, campaignPool, createCampaign, setCampaignStatus, fetchCampaignLeads,
    fetchTeleLeads, TELE_MAX, restoreTeleLead, handOver, markVisited, campaignStats, addToCampaign, updateCampaign, fetchLeadCalls, updateTeleCounsellor, allocate,
} from '../../services/teleService';
import { STAGE, STAGES } from './constants';
import { Ico, ic } from '../../components/Ico';
import { useLeadOptions } from '../../utils/leadOptions';
import { GroupTotals, BarList, CallingProgress, FollowUps } from './Reports';
import { lostReasonRows, resultRows } from './reportData';
import { groupOf } from './constants';
import LeadFilterBar from './LeadFilterBar';
import { leadHit, phoneHit } from './leadSearch';
import { hms } from '../../utils/targets';
import { splitLeads } from './sheet';
import { applyFilters, activeCount, EMPTY as NO_FILTERS, daysSinceCall, visitDays } from './leadFilters';
const stageOpen = (s) => STAGE[s || 'NEW']?.open !== false;

const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0);
const JOINED = ['CONVERTED', 'TOKEN_PAID', 'ADMISSION_TAKEN'];
// Leads worth a fresh call by someone else: called, but not interested yet.
const RECALL = ['NEW', 'NATC', 'DNP', 'COLD', 'WARM'];
const ROWS_STEP = 100;

const Chip = ({ stage }) => {
    const s = STAGE[stage || 'NEW'] || STAGE.NEW;
    return <span className="inline-block rounded-full px-2 py-0.5 text-[11.5px] font-bold whitespace-nowrap" style={{ background: `${s.tone}26`, color: 'var(--ink)', boxShadow: `inset 0 0 0 1px ${s.tone}66` }}>{ic(s.label)}</span>;
};

// Which campaign leads became admissions, from the Admissions board copies.
// Only the board leads that came from telecalling (teleLeadId set), not the
// whole leads list (Firebase bill, 16 Dec 2026). A Manager's query must name
// their centre (rules), which needs the (centerId, teleLeadId) index; until
// that index exists it falls back to the centre's full list.
const subscribeTeleCopies = (centre, cb) => {
    const ref = collection(db, 'leads');
    const mine = managerCentre();
    let stop = null;
    if (mine) {
        stop = onSnapshot(query(ref, where('centerId', 'in', centreIds(mine)), where('teleLeadId', '!=', null)),
            (s) => cb(s.docs.map(d => ({ id: d.id, ...d.data() }))),
            (e) => { console.error('tele copies', e); stop = subscribeLeads(mine, cb); });
        return () => stop?.();
    }
    const ids = centre && centre !== 'ALL' ? centreIds(centre) : null;
    stop = onSnapshot(query(ref, where('teleLeadId', '!=', null)),
        (s) => cb(s.docs.map(d => ({ id: d.id, ...d.data() })).filter(l => !ids || ids.includes(l.centerId || ''))),
        (e) => { console.error('tele copies', e); stop = subscribeLeads(centre, cb); });
    return () => stop?.();
};
const useAdmitted = (centre) => {
    const [board, setBoard] = useState(null);
    useEffect(() => subscribeTeleCopies(centre, (d) => setBoard(d || [])), [centre]);
    return useMemo(() => {
        const m = new Map();
        (board || []).forEach(l => { if (l.teleLeadId) m.set(l.teleLeadId, !!(l.admissionId || JOINED.includes(l.status))); });
        return m;
    }, [board]);
};


/* ---------------- One lead's full history (owner view) ---------------- */
// Every call on the lead: who called, when, how long, what the parent said,
// the stage it moved to, the recording, and whether the call was made on the
// follow-up day that was promised or late.
const dayKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const stamp = (ms) => new Date(ms).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const EMO = { CALL: '📞', HANDOVER: '🔁', VISIT: '🏫', GIVEN: '👤', OLDSTAGE: '🔀', TASK: '📅', NOTE: '📝', ADDED: '📥' };
export const LeadHistory = ({ lead, onClose, user }) => {
    const toast = useToast();
    const [calls, setCalls] = useState(null);
    const [tick, setTick] = useState(0);
    const [sheet, setSheet] = useState(null); // { started, number }
    const calling = useRef(null);
    const [onCall, setOnCall] = useState(false); // shows "Call finished" (a laptop page never hides)
    const finish = () => { if (calling.current) setSheet(calling.current); calling.current = null; setOnCall(false); };
    useEffect(() => {
        let live = true;
        fetchLeadCalls(lead.id, lead.centerId || '').then(r => live && setCalls(r)).catch(e => { console.error(e); if (live) setCalls([]); });
        return () => { live = false; };
    }, [lead.id, lead.centerId, tick]);
    // Call from here: when the dialer hands back, the result form opens.
    useEffect(() => {
        let away = false;
        const onVis = () => {
            if (document.hidden) { if (calling.current) away = true; return; }
            if (calling.current && away) { setSheet(calling.current); calling.current = null; away = false; setOnCall(false); }
        };
        document.addEventListener('visibilitychange', onVis);
        const off = onCallEnded(() => { if (calling.current) { setSheet(calling.current); calling.current = null; setOnCall(false); } });
        return () => { document.removeEventListener('visibilitychange', onVis); off(); };
    }, []);
    const call = (number, e) => {
        calling.current = { started: Date.now(), number };
        setOnCall(true);
        if (inApp()) { e?.preventDefault(); phoneDial(number).catch(() => { calling.current = null; setOnCall(false); toast?.('⚠️', 'Could not start the call'); }); }
    };
    const events = useMemo(() => {
        const out = [];
        let due = null;
        (calls || []).forEach(c => {
            const ms = toMs(c.startedAt) || 0;
            const late = due && dayKey(ms) > due ? Math.round((new Date(dayKey(ms)) - new Date(due)) / 864e5) : 0;
            out.push({ kind: 'CALL', ms, c, late, due });
            due = c.nextFollowUp ? String(c.nextFollowUp).slice(0, 10) : null;
        });
        (lead.activity || []).forEach(a => {
            // Calls, stage changes and tasks brought over from TeleCRM.
            if (a.old && a.type === 'CALL') out.push({ kind: 'CALL', ms: toMs(a.at) || 0, c: { ...a, startedAt: a.at, by: `${a.by} (TeleCRM)` } });
            if (a.old && a.type === 'STAGE') out.push({ kind: 'OLDSTAGE', ms: toMs(a.at) || 0, a });
            if (a.old && a.type === 'TASK') out.push({ kind: 'TASK', ms: toMs(a.at) || 0, a });
            if (a.old && a.type === 'NOTE') out.push({ kind: 'NOTE', ms: toMs(a.at) || 0, a });
            if (a.type === 'HANDOVER') out.push({ kind: 'HANDOVER', ms: toMs(a.at) || 0, a });
            if (a.type === 'VISIT') out.push({ kind: 'VISIT', ms: toMs(a.at) || 0, a });
        });
        if (toMs(lead.allocatedAt)) out.push({ kind: 'GIVEN', ms: toMs(lead.allocatedAt), a: { to: lead.assignedToName, by: lead.allocatedBy } });
        if (toMs(lead.createdAt)) out.push({ kind: 'ADDED', ms: toMs(lead.createdAt), a: { up: lead.uploadName, by: lead.uploadedBy || lead.createdBy } });
        return out.sort((x, y) => y.ms - x.ms);
    }, [calls, lead]);
    const pending = lead.nextFollowUp && String(lead.nextFollowUp).slice(0, 10) < dayKey(Date.now());
    const nCalls = events.filter(x => x.kind === 'CALL').length;
    const lastCall = toMs(lead.lastCallAt);
    const rating = (lead.temperature || lead.stars) ? ratingText({ temperature: lead.temperature, stars: lead.stars }) : '';
    const facts = [
        ['📞', 'Student phone', lead.phone], ['📞', 'Parent phone', lead.parentPhone],
        ['🏫', 'School', lead.school], ['🎓', 'Class', lead.currentClass], ['📚', 'Course', lead.courseInterest ? programLabel(lead.courseInterest) : ''],
        ['📘', 'Board', lead.board], ['🏅', 'UNSAT score', lead.score], ['🏆', 'Rank', lead.rank],
        ['📍', 'Area', lead.area || lead.city], ['📣', 'Source', lead.source], ['🙋', 'Collected by', lead.collectedBy],
        ['📣', 'Campaign', lead.campaignName], ['📥', 'Uploaded file', lead.uploadName],
        ['🎧', 'Caller', lead.assignedToName], ['🔁', 'Earlier callers', (lead.prevCallers || []).map(x => x.name).join(', ')],
        ['⭐', 'Rating', rating], ['📞', 'Calls made', String(lead.callCount || nCalls || 0)],
        ['🎧', 'TeleCRM caller', lead.oldOwner && lead.oldOwner !== lead.assignedToName ? lead.oldOwner : ''],
        ['🕒', 'Last call', lastCall ? `${ago(lastCall)}${lead.lastCalledBy ? ` by ${lead.lastCalledBy}` : ''}` : 'Not called yet'],
        ['🏢', 'Centre visit', lead.visitDate],
        ['📅', 'Lead date', lead.importedCreatedOn || (toMs(lead.createdAt) ? stamp(toMs(lead.createdAt)) : '')],
        ['❌', 'Lost reason', lead.lostReason], ['🧑‍🏫', 'Counsellor', lead.counsellorName],
    ].filter(([, , v]) => v !== undefined && v !== null && String(v).trim() !== '');
    const title = (e) => e.kind === 'CALL' ? `${e.c.direction === 'IN' ? (e.c.result === 'MISSED' ? 'Missed call from them' : 'They called') : RESULT[e.c.result]?.label || 'Call'}`
        : e.kind === 'HANDOVER' ? `Given from ${e.a.from} to ${e.a.to}`
        : e.kind === 'VISIT' ? 'Parents visited the centre'
        : e.kind === 'GIVEN' ? `Given to ${e.a.to || 'a caller'}`
        : e.kind === 'OLDSTAGE' ? `Stage: ${STAGE[e.a.stage]?.label || e.a.stage}${e.a.lostReason ? ` (${e.a.lostReason})` : ''}`
        : e.kind === 'TASK' ? `Follow-up task${e.a.due ? ` for ${stamp(e.a.due)}` : ''}`
        : e.kind === 'NOTE' ? 'Remark' : `Added${e.a.up ? ` from ${e.a.up}` : ''}`;
    const byOf = (e) => (e.kind === 'CALL' ? e.c.by : e.kind === 'GIVEN' ? e.a.by : e.kind === 'ADDED' ? e.a.by : e.a?.by ? `${e.a.by}${e.a.old ? ' (TeleCRM)' : ''}` : '');
    const emo = (e) => (e.kind === 'CALL' ? (e.c.direction === 'IN' ? (e.c.result === 'MISSED' ? '📵' : '📲') : RESULT[e.c.result]?.e || '📞') : EMO[e.kind] || '•');
    return (
        <Layer>
            <div className="fixed inset-0 z-[70] flex justify-end shell-fade" style={{ background: 'rgba(17,25,21,.4)' }} onClick={onClose}>
                <aside className="w-full max-w-[620px] h-full overflow-y-auto p-4 sm:p-6 space-y-4" style={{ background: 'var(--bg, var(--cream))' }} onClick={e => e.stopPropagation()} role="dialog" aria-label={`History of ${lead.studentName || lead.phone}`}>
                    <section className="jb-card" style={{ padding: 18 }}>
                        <div className="flex items-start gap-3">
                            <Avatar name={lead.studentName || '?'} size={52} />
                            <div className="min-w-0 flex-1">
                                <h2 className="jb-h text-[22px] leading-tight">{ic(lead.studentName || 'No name')}</h2>
                                <p className="text-[13px] tabular-nums" style={{ color: 'var(--muted)' }}>{ic([lead.phone, lead.school, lead.currentClass].filter(Boolean).join(' · '))}</p>
                                <div className="flex flex-wrap items-center gap-2 mt-2">
                                    <Chip stage={lead.stage} />
                                    {lead.score && <span className="jb-tag" style={{ background: 'var(--t-lilac)' }}><Ico e="🏅" /> UNSAT {ic(lead.score)}</span>}
                                    {rating && <span className="jb-tag jb-tag-soft">{ic(rating)}</span>}
                                </div>
                            </div>
                            <button type="button" className="jb-act jb-act-line !px-3" onClick={onClose} aria-label="Close">✕</button>
                        </div>
                        <div className="flex flex-wrap gap-2 mt-4">
                            {lead.phone && <a href={`tel:+91${lead.phone}`} onClick={(e) => call(lead.phone, e)} className="jb-act jb-act-ink"><Ico e="📞" /> Call student</a>}
                            {lead.parentPhone && <a href={`tel:+91${lead.parentPhone}`} onClick={(e) => call(lead.parentPhone, e)} className="jb-act jb-act-soft"><Ico e="📞" /> Call parent</a>}
                            <Contact name={lead.studentName} phone={lead.phone} size="sm" />
                            <button type="button" className="jb-act jb-act-line" onClick={() => setSheet({ started: null, number: lead.phone })}><Ico e="✍️" /> Log a call</button>
                        </div>
                        {onCall && (
                            <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl px-3 py-2.5" style={{ background: 'var(--okbg)' }}>
                                <span className="flex-1 min-w-[160px] text-[13px] font-semibold jb-pulse">On the call…</span>
                                <button type="button" className="jb-act jb-act-ink" onClick={finish}>Call finished: update status</button>
                            </div>
                        )}
                        {lead.nextFollowUp && (
                            <p className="text-[13px] font-semibold rounded-2xl px-3 py-2 mt-3" style={{ background: pending ? 'var(--t-coral)' : 'var(--t-butter)' }}>
                                <Ico e="⏰" /> {ic(`Next call promised for ${dateLabel(new Date(String(lead.nextFollowUp).slice(0, 10)).getTime())}${pending ? ': overdue, not called yet' : ''}`)}
                            </p>
                        )}
                        {lead.promotedLeadId && <Link to={`/staff/leads/${lead.promotedLeadId}`} className="jb-act jb-act-ink mt-3 inline-flex">Open on the Admissions board ›</Link>}
                    </section>

                    <section className="jb-card" style={{ padding: 18 }}>
                        <h3 className="text-[13px] font-bold mb-3" style={{ color: 'var(--muted)' }}>DETAILS</h3>
                        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[13px]">
                            {facts.map(([e, k, v]) => (
                                <div key={k} className="min-w-0"><dt className="text-[12px]" style={{ color: 'var(--muted)' }}><Ico e={e} /> {ic(k)}</dt><dd className="font-bold break-words tabular-nums">{ic(String(v))}</dd></div>
                            ))}
                        </dl>
                        {lead.oldRemarks && !(lead.activity || []).some(a => a.old && a.type === 'NOTE') && (
                            <div className="rounded-2xl px-3.5 py-2.5 mt-4" style={{ background: 'var(--cream2)' }}>
                                <p className="text-[12px] font-bold mb-1" style={{ color: 'var(--muted)' }}>REMARKS FROM TELECRM</p>
                                {String(lead.oldRemarks).split(' | ').map((r, i) => <p key={i} className="text-[13px]">{ic(r)}</p>)}
                            </div>
                        )}
                    </section>

                    <section className="jb-card" style={{ padding: 18 }}>
                        <h3 className="text-[13px] font-bold mb-3" style={{ color: 'var(--muted)' }}>{ic(`TIMELINE · ${nCalls} call${nCalls === 1 ? '' : 's'}`)}</h3>
                        {calls === null ? <div className="jb-sk h-40 rounded-2xl" /> : events.length === 0 ? <Empty emoji="📭">Nothing has happened on this lead yet.</Empty> : (
                            <ol className="relative flex flex-col gap-4 pl-7">
                                <span aria-hidden="true" className="absolute left-[10px] top-1 bottom-1 w-[2px] rounded" style={{ background: 'var(--track)' }} />
                                {events.map((e, i) => (
                                    <li key={i} className="relative jb-rise" style={{ animationDelay: `${Math.min(i, 12) * 30}ms` }}>
                                        <span aria-hidden="true" className="absolute -left-7 top-0 w-[22px] h-[22px] rounded-full flex items-center justify-center text-[11px]" style={{ background: 'var(--panel)', boxShadow: '0 0 0 2px var(--track)' }}>{ic(emo(e))}</span>
                                        <div className="flex flex-wrap items-baseline gap-x-2">
                                            <p className="text-[14px] font-bold">{ic(title(e))}</p>
                                            {byOf(e) && <span className="jb-tag jb-tag-soft" style={{ fontSize: 11, padding: '1px 8px' }}>{ic(byOf(e))}</span>}
                                        </div>
                                        {e.kind === 'CALL' && (
                                            <div className="flex flex-wrap items-center gap-2 mt-1 text-[12.5px]">
                                                {e.c.stage && <Chip stage={e.c.stage} />}
                                                <span>{ic(e.c.talkSeconds ? `${hms(e.c.talkSeconds)} talk` : 'No talk')}</span>
                                                {e.late > 0 && <span className="font-bold px-2 py-0.5 rounded-full" style={{ background: 'var(--t-coral)' }}>{ic(`${e.late} ${e.late === 1 ? 'day' : 'days'} late`)}</span>}
                                                {e.due && !e.late && <span className="px-2 py-0.5 rounded-full" style={{ background: 'var(--okbg)' }}>On time</span>}
                                                {e.c.nextFollowUp && <span style={{ color: 'var(--muted)' }}>{ic(`Next call: ${dateLabel(new Date(String(e.c.nextFollowUp).slice(0, 10)).getTime())}`)}</span>}
                                            </div>
                                        )}
                                        {e.kind === 'CALL' && e.c.note && <p className="text-[13px] mt-1">“{ic(e.c.note)}”</p>}
                                        {e.kind === 'CALL' && e.c.recordingPath && <div className="mt-1.5"><RecordingPlayer path={e.c.recordingPath} compact /></div>}
                                        {['VISIT', 'NOTE', 'OLDSTAGE'].includes(e.kind) && e.a.note && <p className="text-[13px] mt-1">{ic(e.a.note)}</p>}
                                        <p className="text-[11.5px] mt-0.5" style={{ color: 'var(--muted)' }}>{stamp(e.ms)}</p>
                                    </li>
                                ))}
                            </ol>
                        )}
                    </section>
                </aside>
            </div>
            {sheet && <AfterCall lead={lead} started={sheet.started} number={sheet.number} user={user} onClose={() => setSheet(null)}
                onSaved={() => { setSheet(null); setTick(t => t + 1); }} />}
        </Layer>
    );
};


// The counsellor who meets the parents: only counsellors of the lead's centre.
const useCentreCounsellors = (centre) => {
    const [list, setList] = useState([]);
    useEffect(() => {
        let live = true;
        getCounsellorsByCenter(centre || '').then(l => live && setList((l || []).filter(u => ['COUNSELLOR', 'COUNSELOR', 'MANAGER'].includes(String(u.role || '').toUpperCase()) && u.verified !== false)
            .map(u => ({ uid: u.uid || u.id, name: u.name || u.email })).sort((a, b) => String(a.name).localeCompare(String(b.name))))).catch(() => live && setList([]));
        return () => { live = false; };
    }, [centre]);
    return list;
};
const PickCounsellor = ({ counsellors, label, busy, onPick, onCancel }) => {
    const [who, setWho] = useState('');
    return (
        <span className="inline-flex flex-wrap items-center gap-1.5 justify-end">
            <select value={who} onChange={e => setWho(e.target.value)} className="jb-input !w-auto !py-1 text-[12px]" aria-label="Counsellor">
                <option value="">Pick the counsellor</option>
                {counsellors.map(c => <option key={c.uid} value={c.uid}>{c.name}</option>)}
            </select>
            <button type="button" disabled={!who || busy} className="jb-act jb-act-ink !py-1 !px-2.5 text-[12px]" onClick={() => onPick(counsellors.find(c => c.uid === who))}>{busy ? 'Saving…' : label}</button>
            <button type="button" className="jb-act jb-act-line !py-1 !px-2 text-[12px]" onClick={onCancel} aria-label="Cancel">✕</button>
        </span>
    );
};

/* ---------------- Telecalling leads (the CRM list) ---------------- */
export const TeleLeads = ({ centre, user, people, campaigns, find = '' }) => {
    useLeadOptions();
    const toast = useToast();
    const [f, setF] = useState({ campaignId: '', assignedTo: '', stage: '' });
    // Looked up in the leads already read: part of a number and the parent's number
    // work too (before, nothing happened until 10 digits were typed).
    const [phone, setPhone] = useState(find);
    const [failed, setFailed] = useState(false);
    const [rows, setRows] = useState(null);
    const [sel, setSel] = useState([]);
    // Rows drawn at once: drawing thousands of rows froze the page; the rest
    // come with "Show more" (21 Dec 2026).
    const [lim, setLim] = useState(ROWS_STEP);
    const [to, setTo] = useState('');
    const [busy, setBusy] = useState('');
    const [tick, setTick] = useState(0);
    const tickSeen = useRef(0);
    const [q, setQ] = useState('');
    const [grp, setGrp] = useState('');
    const [fx, setFx] = useState(NO_FILTERS); // TeleCRM-style filters and order
    const [arch, setArch] = useState(false); // show only archived leads
    const [hist, setHist] = useState(null);
    const [picking, setPicking] = useState(null); // { id, kind: 'VISIT' | 'ASSIGN' }
    const counsellors = useCentreCounsellors(centre);

    useEffect(() => {
        let live = true;
        setRows(null); setSel([]); setFailed(false);
        // tick moves after an action on the list: then ask the server again.
        const fresh = tickSeen.current !== tick;
        tickSeen.current = tick;
        fetchTeleLeads({ centerId: centre, ...f }, { fresh })
            .then(r => live && setRows(r.sort((a, b) => (toMs(b.lastCallAt) || toMs(b.createdAt) || 0) - (toMs(a.lastCallAt) || toMs(a.createdAt) || 0))))
            .catch(e => { console.error(e); if (live) { setRows([]); setFailed(true); } });
        return () => { live = false; };
    }, [centre, f, tick]);

    // Everything but the Fresh / Active / Won / Lost boxes, whose numbers follow
    // the filters too (they stayed the same, so a filter looked dead: 2 Jan 2027).
    const picked = useMemo(() => {
        const digits = phone.replace(/\D/g, '');
        const base = (rows || []).filter(l => !!l.archived === arch && (digits.length < 3 || phoneHit(l, digits)) && leadHit(l, q));
        return applyFilters(base, fx, Date.now(), stageOpen);
    }, [rows, q, phone, arch, fx]);
    const shown = useMemo(() => (grp ? picked.filter(l => groupOf(l.stage) === grp) : picked), [picked, grp]);
    const filtering = activeCount(fx) > 0 || !!q.trim() || phone.replace(/\D/g, '').length >= 3 || !!grp || Object.values(f).some(Boolean);
    const clearAll = () => { setF({ campaignId: '', assignedTo: '', stage: '' }); setPhone(''); setQ(''); setGrp(''); setFx(NO_FILTERS); setSel([]); };
    useEffect(() => { setLim(ROWS_STEP); setSel([]); }, [q, phone, grp, arch, fx, f, centre]);
    const page = useMemo(() => shown.slice(0, lim), [shown, lim]);
    const activeRows = useMemo(() => (rows || []).filter(l => !l.archived), [rows]);
    const nArch = (rows || []).length - activeRows.length;
    const restore = async (l) => {
        setBusy(l.id);
        try { await restoreTeleLead(l.id, user); toast?.('↩️', `${l.studentName || l.phone} is back in the lists`); setTick(t => t + 1); }
        catch (e) { console.error(e); toast?.('⚠️', 'Could not bring it back'); }
        setBusy('');
    };
    const byStage = useMemo(() => {
        const m = {};
        (rows || []).forEach(l => { const s = l.stage || 'NEW'; m[s] = (m[s] || 0) + 1; });
        return m;
    }, [rows]);
    const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.value }));
    const selSet = useMemo(() => new Set(sel), [sel]);
    const all = page.length > 0 && page.every(l => selSet.has(l.id));

    const give = async () => {
        const p = people.find(x => x.uid === to);
        if (!p) { toast?.('👤', 'Pick the caller to give them to'); return; }
        setBusy('give');
        try { const n = await handOver(shown.filter(l => sel.includes(l.id)), { to: p }, user); toast?.('🔁', `${n} leads given to ${p.name} for a fresh call`); setTick(t => t + 1); }
        catch (e) { console.error(e); toast?.('⚠️', e.message || 'Could not hand over'); }
        setBusy('');
    };
    const visited = async (l, cn) => {
        setBusy(l.id);
        try { await markVisited(l, user, cn); toast?.('🏫', `${l.studentName || l.phone} visited: now on the Admissions board with ${cn?.name || l.counsellorName}`); setPicking(null); setTick(t => t + 1); }
        catch (e) { console.error(e); toast?.('⚠️', e.message || 'Could not save'); }
        setBusy('');
    };
    // A lead already on Admissions with nobody to meet the parents.
    const giveCounsellor = async (l, cn) => {
        setBusy(l.id);
        try {
            await assignLead(l.promotedLeadId, { uid: cn.uid, name: cn.name }, user?.name || 'Manager');
            await updateTeleCounsellor(l.id, cn);
            toast?.('🧑‍🏫', `${l.studentName || l.phone} given to ${cn.name}`); setPicking(null); setTick(t => t + 1);
        } catch (e) { console.error(e); toast?.('⚠️', e.message || 'Could not save'); }
        setBusy('');
    };

    return (
        <div className="space-y-4">
            {hist && <LeadHistory lead={hist} user={user} onClose={() => setHist(null)} />}
            <Card title="Telecalling leads" sub="Tap a name to see calls, notes and recordings">
                <div className="flex flex-wrap gap-2">
                    <select value={f.campaignId} onChange={set('campaignId')} className="jb-input !w-auto" aria-label="Campaign">
                        <option value="">All campaigns</option>
                        {campaigns.map(c => <option key={c.id} value={c.id}>{ic(c.name)}</option>)}
                    </select>
                    <select value={f.assignedTo} onChange={set('assignedTo')} className="jb-input !w-auto" aria-label="Caller">
                        <option value="">Every caller</option>
                        <option value="NONE">Not given to anyone</option>
                        {people.map(p => <option key={p.uid} value={p.uid}>{ic(p.role === 'COUNSELLOR' ? `${p.name} (Counsellor)` : p.name)}</option>)}
                    </select>
                    <select value={f.stage} onChange={set('stage')} className="jb-input !w-auto" aria-label="Stage">
                        <option value="">Every stage</option>
                        {STAGES.map(s => <option key={s.id} value={s.id}>{ic(s.label)}{ic(byStage[s.id] && !f.stage ? ` · ${byStage[s.id]}` : '')}</option>)}
                    </select>
                    <input value={phone} onChange={e => setPhone(e.target.value)} placeholder="Phone number" inputMode="numeric" className="jb-input !w-[150px]" aria-label="Phone number" />
                    <input value={q} onChange={e => setQ(e.target.value)} placeholder="Name or school" className="jb-input !w-[170px]" aria-label="Name or school" />
                    {(nArch > 0 || arch) && <button type="button" aria-pressed={arch} onClick={() => { setArch(a => !a); setSel([]); }} className={`jb-act ${arch ? 'jb-act-ink' : 'jb-act-line'}`} title="Leads 3 different people closed. Hidden from every list, still caught by the duplicate check.">{ic(arch ? '← Back to leads' : `Archived · ${nArch}`)}</button>}
                </div>
                {rows !== null && <div className="mt-3"><LeadFilterBar value={fx} onChange={(v) => { setFx(v); setSel([]); }} leads={rows} /></div>}
                {arch && <p className="text-[12.5px] mt-2 rounded-xl px-3 py-2" style={{ background: 'var(--t-butter)' }}><Ico e="🗂️" /> Archived: 3 different people marked these Lost, Not interested or another ending stage, so they are hidden from every list and queue. They are not deleted, and a new upload with the same number is still caught as a duplicate.</p>}
                {rows !== null && (
                    <p className="text-[12.5px] mt-2" style={{ color: 'var(--muted)' }}>
                        <b style={{ color: 'var(--ink)' }}>{shown.length.toLocaleString('en-IN')} leads</b>{ic(filtering ? ` of ${(arch ? nArch : activeRows.length).toLocaleString('en-IN')} match` : '')}{ic(rows.length >= TELE_MAX ? ` (first ${TELE_MAX.toLocaleString('en-IN')}: narrow the filters to see the rest)` : '')}
                        {filtering && <button type="button" className="ml-3 font-bold underline" onClick={clearAll}>Clear every filter</button>}
                    </p>
                )}
                {failed && <p className="text-[13px] mt-2 rounded-xl px-3 py-2 font-semibold" style={{ background: 'var(--latebg)' }}>Could not load the leads. Check the internet, then open this tab again.</p>}
                {!arch && activeRows.length > 0 && <div className="mt-3"><GroupTotals leads={picked} picked={grp} onPick={setGrp} /></div>}
            </Card>
            {/* While a filter is on, the matching leads come straight below it. */}
            {!arch && !filtering && activeRows.length > 0 && (
                <div className="jb-grid21">
                    <Card title="Follow-ups" sub="Call-backs promised, per caller">
                        <FollowUps leads={activeRows} people={f.assignedTo ? [] : (people || []).map(p => p.name)} />
                    </Card>
                    <Card title="Why leads were lost" sub="Reason picked when a lead was set to Lost">
                        <BarList rows={lostReasonRows(activeRows)} empty="No lost leads here." />
                    </Card>
                </div>
            )}

            {sel.length > 0 && (
                <div className="jb-rise flex flex-wrap items-center gap-2 rounded-2xl px-4 py-3" style={{ background: 'var(--t-blue)' }}>
                    <b className="text-[13.5px]">{ic(sel.length)} picked</b>
                    <span className="text-[13px]">Give them to</span>
                    <select value={to} onChange={e => setTo(e.target.value)} className="jb-input !w-auto !py-1.5" aria-label="New caller">
                        <option value="">Pick a caller</option>
                        {people.map(p => <option key={p.uid} value={p.uid}>{ic(p.role === 'COUNSELLOR' ? `${p.name} (Counsellor)` : p.name)}</option>)}
                    </select>
                    <button type="button" className="jb-act jb-act-ink !py-1.5" disabled={busy === 'give'} onClick={give}>{ic(busy === 'give' ? 'Saving…' : 'Give for a fresh call')}</button>
                    <button type="button" className="jb-act jb-act-line !py-1.5" onClick={() => setSel([])}>Clear</button>
                </div>
            )}

            <Card>
                {rows === null ? <div className="jb-sk h-[260px] rounded-2xl" /> : shown.length === 0 ? <Empty emoji="📭">No telecalling leads match.</Empty> : (
                    <div className="overflow-x-auto -mx-2">
                        <table className="w-full text-[13px]" style={{ minWidth: 820 }}>
                            <thead>
                                <tr className="text-left text-[12px]" style={{ color: 'var(--muted)' }}>
                                    <th className="px-2 py-2 w-8"><input type="checkbox" aria-label="Pick all shown" checked={all} onChange={() => setSel(all ? [] : page.map(l => l.id))} /></th>
                                    <th className="px-2 py-2">Student</th><th className="px-2 py-2">Stage</th><th className="px-2 py-2">Caller</th>
                                    <th className="px-2 py-2 text-right">UNSAT</th><th className="px-2 py-2 text-right">Calls</th><th className="px-2 py-2">Last call</th><th className="px-2 py-2">Campaign</th><th className="px-2 py-2" />
                                </tr>
                            </thead>
                            <tbody>
                                {page.map(l => (
                                    <tr key={l.id} style={{ borderTop: '1px solid var(--line)' }}>
                                        <td className="px-2 py-2"><input type="checkbox" aria-label={`Pick ${l.studentName || l.phone}`} checked={selSet.has(l.id)} onChange={() => setSel(x => (x.includes(l.id) ? x.filter(y => y !== l.id) : [...x, l.id]))} /></td>
                                        <td className="px-2 py-2"><button type="button" className="block text-left font-bold hover:underline" onClick={() => setHist(l)} title="See every call, remark and recording">{ic(l.studentName || 'No name')}</button><span className="text-[12px] tabular-nums" style={{ color: 'var(--muted)' }}>{ic(l.phone)}{ic(l.school ? ` · ${l.school}` : '')}</span></td>
                                        <td className="px-2 py-2"><Chip stage={l.stage} />{visitDays(l).length > 0 && <span className="block text-[11.5px] mt-0.5" style={{ color: 'var(--muted)' }}>{ic(`Visited ${dateLabel(new Date(visitDays(l).at(-1)).getTime())}`)}</span>}</td>
                                        <td className="px-2 py-2">{l.assignedToName || <span style={{ color: 'var(--muted)' }}>Not given</span>}
                                            {(l.prevCallers || []).length > 0 && <span className="block text-[11.5px]" style={{ color: 'var(--muted)' }}>before: {l.prevCallers.map(p => p.name).join(', ')}</span>}</td>
                                        <td className="px-2 py-2 text-right tabular-nums font-bold">{ic(l.score || '—')}</td>
                                        <td className="px-2 py-2 text-right tabular-nums">{ic(l.callCount || 0)}</td>
                                        <td className="px-2 py-2" style={{ color: stageOpen(l.stage) && (daysSinceCall(l) ?? 0) >= 3 ? 'var(--late, #B4442A)' : 'var(--muted)' }}>{ic(toMs(l.lastCallAt) ? ago(toMs(l.lastCallAt)) : 'Not called')}
                                            {l.nextFollowUp && stageOpen(l.stage) && <span className="block text-[11.5px]" style={{ color: 'var(--muted)' }}><Ico e="⏰" /> {ic(String(l.nextFollowUp))}</span>}</td>
                                        <td className="px-2 py-2" style={{ color: 'var(--muted)' }}>{ic(l.campaignName || l.uploadName || '')}</td>
                                        <td className="px-2 py-2 text-right whitespace-nowrap">
                                            {l.archived
                                                ? <span className="inline-flex items-center gap-2"><span className="text-[11.5px]" style={{ color: 'var(--muted)' }}>{ic(l.archivedWhy || '')}</span><button type="button" disabled={busy === l.id} className="jb-act jb-act-line !py-1 !px-2.5 text-[12px]" onClick={() => restore(l)}>{ic(busy === l.id ? 'Saving…' : 'Bring back')}</button></span>
                                                : picking?.id === l.id
                                                ? <PickCounsellor counsellors={counsellors} busy={busy === l.id} label={picking.kind === 'VISIT' ? 'Visited' : 'Give'} onCancel={() => setPicking(null)} onPick={(cn) => (picking.kind === 'VISIT' ? visited(l, cn) : giveCounsellor(l, cn))} />
                                                : l.promotedLeadId
                                                ? <span className="inline-flex gap-1.5">
                                                    {!l.counsellorUid && <button type="button" className="jb-act !py-1 !px-2.5 text-[12px]" style={{ background: 'var(--t-coral)' }} onClick={() => setPicking({ id: l.id, kind: 'ASSIGN' })}>No counsellor: pick</button>}
                                                    <Link to={`/staff/leads/${l.promotedLeadId}`} className="jb-act jb-act-line !py-1 !px-2.5 text-[12px]">On Admissions ›</Link>
                                                </span>
                                                : STAGE[l.stage || 'NEW']?.open !== false && <button type="button" disabled={busy === l.id} className="jb-act jb-act-line !py-1 !px-2.5 text-[12px]" onClick={() => (l.counsellorUid ? visited(l, null) : setPicking({ id: l.id, kind: 'VISIT' }))}>{ic(busy === l.id ? 'Saving…' : '🏫 Visited')}</button>}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                        {shown.length > lim && (
                            <div className="flex items-center justify-center gap-3 px-2 pt-3 text-[12.5px]" style={{ color: 'var(--muted)' }}>
                                <span>Showing {lim.toLocaleString('en-IN')} of {shown.length.toLocaleString('en-IN')}</span>
                                <button type="button" className="jb-act jb-act-line !py-1.5 !px-3 text-[12.5px]" onClick={() => setLim(n => n + ROWS_STEP * 2)}>{ic('Show more')}</button>
                            </div>
                        )}
                    </div>
                )}
            </Card>
        </div>
    );
};

/* ---------------- Campaigns ---------------- */
const NewCampaign = ({ centre, user, people, uploads, onDone }) => {
    const toast = useToast();
    const [name, setName] = useState('');
    const [files, setFiles] = useState([]);
    const [stages, setStages] = useState(['NEW']);
    const [team, setTeam] = useState([]);
    const [howMany, setHowMany] = useState('');
    const [pool, setPool] = useState(null);
    const [busy, setBusy] = useState(false);
    const [share, setShare] = useState(false);

    useEffect(() => {
        let live = true;
        setPool(null);
        campaignPool(centre, files, stages).then(p => live && setPool(p)).catch(e => { console.error(e); if (live) setPool([]); });
        return () => { live = false; };
    }, [centre, files, stages]);
    const n = Math.min((pool || []).length, Number(howMany) > 0 ? Number(howMany) : (pool || []).length);
    const toggle = (setter, v) => setter(x => (x.includes(v) ? x.filter(y => y !== v) : [...x, v]));

    const go = async () => {
        setBusy(true);
        try {
            const r = await createCampaign({ name, centerId: centre, team: people.filter(p => team.includes(p.uid)), leads: (pool || []).slice(0, n), uploadIds: files, stages, user, share });
            toast?.('📣', share ? `Campaign started with ${r.total} leads, shared equally` : `Campaign started with ${r.total} leads. Give them out in Allocate.`);
            setName(''); setTeam([]); setHowMany('');
            onDone(r.id);
        } catch (e) { console.error(e); toast?.('⚠️', e.message || 'Could not start the campaign'); }
        setBusy(false);
    };

    return (
        <Card title="New campaign" sub="You give the leads out in Allocate, or tick Share to split them equally now">
            <div className="space-y-4">
                <input value={name} onChange={e => setName(e.target.value)} maxLength={80} placeholder="Campaign name, e.g. Class 10 results, Dec" className="jb-input" aria-label="Campaign name" />
                <div>
                    <p className="text-[12px] font-bold mb-1.5" style={{ color: 'var(--muted)' }}>LEADS FROM</p>
                    <div className="flex flex-wrap gap-1.5">
                        <button type="button" aria-pressed={!files.length} onClick={() => setFiles([])} className={`jb-act ${!files.length ? 'jb-act-ink' : 'jb-act-line'}`} style={{ padding: '6px 10px', fontSize: 12.5 }}>Every upload</button>
                        {uploads.map(u => <button key={u.id} type="button" aria-pressed={files.includes(u.id)} onClick={() => toggle(setFiles, u.id)} className={`jb-act ${files.includes(u.id) ? 'jb-act-ink' : 'jb-act-line'}`} style={{ padding: '6px 10px', fontSize: 12.5 }}>{ic(u.name)}</button>)}
                    </div>
                </div>
                <div>
                    <p className="text-[12px] font-bold mb-1.5" style={{ color: 'var(--muted)' }}>STAGES</p>
                    <div className="flex flex-wrap gap-1.5">
                        {STAGES.filter(s => s.open && !s.promote).map(s => <button key={s.id} type="button" aria-pressed={stages.includes(s.id)} onClick={() => toggle(setStages, s.id)} className={`jb-act ${stages.includes(s.id) ? 'jb-act-ink' : 'jb-act-line'}`} style={{ padding: '6px 10px', fontSize: 12.5 }}>{ic(s.label)}</button>)}
                    </div>
                </div>
                <div>
                    <p className="text-[12px] font-bold mb-1.5" style={{ color: 'var(--muted)' }}>TEAM</p>
                    {people.length === 0 ? <p className="text-[13px]" style={{ color: 'var(--muted)' }}>No telecallers or counsellors at this centre yet.</p> : (
                        <div className="flex flex-wrap gap-1.5">
                            {people.map(p => <button key={p.uid} type="button" aria-pressed={team.includes(p.uid)} onClick={() => toggle(setTeam, p.uid)} className={`jb-act ${team.includes(p.uid) ? 'jb-act-ink' : 'jb-act-line'}`} style={{ padding: '6px 10px', fontSize: 12.5 }}>{ic(team.includes(p.uid) ? '✓ ' : '')}{ic(p.role === 'COUNSELLOR' ? `${p.name} (Counsellor)` : p.name)}</button>)}
                        </div>
                    )}
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    <span className="text-[13px]" style={{ color: 'var(--muted)' }}>{ic(pool === null ? 'Counting…' : `${pool.length.toLocaleString('en-IN')} waiting leads match`)}</span>
                    <label className="text-[13px] font-bold flex items-center gap-2">How many
                        <input type="number" min={1} value={howMany} onChange={e => setHowMany(e.target.value)} placeholder={String((pool || []).length)} className="jb-input !w-24 !py-1.5" />
                    </label>
                </div>
                <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={share} onChange={e => setShare(e.target.checked)} /> Share the leads equally among the team now</label>
                {share && team.length > 0 && n > 0 && <p className="text-[13px] rounded-2xl px-3 py-2" style={{ background: 'var(--okbg)' }}>Each of the {ic(team.length)} callers gets about {Math.ceil(n / team.length)} leads.</p>}
                <button type="button" className="jb-act jb-act-ink" disabled={busy || !name.trim() || !team.length || !n} onClick={go}>{ic(busy ? 'Starting…' : `Start campaign with ${n.toLocaleString('en-IN')} leads`)}</button>
            </div>
        </Card>
    );
};


// Rename a campaign or change its team (and optionally re-share the leads
// nobody has called yet among the new team).
const EditCampaign = ({ c, people, user, onDone }) => {
    const toast = useToast();
    const [name, setName] = useState(c.name || '');
    const [team, setTeam] = useState((c.team || []).map(t => t.uid));
    const [reshare, setReshare] = useState(false);
    const [busy, setBusy] = useState(false);
    const all = [...people, ...(c.team || []).filter(t => !people.some(p => p.uid === t.uid))];
    const save = async () => {
        setBusy(true);
        try {
            const r = await updateCampaign(c, { name, team: all.filter(p => team.includes(p.uid)), reshare }, user);
            toast?.('✏️', reshare ? `Saved. ${r.moved} uncalled leads shared again among the team.` : 'Campaign saved');
            onDone();
        } catch (e) { console.error(e); toast?.('⚠️', e.message || 'Could not save'); }
        setBusy(false);
    };
    return (
        <Card title="Edit campaign" sub="New leads go to the team shown here">
            <div className="space-y-3">
                <input value={name} onChange={e => setName(e.target.value)} maxLength={80} className="jb-input" aria-label="Campaign name" />
                <div className="flex flex-wrap gap-1.5">
                    {all.map(p => <button key={p.uid} type="button" aria-pressed={team.includes(p.uid)} onClick={() => setTeam(x => (x.includes(p.uid) ? x.filter(y => y !== p.uid) : [...x, p.uid]))} className={`jb-act ${team.includes(p.uid) ? 'jb-act-ink' : 'jb-act-line'}`} style={{ padding: '6px 10px', fontSize: 12.5 }}>{ic(team.includes(p.uid) ? '✓ ' : '')}{ic(p.role === 'COUNSELLOR' ? `${p.name} (Counsellor)` : p.name)}</button>)}
                </div>
                <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={reshare} onChange={e => setReshare(e.target.checked)} /> Share the leads nobody has called yet again among this team</label>
                <div className="flex gap-2">
                    <button type="button" className="jb-act jb-act-ink" disabled={busy || !name.trim() || !team.length} onClick={save}>{ic(busy ? 'Saving…' : 'Save campaign')}</button>
                    <button type="button" className="jb-act jb-act-line" onClick={onDone}>Cancel</button>
                </div>
            </div>
        </Card>
    );
};

// More leads for a running campaign, from the waiting pool, shared out equally.
const AddLeads = ({ c, uploads, user, onDone }) => {
    const toast = useToast();
    const [share, setShare] = useState(false);
    const [files, setFiles] = useState([]);
    const [howMany, setHowMany] = useState('');
    const [pool, setPool] = useState(null);
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        let live = true;
        setPool(null);
        campaignPool(c.centerId, files, ['NEW']).then(p => live && setPool(p)).catch(e => { console.error(e); if (live) setPool([]); });
        return () => { live = false; };
    }, [c.centerId, files]);
    const n = Math.min((pool || []).length, Number(howMany) > 0 ? Number(howMany) : (pool || []).length);
    const go = async () => {
        setBusy(true);
        try { const k = await addToCampaign(c, (pool || []).slice(0, n), user, share); toast?.('📥', share ? `${k} leads added and shared among ${(c.team || []).length} callers` : `${k} leads added. Give them out in Allocate.`); onDone(); }
        catch (e) { console.error(e); toast?.('⚠️', e.message || 'Could not add the leads'); }
        setBusy(false);
    };
    return (
        <Card title="Add leads to this campaign" sub="You give them out in Allocate, or tick Share. To add a file, use Upload.">
            <div className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                    <button type="button" aria-pressed={!files.length} onClick={() => setFiles([])} className={`jb-act ${!files.length ? 'jb-act-ink' : 'jb-act-line'}`} style={{ padding: '6px 10px', fontSize: 12.5 }}>Every upload</button>
                    {uploads.map(u => <button key={u.id} type="button" aria-pressed={files.includes(u.id)} onClick={() => setFiles(x => (x.includes(u.id) ? x.filter(y => y !== u.id) : [...x, u.id]))} className={`jb-act ${files.includes(u.id) ? 'jb-act-ink' : 'jb-act-line'}`} style={{ padding: '6px 10px', fontSize: 12.5 }}>{ic(u.name)}</button>)}
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    <span className="text-[13px]" style={{ color: 'var(--muted)' }}>{ic(pool === null ? 'Counting…' : `${pool.length.toLocaleString('en-IN')} new leads waiting`)}</span>
                    <label className="text-[13px] font-bold flex items-center gap-2">How many
                        <input type="number" min={1} value={howMany} onChange={e => setHowMany(e.target.value)} placeholder={String((pool || []).length)} className="jb-input !w-24 !py-1.5" />
                    </label>
                </div>
                <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={share} onChange={e => setShare(e.target.checked)} /> Share them equally among the campaign's callers now</label>
                <div className="flex gap-2">
                    <button type="button" className="jb-act jb-act-ink" disabled={busy || !n} onClick={go}>{ic(busy ? 'Adding…' : `Add ${n.toLocaleString('en-IN')} leads`)}</button>
                    <button type="button" className="jb-act jb-act-line" onClick={onDone}>Cancel</button>
                </div>
            </div>
        </Card>
    );
};

// Leads already in this campaign that no caller has yet (Aditya, 20 Dec
// 2026: open a campaign, see how many are not given out, share them there).
const waitingIn = (leads = []) => leads.filter(l => !l.assignedTo && !l.archived && !l.promotedLeadId);
const ShareWaiting = ({ c, leads, people, user, onDone }) => {
    const toast = useToast();
    const waiting = waitingIn(leads);
    // Only active callers of the centre; the campaign's team comes first.
    const inTeam = (uid) => (c.team || []).some(t => t.uid === uid);
    const all = [...people.filter(p => inTeam(p.uid)), ...people.filter(p => !inTeam(p.uid))];
    const [stages, setStages] = useState(() => (waitingIn(leads).some(l => (l.stage || 'NEW') === 'NEW') ? ['NEW'] : STAGES.filter(s => s.open).map(s => s.id)));
    const [pick, setPick] = useState(() => (c.team || []).map(t => t.uid).filter(uid => people.some(p => p.uid === uid)));
    const [mode, setMode] = useState('EQUAL');
    const [counts, setCounts] = useState({});
    const [howMany, setHowMany] = useState('');
    const [busy, setBusy] = useState(false);
    const shown = STAGES.filter(s => waiting.some(l => (l.stage || 'NEW') === s.id));
    const avail = waiting.filter(l => stages.includes(l.stage || 'NEW'));
    const n = Math.min(avail.length, Number(howMany) > 0 ? Number(howMany) : avail.length);
    const plan = splitLeads(avail.slice(0, n).map(l => l.id), pick, mode === 'COUNT' ? counts : null);
    const planned = Object.values(plan).reduce((t, a) => t + a.length, 0);
    const names = Object.fromEntries(all.map(p => [p.uid, p.name]));
    const go = async () => {
        setBusy(true);
        try { const k = await allocate(plan, names, user); toast?.('🎧', `${k} leads given out`); onDone(); }
        catch (e) { console.error(e); toast?.('⚠️', e.message || 'Could not give out the leads'); }
        setBusy(false);
    };
    return (
        <Card title="Give out waiting leads" sub={`${waiting.length.toLocaleString('en-IN')} leads in this campaign have no caller yet`}>
            {waiting.length === 0 ? <Empty emoji="🎧">Every lead in this campaign has a caller.</Empty> : (
                <div className="space-y-3">
                    <div>
                        <p className="text-[12px] font-bold mb-1.5 flex items-center gap-2" style={{ color: 'var(--muted)' }}>STAGES TO INCLUDE
                            <button type="button" className="underline font-semibold" onClick={() => setStages(shown.map(x => x.id))}>All</button></p>
                        <div className="flex flex-wrap gap-1.5">
                            {shown.map(s => {
                                const on = stages.includes(s.id); const k = waiting.filter(l => (l.stage || 'NEW') === s.id).length;
                                return <button key={s.id} type="button" aria-pressed={on} onClick={() => setStages(x => (on ? x.filter(y => y !== s.id) : [...x, s.id]))} className={`jb-act ${on ? 'jb-act-ink' : 'jb-act-line'}`} style={{ padding: '6px 10px', fontSize: 12.5 }}>{ic(s.label)} · {ic(k)}</button>;
                            })}
                        </div>
                    </div>
                    <div>
                        <p className="text-[12px] font-bold mb-1.5" style={{ color: pick.length ? 'var(--muted)' : 'var(--late, #B4442A)' }}>{ic(pick.length ? `CALLERS · ${pick.length} picked` : 'CALLERS · tap the callers who should get these leads')}</p>
                        <div className="flex flex-wrap gap-1.5">
                            {all.map(p => {
                                const on = pick.includes(p.uid);
                                return <button key={p.uid} type="button" aria-pressed={on} onClick={() => setPick(x => (on ? x.filter(y => y !== p.uid) : [...x, p.uid]))} className={`jb-act ${on ? 'jb-act-ink' : 'jb-act-line'}`} style={{ padding: '6px 10px', fontSize: 12.5 }}>{ic(on ? '✓ ' : '')}{ic(p.name)}</button>;
                            })}
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                        <span className="flex gap-1.5">
                            {[['EQUAL', 'Equal'], ['COUNT', 'Set a number each']].map(([v, l]) => <button key={v} type="button" aria-pressed={mode === v} onClick={() => setMode(v)} className={`jb-act ${mode === v ? 'jb-act-ink' : 'jb-act-line'}`} style={{ padding: '6px 10px', fontSize: 12.5 }}>{ic(l)}</button>)}
                        </span>
                        {mode === 'EQUAL' && (
                            <label className="text-[13px] font-bold flex items-center gap-2">How many
                                <input type="number" min={1} value={howMany} onChange={e => setHowMany(e.target.value)} placeholder={String(avail.length)} className="jb-input !w-24 !py-1.5" />
                            </label>
                        )}
                    </div>
                    {mode === 'COUNT' && pick.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                            {pick.map(uid => (
                                <label key={uid} className="text-[13px] flex items-center gap-2 rounded-xl px-3 py-1.5" style={{ background: 'var(--cream)' }}>{ic(names[uid])}
                                    <input type="number" min={0} value={counts[uid] || ''} onChange={e => setCounts(x => ({ ...x, [uid]: e.target.value }))} className="jb-input !w-20 !py-1" />
                                </label>
                            ))}
                        </div>
                    )}
                    {pick.length > 0 && planned > 0 && (
                        <div className="rounded-2xl p-3 text-[13px]" style={{ background: 'var(--okbg)' }}>
                            {pick.map(uid => <span key={uid} className="mr-4"><b>{ic(names[uid])}</b> gets {ic((plan[uid] || []).length)}</span>)}
                        </div>
                    )}
                    <div className="flex gap-2">
                        <button type="button" className="jb-act jb-act-ink" disabled={busy || !planned} onClick={go}>{ic(busy ? 'Giving out…' : !avail.length ? 'No leads in these stages' : !pick.length ? 'Pick callers first' : `Give out ${planned.toLocaleString('en-IN')} leads`)}</button>
                        <button type="button" className="jb-act jb-act-line" onClick={onDone}>Cancel</button>
                    </div>
                </div>
            )}
        </Card>
    );
};

const CampaignReport = ({ c, user, admitted, onBack, people, uploads }) => {
    const toast = useToast();
    const [leads, setLeads] = useState(null);
    const [busy, setBusy] = useState(false);
    const [tick, setTick] = useState(0);
    const [panel, setPanel] = useState('');
    useEffect(() => { let live = true; setLeads(null); fetchCampaignLeads(c.id).then(r => live && setLeads(r)).catch(() => live && setLeads([])); return () => { live = false; }; }, [c.id, tick]);
    const v = useMemo(() => {
        const list = (leads || []).map(l => ({ ...l, admitted: l.stage === 'ENROLLED' || admitted.get(l.id) === true }));
        return campaignStats(list, c.team || []);
    }, [leads, admitted, c.team]);
    // Called by their caller since the last hand-over, and still not
    // interested. Leads called only in TeleCRM count too (Aditya, 18 Dec 2026).
    const recall = (leads || []).filter(l => {
        if (!((l.callCount || 0) > 0 && RECALL.includes(l.stage || 'NEW'))) return false;
        const lastMove = [...(l.activity || [])].reverse().find(a => a.type === 'CALL' || a.type === 'HANDOVER');
        return !lastMove || lastMove.type === 'CALL';
    });
    const t = v.tot;
    const waiting = waitingIn(leads || []).length;

    const rotate = async () => {
        if ((c.team || []).length < 2) { toast?.('👥', 'The team needs two or more callers to swap leads'); return; }
        setBusy(true);
        try { const n = await handOver(recall, { rotate: c.team }, user); toast?.('🔁', `${n} leads swapped to a different caller for a fresh call`); setTick(x => x + 1); }
        catch (e) { console.error(e); toast?.('⚠️', e.message || 'Could not swap'); }
        setBusy(false);
    };

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <button type="button" className="text-[13px] font-bold" style={{ color: 'var(--muted)' }} onClick={onBack}>‹ All campaigns</button>
                    <h2 className="jb-h text-[22px]"><Ico e="📣" /> {ic(c.name)}</h2>
                    <p className="text-[13px]" style={{ color: 'var(--muted)' }}>Team: {(c.team || []).map(x => x.name).join(', ')} · started {dateLabel(toMs(c.createdAt))} by {ic(c.by)}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <button type="button" className="jb-act jb-act-ink" disabled={leads === null} onClick={() => setPanel(p => (p === 'SHARE' ? '' : 'SHARE'))}>{ic(leads === null ? 'Not given out: …' : `🎧 Give out waiting (${waiting.toLocaleString('en-IN')})`)}</button>
                    <button type="button" className="jb-act jb-act-line" onClick={() => setPanel(p => (p === 'ADD' ? '' : 'ADD'))}><Ico e="📥" /> Add leads</button>
                    <button type="button" className="jb-act jb-act-line" onClick={() => setPanel(p => (p === 'EDIT' ? '' : 'EDIT'))}><Ico e="✏️" /> Edit</button>
                    <button type="button" className="jb-act jb-act-line" disabled={busy || !recall.length} onClick={rotate}>{ic(busy ? 'Swapping…' : `🔁 Second call by another caller (${recall.length})`)}</button>
                    <button type="button" className="jb-act jb-act-line" onClick={() => setCampaignStatus(c.id, c.status === 'DONE' ? 'ACTIVE' : 'DONE')}>{ic(c.status === 'DONE' ? 'Open again' : 'Mark finished')}</button>
                </div>
            </div>
            {panel === 'EDIT' && <EditCampaign c={c} people={people} user={user} onDone={() => { setPanel(''); setTick(x => x + 1); }} />}
            {panel === 'SHARE' && leads !== null && <ShareWaiting c={c} leads={leads} people={people} user={user} onDone={() => { setPanel(''); setTick(x => x + 1); }} />}
            {panel === 'ADD' && <AddLeads c={c} uploads={uploads} user={user} onDone={() => { setPanel(''); setTick(x => x + 1); }} />}
            {leads === null ? <div className="jb-sk h-[300px] rounded-3xl" /> : (
                <>
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                        <Tile tone="blue" emoji="👥" title="Leads" value={<Count value={t.leads} />} sub={`${t.called} called (${pct(t.called, t.leads)}%) · ${waiting} not given out`} />
                        <Tile tone="lilac" emoji="📞" title="Calls" value={<Count value={t.calls} />} sub={`${t.connected} connected · ${hms(t.talk)} talk`} delay={60} />
                        <Tile tone="butter" emoji="🔥" title="Interested" value={<Count value={t.hot} />} sub={`${pct(t.hot, t.called)}% of called · ${t.visited} visited`} delay={120} />
                        <Tile tone="sage" emoji="🎓" title="Admissions" value={<Count value={t.admitted} />} sub={`${pct(t.admitted, t.leads)}% of leads`} delay={180} />
                    </div>
                    <Card title="By caller" sub="Calls and results for each telecaller in this campaign">
                        {v.people.length === 0 ? <Empty emoji="🎧">No calls yet.</Empty> : (
                            <div className="overflow-x-auto -mx-2">
                                <table className="w-full text-[13px]" style={{ minWidth: 560 }}>
                                    <thead><tr className="text-left text-[12px]" style={{ color: 'var(--muted)' }}>{['Caller', 'Leads now', 'Calls', 'Connected', 'Talk', 'Interested', 'Visited'].map(h => <th key={h} className="px-2 py-2">{ic(h)}</th>)}</tr></thead>
                                    <tbody>{v.people.map(p => (
                                        <tr key={p.name} style={{ borderTop: '1px solid var(--line)' }}>
                                            <td className="px-2 py-2"><span className="flex items-center gap-2"><Avatar name={p.name} size={26} /><b>{ic(p.name)}</b></span></td>
                                            <td className="px-2 py-2 tabular-nums">{ic(p.leads)}</td><td className="px-2 py-2 tabular-nums">{ic(p.calls)}</td>
                                            <td className="px-2 py-2 tabular-nums">{ic(p.connected)} <span style={{ color: 'var(--muted)' }}>({pct(p.connected, p.calls)}%)</span></td>
                                            <td className="px-2 py-2 tabular-nums">{hms(p.talk)}</td><td className="px-2 py-2 tabular-nums">{ic(p.hot)}</td><td className="px-2 py-2 tabular-nums">{ic(p.visited)}</td>
                                        </tr>))}
                                        {waiting > 0 && (
                                            <tr style={{ borderTop: '1px solid var(--line)', background: 'var(--cream)' }}>
                                                <td className="px-2 py-2"><b>{ic('Not given to a caller')}</b></td>
                                                <td className="px-2 py-2 tabular-nums"><b>{ic(waiting)}</b></td>
                                                <td className="px-2 py-2" colSpan={5}><button type="button" className="jb-act jb-act-ink" style={{ padding: '5px 10px', fontSize: 12 }} onClick={() => { setPanel('SHARE'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>{ic('🎧 Give them out')}</button></td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>
                    <GroupTotals leads={leads} />
                    <div className="jb-grid21">
                        <Card title="Calling progress" sub="Leads connected, tried or not called yet"><CallingProgress leads={leads} /></Card>
                        <Card title="Call results" sub="Every call in this campaign"><BarList rows={resultRows(leads)} empty="No calls yet." /></Card>
                    </div>
                    <Card title="Why leads were lost" sub="Lost reasons in this campaign"><BarList rows={lostReasonRows(leads)} empty="No lost leads in this campaign." /></Card>
                    <Card title="Follow-ups" sub="Call-backs promised in this campaign, per caller"><FollowUps leads={leads} people={(c.team || []).map(t => t.name)} /></Card>
                    <Card title="Where the leads are" sub="Stage of every lead in this campaign">
                        <div className="flex flex-wrap gap-2">
                            {STAGES.map(s => { const k = (leads || []).filter(l => (l.stage || 'NEW') === s.id).length; return k ? <span key={s.id} className="flex items-center gap-1.5"><Chip stage={s.id} /><b className="tabular-nums text-[13px]">{ic(k)}</b></span> : null; })}
                        </div>
                    </Card>
                </>
            )}
        </div>
    );
};

export const Campaigns = ({ centre, user, people, uploads }) => {
    const [list, setList] = useState(null);
    const [open, setOpen] = useState(null);
    const [adding, setAdding] = useState(false);
    const admitted = useAdmitted(centre);
    const [nums, setNums] = useState({});
    useEffect(() => { setOpen(null); return subscribeCampaigns(centre, setList); }, [centre]);
    // Headline numbers for every campaign card.
    useEffect(() => {
        let live = true;
        Promise.all((list || []).map(async c => {
            const ls = await fetchCampaignLeads(c.id).catch(() => []);
            return [c.id, { ...campaignStats(ls.map(l => ({ ...l, admitted: l.stage === 'ENROLLED' || admitted.get(l.id) === true }))).tot, waiting: waitingIn(ls).length }];
        }))
            .then(r => live && setNums(Object.fromEntries(r)));
        return () => { live = false; };
    }, [list, admitted]);

    const c = (list || []).find(x => x.id === open);
    if (c) return <CampaignReport c={c} user={user} admitted={admitted} people={people} uploads={uploads} onBack={() => setOpen(null)} />;
    return (
        <div className="space-y-4">
            <div className="flex justify-end"><button type="button" className="jb-act jb-act-ink" onClick={() => setAdding(a => !a)}>{ic(adding ? 'Close' : '+ New campaign')}</button></div>
            {adding && <NewCampaign centre={centre} user={user} people={people} uploads={uploads} onDone={(id) => { setAdding(false); setOpen(id); }} />}
            {list === null ? <div className="jb-sk h-[200px] rounded-3xl" /> : list.length === 0 ? <Card><Empty emoji="📣">No campaigns at this centre yet. Start one to give a set of leads to a team.</Empty></Card> : (
                <div className="grid md:grid-cols-2 gap-4">
                    {list.map((x, i) => {
                        const t = nums[x.id];
                        return (
                            <button key={x.id} type="button" onClick={() => setOpen(x.id)} className="jb-card jb-rise jb-lift text-left p-5" style={{ animationDelay: `${i * 50}ms` }}>
                                <span className="flex items-start justify-between gap-2">
                                    <b className="text-[16px]"><Ico e="📣" /> {ic(x.name)}</b>
                                    <span className="text-[11.5px] font-bold rounded-full px-2 py-0.5" style={{ background: x.status === 'DONE' ? 'var(--cream2)' : 'var(--okbg)' }}>{ic(x.status === 'DONE' ? 'Finished' : 'Running')}</span>
                                </span>
                                <span className="block text-[12.5px] mt-0.5" style={{ color: 'var(--muted)' }}>{(x.team || []).map(m => m.name).join(', ')} · {dateLabel(toMs(x.createdAt))}</span>
                                <span className="grid grid-cols-4 gap-2 mt-3 text-[12px]">
                                    {[['Leads', t?.leads], ['Called', t?.called], ['Interested', t?.hot], ['Admissions', t?.admitted]].map(([k, n]) => (
                                        <span key={k} className="rounded-xl px-2 py-1.5" style={{ background: 'var(--cream)' }}><b className="block text-[16px] tabular-nums">{ic(n ?? '…')}</b>{ic(k)}</span>
                                    ))}
                                </span>
                                {t?.waiting > 0 && <span className="block text-[12.5px] font-bold mt-2 rounded-xl px-2.5 py-1.5" style={{ background: 'var(--butterbg, var(--cream2))' }}>{ic(`🎧 ${t.waiting.toLocaleString('en-IN')} not given to a caller yet · open to give them out`)}</span>}
                            </button>
                        );
                    })}
                </div>
            )}
        </div>
    );
};
