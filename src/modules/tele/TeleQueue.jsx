// Calling queue for a telecaller (web now, the ERP Android app next).
// Next lead on top, one tap to call from the phone's SIM, then a quick
// after-call sheet: result, stage, call-back time, note. Then the next lead.
// Until the Android app reads the call log, talk time is estimated from the
// time spent away from the page during the call, and labelled as such.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Card, Empty, Tile, Count, Contact, Layer, Seg } from '../../components/j';
import { useToast } from '../../components/j/context';
import { toMs } from '../../components/j/util';
import { dateLabel, timeLabel } from '../j/data';
import { useSearchParams } from 'react-router-dom';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../../firebase';
import { addTalk } from '../../services/perfService';
import { subscribeMyQueue, subscribeCalls, logCall, setTeleRating } from '../../services/teleService';
import { RatingPicker } from '../../components/j/LeadBits';
import { CallRecording } from '../../components/j/CallRecording';
import { getCounsellorsByCenter } from '../../services/userService';
import { inApp, dial as phoneDial, waitForCallLog, lastOutgoingTo, uploadRecording, onCallEnded, canComeBack, openComeBackSettings, phonePermissions, ensurePermissions, openAppSettings } from '../../services/phone';
import { STAGE, STAGES, RESULTS, RESULT, resultOf, groupOf, VISITED } from './constants';
import { workTime } from './workTime.js';
import { callTotals, talkLabel } from './callTeams.js';
import { useToday } from '../../components/j/useMinute';
import TargetCard from '../perf/TargetCard';
import CallScreen from './CallScreen';
import { Ico, ic } from '../../components/Ico';
import { useLeadOptions, lostReasons } from '../../utils/leadOptions';
import LeadFilterBar from './LeadFilterBar';
import DateFilter from './DateFilter';
import { useBoard } from '../perf/useBoard';
import { hms, countsTalk, timerTalk } from '../../utils/targets';
import { VisitList } from './VisitList';
import { leadHit } from './leadSearch';
import { applyFilters, activeCount, EMPTY as NO_FILTERS, scoreOf, daysSinceCall, visitDays, visitOn } from './leadFilters';
import { orderQueue, narrowQueue, nextInList } from './queueOrder';
const stageOpen = (s) => STAGE[s || 'NEW']?.open !== false;
// Which part of the queue to call now (Aditya, 17 Dec 2026): everything in
// order, only new leads, only call-backs due, or leads left 3+ days.
const PARTS = [{ value: 'ALL', label: 'Everything' }, { value: 'NEW', label: 'New leads' }, { value: 'DUE', label: 'Call-backs due' }, { value: 'STALE', label: 'Waiting 3+ days' }];

const ymd = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// Follow-ups grouped like TeleCRM: overdue, today, tomorrow, later.
const followGroups = (leads, now) => {
    const today = ymd(now), tomorrow = ymd(now + 864e5);
    const open = leads.filter(l => l.nextFollowUp && STAGE[l.stage || 'NEW']?.open !== false)
        .sort((a, b) => String(a.nextFollowUp).localeCompare(String(b.nextFollowUp)));
    const d = (l) => String(l.nextFollowUp).slice(0, 10);
    return [
        ['⚠️ Overdue', open.filter(l => d(l) < today), 'var(--t-coral)'],
        ['📅 Today', open.filter(l => d(l) === today), 'var(--t-butter)'],
        ['🌤️ Tomorrow', open.filter(l => d(l) === tomorrow), 'var(--t-blue)'],
        ['🗓️ Later', open.filter(l => d(l) > tomorrow), 'var(--cream2)'],
    ];
};

