// Calling queue for a telecaller (web now, the ERP Android app next).
// Next lead on top, one tap to call from the phone's SIM, then a quick
// after-call sheet: result, stage, call-back time, note. Then the next lead.
// Until the Android app reads the call log, talk time is estimated from the
// time spent away from the page during the call, and labelled as such.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Card, Empty, Tile, Count, Contact, Layer, Seg } from '../../components/j';
import { useToast } from '../../components/j/context';
import { toMs, dayStart } from '../../components/j/util';
import { dateLabel, timeLabel, ago, programLabel } from '../j/data';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../../firebase';
import { addTalk } from '../../services/perfService';
import { subscribeMyQueue, subscribeCalls, logCall, setTeleRating } from '../../services/teleService';
import { RatingPicker } from '../../components/j/LeadBits';
import { CallRecording } from '../../components/j/CallRecording';
import { getCounsellorsByCenter } from '../../services/userService';
import { inApp, dial as phoneDial, waitForCallLog, uploadRecording, onCallEnded, canComeBack, openComeBackSettings } from '../../services/phone';
import { ratingText } from '../../utils/timeline';
import { STAGE, STAGES, RESULTS, RESULT, resultOf, groupOf, VISITED } from './constants';
import { workTime } from './workTime.js';
import TargetCard from '../perf/TargetCard';
import { Ico, ic } from '../../components/Ico';
import { useLeadOptions, lostReasons } from '../../utils/leadOptions';
import LeadFilterBar from './LeadFilterBar';
import { applyFilters, EMPTY as NO_FILTERS, scoreOf, daysSinceCall } from './leadFilters';
const stageOpen = (s) => STAGE[s || 'NEW']?.open !== false;
// Which part of the queue to call now (Aditya, 17 Dec 2026): everything in
// order, only new leads, only call-backs due, or leads left 3+ days.
const PARTS = [{ value: 'ALL', label: 'Everything' }, { value: 'NEW', label: 'New leads' }, { value: 'DUE', label: 'Call-backs due' }, { value: 'STALE', label: 'Waiting 3+ days' }];

