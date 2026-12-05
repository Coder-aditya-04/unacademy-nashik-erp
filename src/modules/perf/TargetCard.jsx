// "My talk time today": progress to the daily target, parents counselled for
// counsellors, my rank, and a reason box when the target will be missed.
// Shown on the calling queue (telecallers) and the counsellor's home.
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useBoard } from './useBoard';
import { addSession, saveReason } from '../../services/perfService';
import { dur, expectedShare, isCounsellor, ranked } from '../../utils/targets';
import { useToast } from '../../components/j/context';
import { Ico, ic } from '../../components/Ico';

const Ring = ({ pct, size = 92, children }) => {
    const r = 40, L = 2 * Math.PI * r;
    return (
        <div className="relative shrink-0" style={{ width: size, height: size }}>
            <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true" style={{ transform: 'rotate(-90deg)' }}>
                <circle cx="50" cy="50" r={r} fill="none" strokeWidth="11" style={{ stroke: 'var(--track)' }} />
                <circle cx="50" cy="50" r={r} fill="none" strokeWidth="11" strokeLinecap="round"
                    style={{ stroke: pct >= 100 ? 'var(--ok)' : 'var(--leaf, var(--ok))', strokeDasharray: `${(L * Math.min(100, pct)) / 100} ${L}`, transition: 'stroke-dasharray .9s cubic-bezier(.22,1,.36,1)' }} />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">{ic(children)}</div>
        </div>
    );
};

const TargetCard = ({ userProfile, compact = false }) => {
    const toast = useToast();
    const { rows, targets } = useBoard({ period: 'TODAY', centre: userProfile?.centerId || 'ALL', money: false });
    const [reason, setReason] = useState(null); // null = closed, string = editing
    const [busy, setBusy] = useState(false);
    const role = String(userProfile?.role || '').toUpperCase();
    if (!userProfile?.uid) return null;
    if (!rows) return <div className="jb-sk h-[150px] rounded-[24px]" />;
    const me = rows.find(r => r.uid === userProfile.uid);
    if (!me) return null;
    const counsellor = isCounsellor(role);
    const team = rows.filter(r => isCounsellor(r.role) === counsellor);
    const rank = ranked(team, 'pct').find(r => r.uid === me.uid)?.rank;
    const left = Math.max(0, me.todayTarget - me.todayTalk);
    const now = new Date();
    const behind = me.todayTarget > 0 && me.todayTalk < me.todayTarget * expectedShare(now) * 0.8 && now.getHours() >= 13;

    const session = async (d) => {
        setBusy(true);
        try { await addSession(userProfile, d); toast?.('🧑‍🏫', d > 0 ? `Counted. Target now ${dur(Math.max(0, me.todayTarget - targets.sessionMin * 60))}` : 'Removed one'); }
        catch (e) { console.error(e); toast?.('⚠️', 'Could not save the session'); }
        setBusy(false);
    };
    const sendReason = async () => {
        if (!reason.trim()) return;
        setBusy(true);
        try { await saveReason(userProfile, reason.trim()); toast?.('📝', 'Reason sent to your manager'); setReason(null); }
        catch (e) { console.error(e); toast?.('⚠️', 'Could not save'); }
        setBusy(false);
    };

    return (
        <section className="jb-card jb-rise" style={{ padding: compact ? 16 : 20 }} aria-label="Today's talk-time target">
            <div className="flex flex-wrap items-center gap-4">
                <Ring pct={me.todayPct}>
                    <b className="text-[20px] font-extrabold tabular-nums">{ic(me.todayPct)}%</b>
                    <span className="text-[10.5px] font-bold mt-0.5" style={{ color: 'var(--muted)' }}>of target</span>
                </Ring>
                <div className="flex-1 min-w-[180px]">
                    <p className="text-[12px] font-bold uppercase tracking-wide" style={{ color: 'var(--muted)' }}><Ico e="⏱️" /> Talk time today</p>
                    <p className="text-[24px] font-extrabold tracking-[-0.02em] tabular-nums leading-tight">{dur(me.todayTalk)} <span className="text-[15px] font-bold" style={{ color: 'var(--muted)' }}>of {dur(me.todayTarget)}</span></p>
                    <p className="text-[13px] mt-0.5" style={{ color: 'var(--sub, var(--muted))' }}>
                        {ic(me.todayTarget === 0 ? 'No phone target today: the parents you counselled cover it.'
                            : left === 0 ? '🎉 Target done for today.'
                            : `${dur(left)} to go · ${me.calls} calls, ${me.connected} connected`)}
                    </p>
                    {counsellor && (
                        <p className="text-[12.5px] mt-1" style={{ color: 'var(--muted)' }}>
                            <Ico e="🧑‍🏫" /> {ic(me.todaySessions)} parent{ic(me.todaySessions === 1 ? '' : 's')} counselled today · each takes {ic(targets.sessionMin)} min off the {dur(targets.counsellorMin * 60)} target
                        </p>
                    )}
                </div>
                <div className="flex flex-col items-stretch gap-2 shrink-0">
                    {rank && team.length > 1 && (
                        <Link to="/staff/leaderboard" className="jb-act" style={{ background: 'var(--t-blue)', color: 'var(--ink)' }}><Ico e="🏆" /> #{ic(rank)} of {ic(team.length)}</Link>
                    )}
                    {counsellor && (
                        <span className="inline-flex gap-1.5">
                            <button type="button" disabled={busy} onClick={() => session(1)} className="jb-act jb-act-line flex-1 justify-center">+ Parents counselled</button>
                            {me.todaySessions > 0 && <button type="button" disabled={busy} onClick={() => session(-1)} className="jb-act jb-act-line" aria-label="Remove a session">−</button>}
                        </span>
                    )}
                </div>
            </div>
            {(behind || me.reason) && reason === null && (
                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl px-3 py-2.5" style={{ background: me.reason ? 'var(--cream2)' : 'var(--t-butter)' }}>
                    <span className="flex-1 min-w-[180px] text-[13px]">
                        {me.reason ? <><Ico e="📝" /> <b>Your reason:</b> {ic(me.reason)}</> : <><Ico e="⏳" /> You are behind today. If something kept you from calling, tell your manager.</>}
                        {me.managerNote && <span className="block mt-1"><Ico e="💬" /> <b>Manager:</b> {ic(me.managerNote)}</span>}
                    </span>
                    <button type="button" className="jb-act jb-act-line !py-1.5" onClick={() => setReason(me.reason || '')}>{ic(me.reason ? 'Edit' : 'Give a reason')}</button>
                </div>
            )}
            {reason !== null && (
                <div className="mt-3 flex flex-wrap gap-2">
                    <input autoFocus value={reason} onChange={e => setReason(e.target.value)} maxLength={300} placeholder="e.g. School seminar 11–2, then 6 walk-ins"
                        aria-label="Reason for missing the target" className="jb-input flex-1 min-w-[200px]" onKeyDown={e => e.key === 'Enter' && sendReason()} />
                    <button type="button" disabled={busy || !reason.trim()} onClick={sendReason} className="jb-act jb-act-ink">Send</button>
                    <button type="button" onClick={() => setReason(null)} className="jb-act jb-act-line">Cancel</button>
                </div>
            )}
        </section>
    );
};

export default TargetCard;