// z-[80]: it also opens from a lead's history panel (z-[70]) and used to come
// up hidden behind it, so "Log a call" looked dead (28 Dec 2026).
export const AfterCall = ({ lead, started: startedProp, number: numberProp, onClose, onSaved, user }) => {
    useLeadOptions();
    // Logged by hand ("Log a call", or the call was dialled outside the app):
    // take the newest call to this lead from the phone's call log in the last
    // 3 hours, so it still gets its real talk time and recording (22 Dec 2026).
    // Before, such calls were saved with 0 talk time and no recording.
    const [found, setFound] = useState(null);
    const started = startedProp || found?.at || null;
    const number = numberProp || found?.number || null;
    useEffect(() => {
        if (!inApp() || startedProp) return undefined;
        let live = true;
        const after = Math.max(Date.now() - 3 * 3600000, (toMs(lead.lastCallAt) || 0) + 60000);
        lastOutgoingTo([lead.phone, lead.parentPhone], after).then(c => { if (live && c) setFound(c); });
        return () => { live = false; };
    }, [startedProp, lead.phone, lead.parentPhone, lead.lastCallAt]);
    const toast = useToast();
    const [secs, setSecs] = useState(() => (started ? Math.max(0, Math.round((Date.now() - started) / 1000) - 8) : 0));
    const [source, setSource] = useState(() => (inApp() && started ? 'reading' : 'estimate')); // reading | estimate | timer | calllog
    const longest = useRef(0); // the longest part of a call dialled twice, to match its recording
    const [tick, setTick] = useState(() => Date.now());
    useEffect(() => { if (source !== 'reading') return undefined; const t = setInterval(() => setTick(Date.now()), 1000); return () => clearInterval(t); }, [source]);
    const [result, setResult] = useState(secs >= 20 ? 'CONNECTED' : 'NO_ANSWER');
    const picked = useRef(false); // the telecaller chose the result by hand
    // The stage stays as it is on a missed call; the automatic rule moves a new
    // lead to DNP after 3 unanswered calls in a row (Automatic rules tab).
    const [stage, setStage] = useState(lead.stage || 'NEW');
    // In the Android app the phone's call log has the real talk time. Its row
    // lands only after the hang-up, and up to ~10 s later on Xiaomi / Oppo /
    // Vivo, so keep looking (one read after 1.2 s missed it: 20 Dec 2026 fix).
    useEffect(() => {
        if (!inApp() || !started) return undefined;
        let live = true;
        waitForCallLog(number || lead.phone, started, { patience: 25000, isLive: () => live }).then(r => {
            if (!live) return;
            if (!r || r.type === 'NOT_FOUND') { setSource('estimate'); return; }
            if (r.type === 'TIMER') {
                // The call log gave nothing: use the time the app measured. It can't
                // tell ringing from talking, so the caller's own choice decides.
                setSecs(timerTalk(r.offHook, true)); setSource('timer');
                if (!picked.current) setResult(timerTalk(r.offHook, false) > 0 ? 'CONNECTED' : 'NO_ANSWER');
                return;
            }
            longest.current = r.longest || 0;
            setSecs(r.talkSeconds); setSource('calllog');
            if (!picked.current) setResult(r.talkSeconds > 0 ? 'CONNECTED' : 'NO_ANSWER');
        });
        return () => { live = false; };
    }, [started, number, lead.phone]);
    // A visit already booked keeps its day and time unless the caller changes it.
    const booked = ['VISIT_SCHEDULED', 'VISIT_RESCHEDULED'].includes(lead.stage) && visitOn(lead).day >= ymd(Date.now()) ? visitOn(lead) : { day: '', time: '' };
    const [day, setDay] = useState(booked.day);
    const [time, setTime] = useState(booked.time);
    const [note, setNote] = useState('');
    const [reason, setReason] = useState(lead.lostReason || 'Unknown Reason');
    const [busy, setBusy] = useState(false);
    const [team, setTeam] = useState([]);
    // A counsellor calling their own campaign leads meets the parents themselves:
    // the lead goes to their own Admissions, no pick needed (Aditya, 6 Dec 2026).
    // Older College Road counsellor logins carry role STAFF (Aditya, 17 Dec 2026).
    const isCounsellorRole = (r) => { const x = String(r || '').toUpperCase(); return x.startsWith('COUNSEL') || x === 'STAFF'; };
    const meCounsellor = isCounsellorRole(user?.role);
    const [cn, setCn] = useState(lead.counsellorUid || (meCounsellor ? user?.uid : '') || '');
    useEffect(() => {
        let live = true;
        getCounsellorsByCenter(lead.centerId || user?.centerId || '').then(list => {
            if (live) setTeam(list.filter(u => isCounsellorRole(u.role) || String(u.role || '').toUpperCase() === 'MANAGER').sort((a, b) => String(a.name).localeCompare(String(b.name))));
        });
        return () => { live = false; };
    }, [lead.centerId, user?.centerId]);
    const toBoard = STAGE[stage]?.hot || !!lead.promotedLeadId; // pick the counsellor who will meet the parents
    const needsDate = result === 'CALL_LATER' || ['VISIT_SCHEDULED', 'VISIT_RESCHEDULED'].includes(stage);

    const save = async () => {
        if (needsDate && !day) { toast('📅', 'Pick the call-back or visit date'); return; }
        if (STAGE[stage]?.promote && !lead.promotedLeadId && !cn && !lead.counsellorUid) { toast('🧑‍🏫', 'Pick the counsellor who will meet the parents'); return; }
        setBusy(true);
        try {
            const r = await logCall(lead, {
                result, stage, note: note.trim(), talkSeconds: result === 'CONNECTED' ? secs : 0, talkSource: countsTalk(source) ? source : 'estimate',
                startedAt: started || Date.now(), nextFollowUp: day ? `${day}${time ? ` ${time}` : ''}` : null,
                lostReason: groupOf(stage) === 'LOST' ? reason : null,
                selfPromote: meCounsellor && cn === user?.uid,
                counsellor: toBoard && cn ? { uid: cn, name: team.find(u => u.uid === cn)?.name || (cn === user?.uid ? user?.name : '') || lead.counsellorName || 'Counsellor' } : null,
            }, user);
            const who = toBoard && cn ? (cn === user?.uid ? 'you' : team.find(u => u.uid === cn)?.name) : null;
            toast(r.promotedLeadId ? '🏫' : '✅', r.promotedLeadId ? `${lead.studentName} visited: now on the Admissions board${who ? ` with ${who}` : ''}`
                : r.otherCentre ? 'Call saved. This number is already an enquiry at the other centre, so ask your Manager to arrange the visit.'
                : r.queued ? 'Call kept on this phone. It goes to the ERP when the internet is back.'
                : r.archived ? 'Call saved. 3 people have now closed this lead, so it is archived.' : 'Call saved');
            if (inApp() && started && r.id) {
                // In the background, so the queue moves on: if the sheet was saved
                // before the call log had the call, fix the talk time on the call
                // and today's target, then upload the phone recorder's file.
                const phoneNo = number || lead.phone;
                const known = source === 'calllog';
                (known ? Promise.resolve({ talkSeconds: secs, type: 'KNOWN' }) : waitForCallLog(phoneNo, started, { patience: 30000 })).then(async (log) => {
                    const timed = log?.type === 'TIMER';
                    if (timed && source !== 'timer' && result === 'CONNECTED') {
                        // Saved before the phone's timer was read: put it in now.
                        const t = timerTalk(log.offHook, true);
                        await updateDoc(doc(db, 'calls', r.id), { talkSeconds: t, talkSource: 'timer' }).catch(e => console.warn('talk fix', e));
                        if (t > 0) addTalk(user, t, started).catch(e => console.warn('perf', e));
                    }
                    const real = log && !timed && log.type !== 'NOT_FOUND';
                    const talk = real ? Math.max(0, Math.round(log.talkSeconds || 0)) : (result === 'CONNECTED' ? secs : 0);
                    if (real && !known) {
                        const before = result === 'CONNECTED' ? secs : 0;
                        await updateDoc(doc(db, 'calls', r.id), { talkSeconds: talk, talkSource: 'calllog' }).catch(e => console.warn('talk fix', e));
                        const more = talk - (source === 'timer' ? before : 0); // the estimate counted 0, the timer its own time
                        if (more > 0) addTalk(user, more, started).catch(e => console.warn('perf', e));
                        if (talk !== before) console.info('talk time from call log', before, '->', talk);
                    }
                    if (talk <= 0 && result !== 'CONNECTED') return;
                    const u = await uploadRecording({ callId: r.id, number: phoneNo, since: started, uid: user?.uid, talkSeconds: real ? log.longest || longest.current || talk : 0 });
                    if (u.uploaded) toast('🎙️', 'Call recording saved');
                    else if (u.reason === 'no recording found') toast('🎙️', 'No recording found yet. In the Phone app open the call, press Share and pick KAP ERP.');
                }).catch(e => { console.error(e); toast('⚠️', 'Could not upload the recording'); });
            }
            onSaved();
        } catch (e) { console.error(e); toast('⚠️', 'Could not save. Check the connection and try again.'); }
        setBusy(false);
    };

    const chip = (on) => `jb-act ${on ? 'jb-act-ink' : 'jb-act-line'}`;
    return (
        <Layer>
            <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center" style={{ background: 'rgba(20,28,24,.35)' }} onClick={onClose}>
                <div className="jb-card jb-rise w-full sm:max-w-[560px] max-h-[92vh] overflow-y-auto" style={{ padding: 20, borderRadius: '24px 24px 0 0' }} onClick={e => e.stopPropagation()}>
                    <div className="flex items-start justify-between gap-3">
                        <div>
                            <h2 className="jb-h text-[19px]">How did the call go?</h2>
                            <p className="text-[13px]" style={{ color: 'var(--muted)' }}>{ic(lead.studentName)} · {ic(source === 'calllog' ? `talked ${hms(secs)} (from the phone's call log)` : source === 'timer' ? `${hms(secs)} by the phone timer. It counts when you pick Connected.` : source === 'reading' ? `${hms((tick - started) / 1000)} since Call was pressed, reading the exact talk time…` : secs ? `about ${hms(secs)} since Call was pressed` : 'logged by hand')}</p>
                        </div>
                        <button type="button" onClick={onClose} className="jb-act jb-act-line" aria-label="Close"><Ico e="✕" /></button>
                    </div>
                    <p className="text-[12px] font-bold mt-4 mb-1.5" style={{ color: 'var(--muted)' }}>CALL RESULT</p>
                    <div className="flex flex-wrap gap-1.5">
                        {RESULTS.map(r => <button key={r.id} type="button" className={chip(result === r.id)} style={{ padding: '7px 11px', fontSize: 13 }} onClick={() => { picked.current = true; setResult(r.id); }}>{ic(r.e)} {ic(r.label)}</button>)}
                    </div>
                    <p className="text-[12px] font-bold mt-4 mb-1.5" style={{ color: 'var(--muted)' }}>LEAD STAGE</p>
                    <div className="flex flex-wrap gap-1.5">
                        {STAGES.filter(s => s.id !== 'ENROLLED' || lead.stage === 'ENROLLED').map(s => <button key={s.id} type="button" className={chip(stage === s.id)} style={{ padding: '6px 10px', fontSize: 12.5 }} onClick={() => setStage(s.id)}>{ic(s.label)}</button>)}
                    </div>
                    {groupOf(stage) === 'LOST' && (
                        <>
                            <p className="text-[12px] font-bold mt-4 mb-1.5" style={{ color: 'var(--muted)' }}>WHY WAS IT LOST?</p>
                            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Lost reason">
                                {[...new Set([...lostReasons(), 'Unknown Reason'])].map(r => <button key={r} type="button" role="radio" aria-checked={reason === r} className={chip(reason === r)} style={{ padding: '6px 10px', fontSize: 12.5 }} onClick={() => setReason(r)}>{ic(r)}</button>)}
                            </div>
                        </>
                    )}
                    {STAGE[stage]?.promote && !lead.promotedLeadId && !(meCounsellor && cn === user?.uid) && <p className="text-[12.5px] mt-2 rounded-xl px-3 py-2" style={{ background: 'var(--okbg)' }}><Ico e="🏫" /> Pick the counsellor who will meet the parents. Saving puts the lead on the Admissions board with them.</p>}
                    {toBoard && !lead.promotedLeadId && meCounsellor && cn === user?.uid && <p className="text-[12.5px] mt-3 rounded-xl px-3 py-2" style={{ background: 'var(--okbg)' }}><Ico e="🎓" /> {ic(VISITED.includes(stage) ? 'Visited: saving puts this lead on your own Admissions board.' : 'It stays in your calling list. When the parents visit, mark a "Visit done" stage and it moves to your own Admissions board.')}</p>}
                    {toBoard && (
                        <label className="block mt-4 text-[12px] font-bold" style={{ color: 'var(--muted)' }}>COUNSELLOR FOR THE VISIT
                            <select value={cn} onChange={e => setCn(e.target.value)} className="mt-1 w-full rounded-xl px-3 py-2.5 text-[14px] font-semibold" style={{ background: 'var(--panel)', border: '1px solid var(--line)', color: 'var(--ink)' }}>
                                {!cn && <option value="">Pick a counsellor</option>}
                                {meCounsellor && <option value={user?.uid}>{ic(`${user?.name || 'Me'} (me)`)}</option>}
                                {team.filter(u => !(meCounsellor && u.uid === user?.uid)).map(u => <option key={u.uid} value={u.uid}>{ic(u.name)}{ic(String(u.role).toUpperCase() === 'MANAGER' ? ' (Manager)' : '')}</option>)}
                            </select>
                            <span className="block font-normal text-[12px] mt-1">They will see your notes when the parents walk in.</span>
                        </label>
                    )}
                    <div className="grid grid-cols-2 gap-2 mt-4">
                        <label className="text-[12px] font-bold" style={{ color: 'var(--muted)' }}>{ic(needsDate ? 'DATE *' : 'CALL BACK ON')}
                            <input type="date" value={day} min={ymd(Date.now())} onChange={e => setDay(e.target.value)} className="mt-1 w-full rounded-xl px-3 py-2 text-[14px]" style={{ background: 'var(--panel)', border: '1px solid var(--line)', color: 'var(--ink)' }} />
                        </label>
                        <label className="text-[12px] font-bold" style={{ color: 'var(--muted)' }}>TIME
                            <input type="time" value={time} onChange={e => setTime(e.target.value)} className="mt-1 w-full rounded-xl px-3 py-2 text-[14px]" style={{ background: 'var(--panel)', border: '1px solid var(--line)', color: 'var(--ink)' }} />
                        </label>
                    </div>
                    <textarea value={note} onChange={e => setNote(e.target.value)} rows={2} maxLength={500} placeholder="Note, e.g. Wants NEET 2 year, will visit with father on Sunday"
                        className="mt-3 w-full rounded-xl px-3 py-2 text-[14px]" style={{ background: 'var(--panel)', border: '1px solid var(--line)', color: 'var(--ink)' }} />
                    <button type="button" disabled={busy} onClick={save} className="jb-act jb-act-ink w-full justify-center mt-3" style={{ padding: '12px', fontSize: 15 }}>{ic(busy ? 'Saving…' : 'Save and next lead →')}</button>
                </div>
            </div>
        </Layer>
    );
};