const ymd = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const mins = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}m` : `${Math.round(s / 60)}m`);

// Order: call-backs that are due, then never-called leads, then the rest (oldest call first).
const orderQueue = (leads, now) => {
    const today = ymd(now); const nowKey = `${today} ${new Date(now).toTimeString().slice(0, 5)}`;
    const open = leads.filter(l => STAGE[l.stage || 'NEW']?.open !== false);
    const due = (l) => l.nextFollowUp && (l.nextFollowUp.length <= 10 ? l.nextFollowUp <= today : l.nextFollowUp <= nowKey);
    const calledToday = (l) => (toMs(l.lastCallAt) || 0) >= dayStart(now);
    const a = open.filter(due).sort((x, y) => String(x.nextFollowUp).localeCompare(String(y.nextFollowUp)));
    const b = open.filter(l => !due(l) && !l.callCount).sort((x, y) => (toMs(x.createdAt) || 0) - (toMs(y.createdAt) || 0));
    const c = open.filter(l => !due(l) && l.callCount && !calledToday(l) && !l.nextFollowUp).sort((x, y) => (toMs(x.lastCallAt) || 0) - (toMs(y.lastCallAt) || 0));
    const later = open.filter(l => !due(l) && l.callCount && (calledToday(l) || l.nextFollowUp));
    return { queue: [...a, ...b, ...c], due: a.length, fresh: b.length, later };
};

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

export const AfterCall = ({ lead, started, number, onClose, onSaved, user }) => {
    useLeadOptions();
    const toast = useToast();
    const [secs, setSecs] = useState(() => (started ? Math.max(0, Math.round((Date.now() - started) / 1000) - 8) : 0));
    const [source, setSource] = useState(() => (inApp() && started ? 'reading' : 'estimate')); // reading | estimate | calllog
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
            setSecs(r.talkSeconds); setSource('calllog');
            if (!picked.current) setResult(r.talkSeconds > 0 ? 'CONNECTED' : 'NO_ANSWER');
        });
        return () => { live = false; };
    }, [started, number, lead.phone]);
    const [day, setDay] = useState('');
    const [time, setTime] = useState('');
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
                result, stage, note: note.trim(), talkSeconds: result === 'CONNECTED' ? secs : 0, talkSource: source === 'calllog' ? 'calllog' : 'estimate',
                startedAt: started || Date.now(), nextFollowUp: day ? `${day}${time ? ` ${time}` : ''}` : null,
                lostReason: groupOf(stage) === 'LOST' ? reason : null,
                selfPromote: meCounsellor && cn === user?.uid,
                counsellor: toBoard && cn ? { uid: cn, name: team.find(u => u.uid === cn)?.name || (cn === user?.uid ? user?.name : '') || lead.counsellorName || 'Counsellor' } : null,
            }, user);
            const who = toBoard && cn ? (cn === user?.uid ? 'you' : team.find(u => u.uid === cn)?.name) : null;
            toast(r.promotedLeadId ? '🏫' : '✅', r.promotedLeadId ? `${lead.studentName} visited: now on the Admissions board${who ? ` with ${who}` : ''}`
                : r.archived ? 'Call saved. 3 people have now closed this lead, so it is archived.' : 'Call saved');
            if (inApp() && started && r.id) {
                // In the background, so the queue moves on: if the sheet was saved
                // before the call log had the call, fix the talk time on the call
                // and today's target, then upload the phone recorder's file.
                const phoneNo = number || lead.phone;
                const known = source === 'calllog';
                (known ? Promise.resolve({ talkSeconds: secs, type: 'KNOWN' }) : waitForCallLog(phoneNo, started, { patience: 30000 })).then(async (log) => {
                    const real = log && log.type !== 'NOT_FOUND';
                    const talk = real ? Math.max(0, Math.round(log.talkSeconds || 0)) : (result === 'CONNECTED' ? secs : 0);
                    if (real && !known) {
                        const before = result === 'CONNECTED' ? secs : 0;
                        await updateDoc(doc(db, 'calls', r.id), { talkSeconds: talk, talkSource: 'calllog' }).catch(e => console.warn('talk fix', e));
                        if (talk > 0) addTalk(user, talk, started).catch(e => console.warn('perf', e)); // the estimate counted 0
                        if (talk !== before) console.info('talk time from call log', before, '->', talk);
                    }
                    if (talk <= 0 && result !== 'CONNECTED') return;
                    const u = await uploadRecording({ callId: r.id, number: phoneNo, since: started, uid: user?.uid, talkSeconds: real ? talk : 0 });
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
            <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center" style={{ background: 'rgba(20,28,24,.35)' }} onClick={onClose}>
                <div className="jb-card jb-rise w-full sm:max-w-[560px] max-h-[92vh] overflow-y-auto" style={{ padding: 20, borderRadius: '24px 24px 0 0' }} onClick={e => e.stopPropagation()}>
                    <div className="flex items-start justify-between gap-3">
                        <div>
                            <h2 className="jb-h text-[19px]">How did the call go?</h2>
                            <p className="text-[13px]" style={{ color: 'var(--muted)' }}>{ic(lead.studentName)} · {ic(source === 'calllog' ? `talked ${mins(secs)} (from the phone's call log)` : source === 'reading' ? 'reading the talk time from the phone\'s call log…' : secs ? `about ${mins(secs)} away from the page` : 'logged by hand')}</p>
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
    const [qStage, setQStage] = useState(''); // queue: one stage only
    const [byScore, setByScore] = useState(false); // queue: best UNSAT score first
    const [auto, setAuto] = useState(() => { try { return localStorage.getItem('kap_autodial') === '1'; } catch { return false; } });
    const [countdown, setCountdown] = useState(null); // { lead, n }
    useEffect(() => { try { localStorage.setItem('kap_autodial', auto ? '1' : '0'); } catch { /* private mode */ } }, [auto]);

    useEffect(() => (uid ? subscribeMyQueue(uid, setLeads) : undefined), [uid]);
    useEffect(() => (uid ? subscribeCalls(null, dayStart(Date.now()), setCalls, uid) : undefined), [uid]);
    useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(t); }, []);

    const v0 = useMemo(() => orderQueue(leads || [], now), [leads, now]);
    // The queue narrowed by the chips above it. Call-backs due keep their
    // order; "Best UNSAT first" re-sorts what is left.
    const v = useMemo(() => {
        const dueIds = new Set(v0.queue.slice(0, v0.due).map(l => l.id));
        let list = v0.queue.filter(l => (part === 'ALL'
            || (part === 'NEW' && !Number(l.callCount || 0))
            || (part === 'DUE' && dueIds.has(l.id))
            || (part === 'STALE' && applyFilters([l], { ...NO_FILTERS, lastCall: 'NOT3' }, now, stageOpen).length > 0))
            && (!qStage || (l.stage || 'NEW') === qStage));
        if (byScore) list = list.slice().sort((a, b) => (scoreOf(b) ?? -1) - (scoreOf(a) ?? -1));
        return { ...v0, queue: list };
    }, [v0, part, qStage, byScore, now]);
    const queueStages = useMemo(() => STAGES.filter(st => v0.queue.some(l => (l.stage || 'NEW') === st.id)), [v0]);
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
    const [comeBack, setComeBack] = useState(true);
    useEffect(() => { canComeBack().then(setComeBack); }, []);

    const stats = useMemo(() => ({
        work: workTime(calls),
        n: calls.length, conn: calls.filter(c => c.result === 'CONNECTED').length,
        talk: calls.reduce((s, c) => s + (c.talkSeconds || 0), 0), warm: calls.filter(c => STAGE[c.stage]?.hot).length,
    }), [calls]);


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
    // Newest first by time (old TeleCRM history is added later but is older).
    const history = (cur?.activity || []).map((h, i) => [h, i]).sort((a, b) => ((toMs(b[0].at) || 0) - (toMs(a[0].at) || 0)) || b[1] - a[1]).map(x => x[0]);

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
        if (!auto || !inApp()) return;
        const next = v.queue.find(l => l.id !== savedId);
        if (next) setCountdown({ lead: next, n: 5 });
    };
    const q = find.trim().toLowerCase();
    const allMine = applyFilters((leads || []).filter(l => (!stageF || (l.stage || 'NEW') === stageF)
        && (!q || String(l.studentName || '').toLowerCase().includes(q) || String(l.phone || '').includes(q.replace(/\D/g, '') || '~'))), fx, now, stageOpen);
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
                        options={[{ value: 'QUEUE', label: '📞 Queue' }, { value: 'FOLLOW', label: `⏰ Follow-ups ${groups[0][1].length + groups[1][1].length || ''}`.trim() }, { value: 'ALL', label: '📋 My leads' }]} />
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

            {inApp() && !comeBack && (
                <div className="flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3" style={{ background: 'var(--t-butter)' }}>
                    <span className="flex-1 min-w-[200px] text-[13.5px]"><b className="block">Come back to the app after each call</b>Turn on "Display over other apps" for KAP ERP. Until then, tap the "Call ended" notification.</span>
                    <button type="button" className="jb-act jb-act-ink" onClick={() => { openComeBackSettings(); setTimeout(() => canComeBack().then(setComeBack), 4000); }}>Turn it on</button>
                </div>
            )}
            <TargetCard userProfile={userProfile} compact hideBehind={(leads || []).length === 0} />

            <div className="jb-grid4">
                <Tile tone="blue" emoji="📋" title="Left to call" value={<Count value={v0.queue.length} />} sub={`${(leads || []).length} leads with you`} />
                <Tile tone="sage" emoji="📞" title="Calls today" value={<Count value={stats.n} />} sub={`${stats.conn} connected`} delay={60} />
                <Tile tone="butter" emoji="⏱️" title="Talk time" value={mins(stats.talk)} sub={calls.some(c => c.talkSource === 'calllog') ? "From the phone's call log" : inApp() ? 'From the call log after each call' : 'Estimated in the browser'} delay={120} />
                <Tile tone="coral" emoji="🕘" title="Work time" value={mins(stats.work.active)} sub={stats.work.first ? `${timeLabel(stats.work.first)} – ${timeLabel(stats.work.last)} · ${stats.warm} interested` : 'Starts with your first call'} delay={180} />
            </div>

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
                            <button key={l.id} type="button" onClick={() => { setSelId(l.id); setView('QUEUE'); }} className="jb-row w-full text-left flex items-center gap-2" style={{ padding: '8px 10px', borderRadius: 14, background: 'var(--cream)' }}>
                                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: STAGE[l.stage || 'NEW'].tone }} />
                                <span className="flex-1 min-w-0"><b className="block text-[13px] truncate">{ic(l.studentName)}</b>
                                    <span className="block text-[11.5px] truncate" style={{ color: 'var(--muted)' }}>{ic(l.phone)} · {ic(STAGE[l.stage || 'NEW'].label)}{ic(l.callCount ? ` · called ${l.callCount}×` : '')}{ic(scoreOf(l) != null ? ` · UNSAT ${l.score || l.unsatScore}` : '')}{ic(stageOpen(l.stage) && (daysSinceCall(l, now) ?? 0) >= 3 ? ` · ${daysSinceCall(l, now)} days since last call` : '')}{ic(l.nextFollowUp ? ` · ⏰ ${l.nextFollowUp}` : '')}</span></span>
                                <span className="text-[12px] font-bold">Open ›</span>
                            </button>
                        ))}
                        {allMine.length === 0 && <p className="text-[13px]" style={{ color: 'var(--muted)' }}>No leads match.</p>}
                        {allMine.length > 60 && <p className="text-[12px] px-1" style={{ color: 'var(--muted)' }}>Showing 60 of {ic(allMine.length)}. Search to narrow down.</p>}
                    </div>
                </Card>
            )}

            {view === 'QUEUE' && v0.queue.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                    <Seg size="sm" label="Call" value={part} onChange={(x) => { setPart(x); setSelId(null); }} options={PARTS} />
                    {queueStages.length > 1 && (
                        <select value={qStage} onChange={e => { setQStage(e.target.value); setSelId(null); }} className="jb-input !w-auto !py-1.5" aria-label="Stage">
                            <option value="">Every stage</option>
                            {queueStages.map(st => <option key={st.id} value={st.id}>{ic(st.label)}</option>)}
                        </select>
                    )}
                    <button type="button" aria-pressed={byScore} onClick={() => { setByScore(b => !b); setSelId(null); }} className={`jb-act ${byScore ? 'jb-act-ink' : 'jb-act-line'}`} style={{ padding: '6px 12px', fontSize: 12.5 }}><Ico e="🏅" /> Best UNSAT first</button>
                    {(part !== 'ALL' || qStage || byScore) && <span className="text-[12.5px]" style={{ color: 'var(--muted)' }}>{ic(`${v.queue.length} of ${v0.queue.length}`)}</span>}
                </div>
            )}

            {view !== 'QUEUE' ? null : !cur ? (
                <Card>
                    <div className="flex flex-col items-center text-center py-6 gap-2">
                        <span aria-hidden="true" className="jb-pop w-14 h-14 rounded-full grid place-items-center text-[22px]" style={{ background: 'var(--t-sage)' }}><Ico e="✅" /></span>
                        <b className="text-[18px] font-extrabold">{ic(v0.queue.length ? 'Nothing for this choice' : (leads || []).length ? 'All caught up' : 'No leads with you yet')}</b>
                        <p className="text-[13.5px] max-w-[420px]" style={{ color: 'var(--muted)' }}>{ic(v0.queue.length ? `${v0.queue.length} leads are still in your queue. Tap Everything above to see them.` : (leads || []).length ? 'Nobody is due for a call right now. Call-backs come back here on their day.' : 'New leads show here as soon as your Manager shares a campaign with you.')}</p>
                        {(leads || []).length > 0 && (
                            <div className="flex flex-wrap justify-center gap-2 mt-1">
                                <button type="button" className="jb-act jb-act-line" onClick={() => setView('FOLLOW')}><Ico e="⏰" /> See follow-ups</button>
                                <button type="button" className="jb-act jb-act-line" onClick={() => setView('ALL')}><Ico e="📋" /> All my leads</button>
                            </div>
                        )}
                    </div>
                </Card>
            ) : (
                <div className="jb-grid21">
                    <Card delay={60}>
                        <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                                <p className="text-[12px] font-bold" style={{ color: 'var(--muted)' }}>{ic(cur.nextFollowUp ? `⏰ CALL-BACK ${cur.nextFollowUp}` : cur.callCount ? `CALLED ${cur.callCount}×` : 'NEW LEAD')}</p>
                                <h2 className="jb-h text-[26px] leading-tight">{ic(cur.studentName)}</h2>
                                <p className="text-[14px] tabular-nums" style={{ color: 'var(--sub)' }}>{ic(cur.phone)}{ic(cur.parentPhone ? ` · parent ${cur.parentPhone}` : '')}</p>
                            </div>
                            <span className="jb-tag" style={{ background: STAGE[cur.stage || 'NEW'].tone, color: '#fff' }}>{ic(STAGE[cur.stage || 'NEW'].label)}</span>
                        </div>
                        <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-4 text-[13px]">
                            {[['Class', cur.currentClass], ['Course', programLabel(cur.courseInterest)], ['School', cur.school], ['Board', cur.board], ['UNSAT score', cur.score], ['Rank', cur.rank], ['Area', cur.area], ['Source', cur.source || cur.uploadName], ['Collected by', cur.collectedBy]]
                                .filter(([, x]) => x).map(([k, x]) => <div key={k}><dt style={{ color: 'var(--muted)' }}>{ic(k)}</dt><dd className="font-bold break-words">{ic(x)}</dd></div>)}
                        </dl>
                        <div className="mt-4"><RatingPicker compact value={{ temperature: cur.temperature, stars: cur.stars }} onChange={async (r) => {
                            try { await setTeleRating(cur, r, userProfile); } catch (e) { console.error(e); toast('⚠️', 'Could not save the rating.'); }
                        }} /></div>
                        {cur.lastNote && <p className="mt-3 rounded-xl px-3 py-2 text-[13px]" style={{ background: 'var(--cream)' }}><Ico e="📝" /> {ic(cur.lastNote)}</p>}
                        <div className="flex flex-wrap gap-2 mt-5">
                            <a data-queue="1" href={`tel:+91${cur.phone}`} onClick={(e) => dial(cur, cur.phone, e)} className="jb-act jb-act-ink" style={{ padding: '13px 22px', fontSize: 16 }}><Ico e="📞" /> Call {ic(cur.studentName.split(' ')[0])}</a>
                            {cur.parentPhone && <a data-queue="1" href={`tel:+91${cur.parentPhone}`} onClick={(e) => dial(cur, cur.parentPhone, e)} className="jb-act jb-act-soft" style={{ padding: '13px 18px', fontSize: 15 }}><Ico e="📞" /> Call parent</a>}
                            <Contact name={cur.studentName} phone={cur.phone} who="student" message={`Hello ${cur.studentName.split(' ')[0]}, this is Unacademy Nashik.`} />
                            <button type="button" className="jb-act jb-act-line" onClick={() => setSheet({ lead: cur, started: null })}><Ico e="✍️" /> Log a call</button>
                            <button type="button" className="jb-act jb-act-line" onClick={() => { const i = v.queue.indexOf(cur); setSelId(v.queue[(i + 1) % v.queue.length]?.id); }}>Skip ›</button>
                        </div>
                        {calling && <p className="mt-3 text-[13px] font-semibold jb-pulse">On the call… the result sheet opens when you come back.</p>}

                        <p className="text-[12px] font-bold mt-6 mb-2" style={{ color: 'var(--muted)' }}>HISTORY</p>
                        {history.length === 0 ? <p className="text-[13px]" style={{ color: 'var(--muted)' }}>No calls yet{ic(cur.uploadName ? ` · came from “${cur.uploadName}”` : '')}.</p> : (
                            <ol className="space-y-2">
                                {history.slice(0, 8).map((h, i) => h.type === 'RATING' ? (
                                    <li key={i} className="flex gap-3 text-[13px]">
                                        <span aria-hidden="true"><Ico e="⭐" /></span>
                                        <span className="flex-1"><b>Rated {ratingText(h.to)}</b>{ic(h.by ? ` · ${h.by}` : '')}</span>
                                        <span className="text-[12px] whitespace-nowrap" style={{ color: 'var(--muted)' }}>{ago(toMs(h.at))}</span>
                                    </li>
                                ) : (
                                    <li key={i} className="flex gap-3 text-[13px]">
                                        <span aria-hidden="true">{ic(h.type === 'TASK' ? '📅' : h.type === 'STAGE' ? '🔀' : h.type === 'NOTE' ? '📝' : resultOf(h).e || '📞')}</span>
                                        <span className="flex-1"><b>{ic(h.type === 'TASK' ? 'Follow-up task' : h.type === 'STAGE' ? 'Stage changed' : h.type === 'NOTE' ? 'Remark' : resultOf(h).label)}</b>{ic(h.by && h.old ? ` · ${h.by}` : '')}{h.stage ? <> · {ic(STAGE[h.stage]?.label)}</> : null}{ic(h.lostReason ? ` (${h.lostReason})` : '')}{ic(h.talkSeconds ? ` · ${mins(h.talkSeconds)}` : '')}{h.note ? <span className="block" style={{ color: 'var(--sub)' }}>{ic(h.note)}</span> : null}</span>
                                        <span className="text-[12px] whitespace-nowrap" style={{ color: 'var(--muted)' }}>{ago(toMs(h.at))}</span>
                                    </li>
                                ))}
                            </ol>
                        )}
                    </Card>

                    <Card title="Up next" sub="Tap one to call it now" delay={120}>
                        <div className="space-y-1.5">
                            {v.queue.slice(0, 12).map(l => (
                                <button key={l.id} type="button" onClick={() => setSelId(l.id)} className="jb-row w-full text-left flex items-center gap-2"
                                    style={{ padding: '8px 10px', borderRadius: 14, background: l.id === cur.id ? 'var(--sage2)' : 'var(--cream)' }}>
                                    <span className="w-2 h-2 rounded-full shrink-0" style={{ background: STAGE[l.stage || 'NEW'].tone }} />
                                    <span className="flex-1 min-w-0"><b className="block text-[13px] truncate">{ic(l.studentName)}</b>
                                        <span className="block text-[11.5px] truncate" style={{ color: 'var(--muted)' }}>{ic(l.nextFollowUp ? `⏰ ${l.nextFollowUp}` : l.callCount ? `Last call ${ago(toMs(l.lastCallAt))}` : 'New')} · {ic(STAGE[l.stage || 'NEW'].label)}{ic(scoreOf(l) != null ? ` · UNSAT ${l.score || l.unsatScore}` : '')}</span></span>
                                </button>
                            ))}
                            {v.queue.length > 12 && <p className="text-[12px] px-1" style={{ color: 'var(--muted)' }}>and {v.queue.length - 12} more</p>}
                        </div>
                        {v.later.length > 0 && <p className="text-[12px] mt-3" style={{ color: 'var(--muted)' }}>{ic(v.later.length)} leads have a later call-back or were called today.</p>}
                    </Card>
                </div>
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