const TeleQueue = ({ userProfile }) => {
    useLeadOptions();
    const uid = userProfile?.uid;
    const toast = useToast();
    const [leads, setLeads] = useState(null);
    const [calls, setCalls] = useState([]);
    const [selId, setSelId] = useState(null);
    const [calling, setCalling] = useState(null); // { id, at }
    const [sheet, setSheet] = useState(null); // { lead, started }
    const [now, setNow] = useState(() => Date.now());
    const away = useRef(null);
    const [view, setView] = useState('QUEUE');
    const [find, setFind] = useState('');
    const [stageF, setStageF] = useState('');
    const [fx, setFx] = useState(NO_FILTERS); // My leads filters
    const [part, setPart] = useState('ALL'); // queue: which leads
    // Queue: one stage only. Kept while the caller visits other pages.
    const stageKey = `kap_q_stage_${uid || ''}`;
    const [qStage, setQStage] = useState(() => { try { const s = sessionStorage.getItem(stageKey) || ''; return STAGE[s]?.open ? s : ''; } catch { return ''; } });
    useEffect(() => { try { sessionStorage.setItem(stageKey, qStage); } catch { /* private mode */ } }, [stageKey, qStage]);
    const [qFx, setQFx] = useState(NO_FILTERS); // queue: filters brought from My leads
    const [byScore, setByScore] = useState(false); // queue: best UNSAT score first
    const [auto, setAuto] = useState(() => { try { return localStorage.getItem('kap_autodial') === '1'; } catch { return false; } });
    const [countdown, setCountdown] = useState(null); // { lead, n }
    useEffect(() => { try { localStorage.setItem('kap_autodial', auto ? '1' : '0'); } catch { /* private mode */ } }, [auto]);

    useEffect(() => (uid ? subscribeMyQueue(uid, setLeads) : undefined), [uid]);
    // Moves on at midnight: a phone left open kept counting yesterday's calls.
    const today = useToday();
    useEffect(() => (uid ? subscribeCalls(null, today, setCalls, uid) : undefined), [uid, today]);
    useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(t); }, []);

    // What was called last (fresh lead or call-back), so the queue takes turns
    // between the two and fresh leads keep coming (Aditya, 21 Dec 2026).
    const [lastKind, setLastKind] = useState(() => { try { return sessionStorage.getItem('kap_q_last') || null; } catch { return null; } });
    useEffect(() => { try { if (lastKind) sessionStorage.setItem('kap_q_last', lastKind); } catch { /* private mode */ } }, [lastKind]);
    const v0 = useMemo(() => orderQueue(leads || [], now, stageOpen, lastKind), [leads, now, lastKind]);
    // The queue narrowed by the chips above it (see narrowQueue).
    const v = useMemo(() => narrowQueue(v0, { part, stage: qStage, fx: qFx, byScore }, now, stageOpen), [v0, part, qStage, qFx, byScore, now]);
    const ownList = !!qStage || activeCount(qFx) > 0; // the caller picked who to call
    const narrowed = ownList || part !== 'ALL' || byScore;
    const showEveryone = () => { setPart('ALL'); setQStage(''); setQFx(NO_FILTERS); setByScore(false); setSelId(null); };
    const leftToCall = v.queue.filter(l => !v.doneIds.has(l.id)).length;
    // Every open stage the caller has leads in, with how many; the chosen one
    // stays listed even when its last lead has moved on.
    const queueStages = useMemo(() => {
        const n = {};
        [...v0.queue, ...v0.later].forEach(l => { const k = l.stage || 'NEW'; n[k] = (n[k] || 0) + 1; });
        return STAGES.filter(st => n[st.id] || st.id === qStage).map(st => ({ ...st, n: n[st.id] || 0 }));
    }, [v0, qStage]);
    // Opened from My leads: the queue goes on with the same filters.
    const openFromMine = (l) => {
        setPart('ALL'); setQStage(stageF && stageOpen(stageF) ? stageF : '');
        setQFx(fx); setByScore(fx.sort === 'SCORE');
        openLead(l.id);
    };
    const cur = (selId && (leads || []).find(l => l.id === selId)) || v.queue[0];

    // When the dialer hands control back, open the after-call sheet.
    useEffect(() => {
        const onVis = () => {
            if (document.hidden) { if (calling) away.current = Date.now(); return; }
            if (calling && away.current) {
                const lead = (leads || []).find(l => l.id === calling.id);
                if (lead) setSheet({ lead, started: calling.at, number: calling.number });
                setCalling(null); away.current = null;
            }
        };
        document.addEventListener('visibilitychange', onVis);
        // The app also hears the hang-up itself, even if the page never hid.
        const off = onCallEnded(() => {
            if (!calling) return;
            const lead = (leads || []).find(l => l.id === calling.id);
            if (lead) setSheet(s => s || { lead, started: calling.at, number: calling.number });
            setCalling(null); away.current = null;
        });
        return () => { document.removeEventListener('visibilitychange', onVis); off(); };
    }, [calling, leads]);
    // On a laptop the page never hides during a call, so nothing told the queue
    // that the call was over and the form never opened (28 Dec 2026).
    const finishCall = () => {
        const lead = calling && (leads || []).find(l => l.id === calling.id);
        if (lead) setSheet({ lead, started: calling.at, number: calling.number });
        setCalling(null); away.current = null;
    };
    // Open one lead and bring it into view (the numbers sit above it on a phone).
    const [jump, setJump] = useState(0);
    const openLead = (id) => { setSelId(id); setView('QUEUE'); setJump(Date.now()); };
    useEffect(() => {
        if (!jump) return undefined;
        const t = setTimeout(() => document.getElementById('call-screen')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
        return () => clearTimeout(t);
    }, [jump]);
    // ?lead=… comes from the search box at the top and from Missed calls.
    const [params, setParams] = useSearchParams();
    const wanted = params.get('lead');
    useEffect(() => {
        if (!wanted || leads === null) return;
        if (leads.some(l => l.id === wanted)) openLead(wanted);
        else toast('ℹ️', 'This lead is not in your list any more.');
        setParams({}, { replace: true });
    }, [wanted, leads]); // eslint-disable-line react-hooks/exhaustive-deps
    // Without the call log the app can only time calls itself: say so, and fix it here.
    const [logOff, setLogOff] = useState(false);
    useEffect(() => {
        if (!inApp()) return undefined;
        const look = () => phonePermissions().then(p => setLogOff(!!p && (!p.callLog || p.phoneState === false)));
        look();
        const on = () => { if (!document.hidden) look(); };
        document.addEventListener('visibilitychange', on);
        return () => document.removeEventListener('visibilitychange', on);
    }, []);
    const allowLog = async () => {
        const p = await ensurePermissions().catch(() => null);
        const off = !p || !p.callLog || p.phoneState === false;
        setLogOff(off);
        if (off) openAppSettings(); // refused before: Android no longer asks
    };
    const [comeBack, setComeBack] = useState(true);
    useEffect(() => { canComeBack().then(setComeBack); }, []);

    const stats = useMemo(() => ({
        work: workTime(calls),
        ...callTotals(calls, (stage) => STAGE[stage]?.hot),
    }), [calls]);


    // The same talk time as the target ring: only the phone's call log counts.
    // Calls timed on a laptop are shown beside it (the tile used to add them).
    const { rows: board } = useBoard({ period: 'TODAY', centre: userProfile?.centerId || 'ALL', money: false, mine: uid });
    const myDay = board?.find(r => r.uid === uid);
    const phoneTalk = myDay ? myDay.todayTalk : calls.reduce((s, c) => s + (countsTalk(c.talkSource) ? Number(c.talkSeconds) || 0 : 0), 0);
    const laptopTalk = calls.reduce((s, c) => s + (c.talkSource === 'estimate' ? Number(c.talkSeconds) || 0 : 0), 0);

    const dial = (l, number, e) => {
        away.current = null;
        if (inApp()) {
            // Native call on the telecaller's SIM, so the call log has it.
            e?.preventDefault();
            setCalling({ id: l.id, at: Date.now(), number }); // set first: the dialer hides the app at once
            phoneDial(number).catch(() => { setCalling(null); toast('⚠️', 'Could not start the call. Allow phone access in Settings.'); });
            return;
        }
        setCalling({ id: l.id, at: Date.now(), number });
    };

    // Auto-dial: after saving, count down 5 s and call the next lead.
    useEffect(() => {
        if (!countdown) return undefined;
        if (countdown.n <= 0) {
            const l = countdown.lead; setCountdown(null); setSelId(l.id);
            dial(l, l.phone);
            return undefined;
        }
        const t = setTimeout(() => setCountdown(c => (c ? { ...c, n: c.n - 1 } : c)), 1000);
        return () => clearTimeout(t);
    }, [countdown]); // eslint-disable-line react-hooks/exhaustive-deps
    const savedNext = (savedId) => {
        setSheet(null); setSelId(null);
        const k = v0.kind[savedId];
        if (k === 'FRESH' || k === 'DUE') setLastKind(k);
        if (ownList) {
            // A chosen stage or filter: go on down that same list.
            const nx = nextInList(v.queue, savedId, v.doneIds);
            setSelId(nx?.id || null);
            if (nx && auto && inApp()) setCountdown({ lead: nx, n: 5 });
            return;
        }
        if (!auto || !inApp()) return;
        // Same turn rule as the queue: after a fresh lead a call-back, and back.
        const rest = v.queue.filter(l => l.id !== savedId);
        const want = k === 'FRESH' ? 'DUE' : k === 'DUE' ? 'FRESH' : null;
        const next = (part === 'ALL' && !byScore && want && rest.slice(0, 3).find(l => v0.kind[l.id] === want)) || rest[0];
        if (next) setCountdown({ lead: next, n: 5 });
    };
    const q = find.trim().toLowerCase();
    const allMine = applyFilters((leads || []).filter(l => (!stageF || (l.stage || 'NEW') === stageF)
        && leadHit(l, q)), fx, now, stageOpen);
    const stageCounts = (leads || []).reduce((m, l) => { const k = l.stage || 'NEW'; m[k] = (m[k] || 0) + 1; return m; }, {});
    const groups = followGroups(leads || [], now);

    if (leads === null) return <div className="jb-sk h-[480px] rounded-3xl" />;

    return (
        <div className="space-y-5 w-full">
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="jb-h text-[26px]">Calling queue</h1>
                    <p className="jb-sub text-[14px]">{ic(v0.queue.length ? `${v0.due} call-backs due · ${v0.fresh} new leads` : 'Nothing left to call right now')}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Seg size="sm" label="View" value={view} onChange={setView} pillBg="var(--ink)" onInk="var(--on-ink)"
                        options={[{ value: 'QUEUE', label: '📞 Queue' }, { value: 'FOLLOW', label: `⏰ Follow-ups ${groups[0][1].length + groups[1][1].length || ''}`.trim() }, { value: 'VISITS', label: '🏫 Visits' }, { value: 'ALL', label: '📋 My leads' }]} />
                    {inApp() && <button type="button" aria-pressed={auto} onClick={() => setAuto(a => !a)} className={`jb-act ${auto ? 'jb-act-ink' : 'jb-act-line'}`}><Ico e="⚡" /> Auto-dial {ic(auto ? 'on' : 'off')}</button>}
                </div>
            </div>

            {countdown && (
                <div role="status" className="jb-rise flex flex-wrap items-center gap-3 rounded-[20px] px-4 py-3" style={{ background: 'var(--pine)', color: '#fff' }}>
                    <span className="jb-pop w-10 h-10 rounded-full flex items-center justify-center text-[18px] font-extrabold" key={countdown.n} style={{ background: '#fff', color: 'var(--ink)' }}>{ic(countdown.n)}</span>
                    <span className="flex-1 min-w-[160px]"><b className="block">Calling {ic(countdown.lead.studentName)} next</b><span className="text-[12.5px]" style={{ color: '#DCE8D2' }}>{ic(countdown.lead.phone)} · {ic(STAGE[countdown.lead.stage || 'NEW'].label)}</span></span>
                    <button type="button" className="jb-act" style={{ background: '#fff', color: '#1D2A22' }} onClick={() => { const l = countdown.lead; setCountdown(null); setSelId(l.id); dial(l, l.phone); }}>Call now</button>
                    <button type="button" className="jb-act" style={{ background: 'rgba(255,255,255,.15)', color: '#fff' }} onClick={() => setCountdown(null)}>Stop</button>
                </div>
            )}

            {logOff && (
                <div className="flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3" style={{ background: 'var(--t-coral)' }}>
                    <span className="flex-1 min-w-[200px] text-[13.5px]"><b className="block">Your exact talk time is not being read</b>Allow "Phone" and "Call logs" for this app, so every second counts to your target.</span>
                    <button type="button" className="jb-act jb-act-ink" onClick={allowLog}>Allow</button>
                </div>
            )}
            {inApp() && !comeBack && (
                <div className="flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3" style={{ background: 'var(--t-butter)' }}>
                    <span className="flex-1 min-w-[200px] text-[13.5px]"><b className="block">Come back to the app after each call</b>Turn on "Display over other apps" for KAP ERP. Until then, tap the "Call ended" notification.</span>
                    <button type="button" className="jb-act jb-act-ink" onClick={() => { openComeBackSettings(); setTimeout(() => canComeBack().then(setComeBack), 4000); }}>Turn it on</button>
                </div>
            )}
            <TargetCard userProfile={userProfile} compact hideBehind={(leads || []).length === 0} />

            {/* The visit list has its own boxes: these stay out of its way. */}
            <div className={view === 'VISITS' ? 'hidden' : 'jb-grid4'}>
                <Tile tone="blue" emoji="📋" title="Left to call" value={<Count value={leftToCall} />} sub={`${(leads || []).length} leads with you`} />
                <Tile tone="sage" emoji="📞" title="Calls today" value={<Count value={stats.n} />} sub={`${stats.conn} connected`} delay={60} />
                <Tile tone="butter" emoji="⏱️" title="Talk time" value={hms(phoneTalk)} sub={laptopTalk >= 30 ? `Measured on the phone · ${hms(laptopTalk)} more timed on a laptop, not counted` : 'Measured on the phone, to the second'} delay={120} />
                <Tile tone="coral" emoji="🕘" title="Work time" value={talkLabel(stats.work.active)} sub={stats.work.first ? `${timeLabel(stats.work.first)} – ${timeLabel(stats.work.last)} · ${stats.interested} interested` : 'Starts with your first call'} delay={180} />
            </div>

            {view === 'VISITS' && <VisitList leads={leads || []} onOpen={(l) => openLead(l.id)} />}

            {view === 'FOLLOW' && (
                <div className="grid gap-4 md:grid-cols-2">
                    {groups.map(([title, list, bg], gi) => (
                        <Card key={title} title={`${title} · ${list.length}`} delay={gi * 60}>
                            {list.length === 0 ? <p className="text-[13px]" style={{ color: 'var(--muted)' }}>Nothing here.</p> : (
                                <div className="space-y-1.5">
                                    {list.slice(0, 30).map(l => (
                                        <div key={l.id} className="flex items-center gap-2 rounded-2xl px-3 py-2" style={{ background: bg }}>
                                            <span className="flex-1 min-w-0"><b className="block text-[13.5px] truncate">{ic(l.studentName)}</b>
                                                <span className="block text-[11.5px] truncate" style={{ color: 'var(--muted)' }}><Ico e="⏰" /> {ic(l.nextFollowUp)} · {ic(STAGE[l.stage || 'NEW'].label)}{ic(l.lastNote ? ` · ${l.lastNote}` : '')}</span></span>
                                            <a data-queue="1" href={`tel:+91${l.phone}`} onClick={(e) => { setSelId(l.id); setView('QUEUE'); dial(l, l.phone, e); }} className="jb-act jb-act-ink !py-2"><Ico e="📞" /> Call</a>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </Card>
                    ))}
                </div>
            )}

            {view === 'ALL' && (
                <Card title={`My leads · ${allMine.length}`} right={
                    <label className="flex items-center gap-2 rounded-full px-3 h-[38px]" style={{ background: 'var(--cream)', boxShadow: '0 0 0 1px var(--line)' }}>
                        <span aria-hidden="true"><Ico e="🔎" /></span>
                        <input value={find} onChange={e => setFind(e.target.value)} placeholder="Name or phone" aria-label="Search my leads" className="w-[150px] text-[13px]" style={{ border: 0, background: 'transparent', outline: 'none' }} />
                    </label>}>
                    <div className="flex flex-wrap gap-1.5 mb-3">
                        <button type="button" aria-pressed={!stageF} onClick={() => setStageF('')} className={`jb-act ${!stageF ? 'jb-act-ink' : 'jb-act-line'}`} style={{ padding: '5px 10px', fontSize: 12 }}>All {ic((leads || []).length)}</button>
                        {STAGES.filter(st => stageCounts[st.id]).map(st => (
                            <button key={st.id} type="button" aria-pressed={stageF === st.id} onClick={() => setStageF(st.id)} className={`jb-act ${stageF === st.id ? 'jb-act-ink' : 'jb-act-line'}`} style={{ padding: '5px 10px', fontSize: 12 }}>
                                <span className="inline-block w-2 h-2 rounded-full mr-1" style={{ background: st.tone }} />{ic(st.label)} {ic(stageCounts[st.id])}
                            </button>
                        ))}
                    </div>
                    <div className="mb-3"><LeadFilterBar compact value={fx} onChange={setFx} leads={leads || []} /></div>
                    <div className="space-y-1.5">
                        {allMine.slice(0, 60).map(l => (
                            <button key={l.id} type="button" onClick={() => openFromMine(l)} className="jb-row w-full text-left flex items-center gap-2" style={{ padding: '8px 10px', borderRadius: 14, background: 'var(--cream)' }}>
                                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: STAGE[l.stage || 'NEW'].tone }} />
                                <span className="flex-1 min-w-0"><b className="block text-[13px] truncate">{ic(l.studentName)}</b>
                                    <span className="block text-[11.5px] truncate" style={{ color: 'var(--muted)' }}>{ic(l.phone)} · {ic(STAGE[l.stage || 'NEW'].label)}{ic(l.callCount ? ` · called ${l.callCount}×` : '')}{ic(scoreOf(l) != null ? ` · UNSAT ${l.score || l.unsatScore}` : '')}{ic(stageOpen(l.stage) && (daysSinceCall(l, now) ?? 0) >= 3 ? ` · ${daysSinceCall(l, now)} days since last call` : '')}{ic(visitDays(l).length ? ` · visited ${dateLabel(new Date(visitDays(l).at(-1)).getTime())}` : '')}{ic(l.nextFollowUp ? ` · ⏰ ${l.nextFollowUp}` : '')}</span></span>
                                <span className="text-[12px] font-bold">Open ›</span>
                            </button>
                        ))}
                        {allMine.length === 0 && <p className="text-[13px]" style={{ color: 'var(--muted)' }}>No leads match.</p>}
                        {allMine.length > 60 && <p className="text-[12px] px-1" style={{ color: 'var(--muted)' }}>Showing 60 of {ic(allMine.length)}. Search to narrow down.</p>}
                    </div>
                </Card>
            )}

            {view === 'QUEUE' && v0.queue.length + v0.later.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                    <Seg size="sm" label="Call" value={part} onChange={(x) => { setPart(x); setSelId(null); }} options={PARTS} />
                    {(queueStages.length > 1 || qStage) && (
                        <select value={qStage} onChange={e => { setQStage(e.target.value); setSelId(null); }} className="jb-input !w-auto !py-1.5" aria-label="Stage">
                            <option value="">Every stage</option>
                            {queueStages.map(st => <option key={st.id} value={st.id}>{ic(`${st.label} (${st.n})`)}</option>)}
                        </select>
                    )}
                    <button type="button" aria-pressed={byScore} onClick={() => { setByScore(b => !b); setSelId(null); }} className={`jb-act ${byScore ? 'jb-act-ink' : 'jb-act-line'}`} style={{ padding: '6px 12px', fontSize: 12.5 }}><Ico e="🏅" /> Best UNSAT first</button>
                    <DateFilter value={qFx} onChange={(x) => { setQFx(x); setSelId(null); }} />
                    {activeCount({ ...qFx, dateKind: '' }) > 0 && <span className="jb-tag jb-tag-soft">My leads filters on</span>}
                    {narrowed && <span className="text-[12.5px]" style={{ color: 'var(--muted)' }}>{ic(`${leftToCall} to call${v.queue.length > leftToCall ? ` · ${v.queue.length - leftToCall} called today` : ''}`)}</span>}
                    {narrowed && <button type="button" onClick={showEveryone} className="jb-act jb-act-line" style={{ padding: '6px 12px', fontSize: 12.5 }}>Show every lead</button>}
                </div>
            )}

            {view !== 'QUEUE' ? null : !cur ? (
                <Card>
                    <div className="flex flex-col items-center text-center py-6 gap-2">
                        <span aria-hidden="true" className="jb-pop w-14 h-14 rounded-full grid place-items-center text-[22px]" style={{ background: 'var(--t-sage)' }}><Ico e="✅" /></span>
                        <b className="text-[18px] font-extrabold">{ic(v0.queue.length ? 'Nothing for this choice' : (leads || []).length ? 'All caught up' : 'No leads with you yet')}</b>
                        <p className="text-[13.5px] max-w-[420px]" style={{ color: 'var(--muted)' }}>{ic(v0.queue.length ? `${v0.queue.length} leads are still in your queue. Tap Show every lead above to see them.` : (leads || []).length ? 'Nobody is due for a call right now. Call-backs come back here on their day.' : 'New leads show here as soon as your Manager shares a campaign with you.')}</p>
                        {(leads || []).length > 0 && (
                            <div className="flex flex-wrap justify-center gap-2 mt-1">
                                <button type="button" className="jb-act jb-act-line" onClick={() => setView('FOLLOW')}><Ico e="⏰" /> See follow-ups</button>
                                <button type="button" className="jb-act jb-act-line" onClick={() => setView('ALL')}><Ico e="📋" /> All my leads</button>
                            </div>
                        )}
                    </div>
                </Card>
            ) : (
                // TeleCRM-style lead view (Aditya, 21 Dec 2026), see CallScreen.jsx.
                <div id="call-screen" style={{ scrollMarginTop: 12 }}><CallScreen cur={cur} queue={v.queue} later={v.later.filter(l => !v.queue.includes(l)).length} calledToday={v.doneIds.has(cur.id)} calling={calling ? { ...calling, name: (leads || []).find(l => l.id === calling.id)?.studentName } : null} onFinish={finishCall} onSelect={setSelId} onDial={dial}
                    onLog={(l) => setSheet({ lead: l, started: null })}
                    onRate={async (r) => { try { await setTeleRating(cur, r, userProfile); } catch (e) { console.error(e); toast('⚠️', 'Could not save the rating.'); } }} /></div>
            )}

            {calls.length > 0 && (
                <Card title="Today's calls" delay={160}>
                    <div className="space-y-1.5">
                        {calls.slice().sort((a, b) => (toMs(b.startedAt) || 0) - (toMs(a.startedAt) || 0)).slice(0, 15).map(c => (
                            <div key={c.id} className="flex flex-wrap items-center gap-x-3 text-[13px] rounded-xl px-3 py-1.5" style={{ background: 'var(--cream)' }}>
                                <span className="tabular-nums w-16 text-[12px]" style={{ color: 'var(--muted)' }}>{timeLabel(toMs(c.startedAt))}</span>
                                <b>{ic(c.studentName)}</b><span>{ic(resultOf(c).e)} {ic(resultOf(c).label)}</span>
                                <span className="jb-tag jb-tag-soft">{ic(STAGE[c.stage]?.label)}</span>
                                {c.nextFollowUp && <span className="text-[12px]" style={{ color: 'var(--muted)' }}><Ico e="⏰" /> {ic(c.nextFollowUp.length > 10 ? c.nextFollowUp : dateLabel(new Date(c.nextFollowUp).getTime()))}</span>}
                                {c.talkSeconds > 0 && <span className="tabular-nums font-semibold">{hms(c.talkSeconds)}</span>}
                                {c.result === 'CONNECTED' && <span className="ml-auto py-1"><CallRecording call={c} user={userProfile} compact /></span>}
                            </div>
                        ))}
                    </div>
                </Card>
            )}

            {sheet && <AfterCall lead={sheet.lead} started={sheet.started} number={sheet.number} user={userProfile} onClose={() => setSheet(null)}
                onSaved={() => savedNext(sheet.lead.id)} />}
        </div>
    );
};

export default TeleQueue;
