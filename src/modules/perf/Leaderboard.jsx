// Leaderboard (Director's ask, 3 Dec 2026): every telecaller and counsellor
// sees where they stand on talk time, calls, parents counselled, admissions
// and money collected. The Manager also sees who is behind today with their
// reason, adds a note after the review meeting, and sets the daily targets.
import React, { useEffect, useMemo, useState } from 'react';
import { useBoard } from './useBoard';
import { fetchBdeBoardData, saveManagerNote, savePersonTarget, saveTargets } from '../../services/perfService';
import { buildBdeBoard } from '../../utils/bdeStats';
import { isClosedStatus } from '../../utils/leadOptions';
import { Avatar, Card, Count, Empty, Seg } from '../../components/j';
import { useToast } from '../../components/j/context';
import { average, dur, hms, isCounsellor, periodDays, ranked } from '../../utils/targets';
import TargetCard from './TargetCard';
import { MonthGoalCard, MonthTargets } from './MonthGoal';
import { Ico, ic } from '../../components/Ico';
import { CENTRES } from '../j/data';

const inr = (n) => `₹${Math.round(n || 0).toLocaleString('en-IN')}`;
const PERIODS = [{ value: 'TODAY', label: 'Today' }, { value: 'WEEK', label: 'Last 7 days' }, { value: 'MONTH', label: 'This month' }];
const SORTS = {
    COUNSELLOR: [['pct', 'Target %'], ['talk', 'Talk time'], ['collected', 'Collected'], ['admissions', 'Admissions'], ['sessions', 'Counselled'], ['calls', 'Calls']],
    TELECALLER: [['pct', 'Target %'], ['talk', 'Talk time'], ['calls', 'Calls'], ['connected', 'Connected'], ['warm', 'Interested']],
};
const MEDAL = ['🥇', '🥈', '🥉'];
// When the person last called: a time today, else the date.
const lastCall = (ms) => {
    if (!ms) return '—';
    const d = new Date(ms), now = new Date();
    return d.toDateString() === now.toDateString()
        ? d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
        : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

const Bar = ({ value, max, tone = 'var(--leaf, var(--ok))' }) => (
    <span className="block h-2 rounded-full overflow-hidden" style={{ background: 'var(--track)' }}>
        <span className="block h-full rounded-full" style={{ width: `${max > 0 ? Math.min(100, (value / max) * 100) : 0}%`, background: tone, transition: 'width .6s cubic-bezier(.22,1,.36,1)' }} />
    </span>
);

// You against the team average and the top person, one bar each.
const Compare = ({ me, team, counsellor }) => {
    const items = counsellor
        ? [['talk', '⏱️ Talk time', dur], ['sessions', '🧑‍🏫 Parents counselled', (v) => Math.round(v * 10) / 10], ['admissions', '🎓 Admissions', (v) => Math.round(v * 10) / 10], ['collected', '💰 Collected', inr]]
        : [['talk', '⏱️ Talk time', dur], ['calls', '📞 Calls', (v) => Math.round(v)], ['connected', '✅ Connected', (v) => Math.round(v)], ['warm', '🔥 Interested', (v) => Math.round(v)]];
    return (
        <Card title="You and the team" sub="You, the team average and the best">
            <div className="grid sm:grid-cols-2 gap-x-6 gap-y-4">
                {items.map(([k, label, f]) => {
                    const top = Math.max(...team.map(r => r[k]), 0);
                    const avg = average(team, k);
                    return (
                        <div key={k}>
                            <div className="flex items-baseline justify-between gap-2 mb-1.5">
                                <span className="text-[13px] font-bold">{ic(label)}</span>
                                <span className="text-[13px] tabular-nums"><b>{f(me[k])}</b> <span style={{ color: 'var(--muted)' }}>· avg {f(avg)} · best {f(top)}</span></span>
                            </div>
                            <Bar value={me[k]} max={top} />
                            <span className="block mt-1"><Bar value={avg} max={top} tone="var(--sage2)" /></span>
                        </div>
                    );
                })}
            </div>
        </Card>
    );
};

// Counsellors and telecallers (Manager meeting, 5 Dec 2026) don't see the
// whole table with names. They see their own rank, the gap to the next place
// and which stage they are in; the Manager and Director keep the full table.
const STAGES = [
    [25, '🚀 Top of the team', 'Keep it up. You are in the top quarter.', 'var(--t-sage)'],
    [50, '💪 Above the middle', 'A little more and you are in the top group.', 'var(--t-blue)'],
    [75, '⏳ Below the middle', 'You are behind most of the team. Push now.', 'var(--t-butter)'],
    [101, '🔔 Needs a push', 'You are near the bottom today. Start calling.', 'var(--t-coral)'],
];
const fmtBy = (k, v) => (k === 'talk' ? hms(v) : k === 'collected' ? inr(v) : k === 'pct' ? `${Math.round(v)}%` : String(Math.round(v)));
const MyStanding = ({ me, list, sort, sortLabel }) => {
    if (!me) return <Card title="Your standing"><Empty emoji="🎧">Your numbers show here after your first call today.</Empty></Card>;
    const n = list.length;
    const share = n > 1 ? ((me.rank - 1) / n) * 100 : 0;
    const [, title, hint, bg] = STAGES.find(([cut]) => share < cut);
    const above = list.filter(r => r.rank < me.rank).sort((a, b) => b.rank - a.rank)[0];
    const gap = above ? Math.max(0, (above[sort] || 0) - (me[sort] || 0)) : 0;
    // On top (Aditya, 6 Dec): no one to catch, so the next goal is the century, 100% of the target.
    const left = Math.max(0, (me.target || 0) - (me.talk || 0));
    const top = !above;
    const fresh = top && !(me[sort] > 0);
    const head = fresh ? '🏁 The day is open' : top ? (me.pct >= 100 ? '💯 Century done, and you are on top' : '🥇 You are on top') : title;
    const line = fresh ? 'Nobody has started yet. Make the first call and take the lead.' : top
        ? (me.pct >= 100 ? `You hit ${me.pct}% of your target. Every extra call makes the lead bigger.` : `Now go for your century: ${left ? `${dur(left)} more talk time` : 'a little more'} takes you to 100% of your target.`)
        : `You need ${fmtBy(sort, gap)} more ${sort === 'pct' ? 'of your target' : sortLabel.toLowerCase()} to move up to ${MEDAL[above.rank - 1] || `#${above.rank}`}.`;
    return (
        <div className="jb-rise rounded-[24px] p-5 sm:p-6 grid sm:grid-cols-[auto,1fr] gap-4 items-center" style={{ background: top ? 'var(--t-sage)' : bg }}>
            <div className="text-center sm:pr-4">
                <p className="text-[12.5px] font-bold" style={{ color: 'var(--sub, var(--muted))' }}>YOUR PLACE</p>
                <p className="text-[44px] font-extrabold tabular-nums leading-none mt-1">{ic(MEDAL[me.rank - 1] || `#${me.rank}`)}</p>
                <p className="text-[13px] mt-1" style={{ color: 'var(--sub, var(--muted))' }}>{ic(`${me.pct}% of your target`)}</p>
            </div>
            <div>
                <b className="text-[20px] block">{ic(head)}</b>
                <p className="text-[15px] mt-1 font-semibold">{ic(line)}</p>
                {!top && <p className="text-[13.5px] mt-1">{ic(hint)}</p>}
            </div>
        </div>
    );
};

const TargetsEditor = ({ targets, userProfile }) => {
    const toast = useToast();
    const [t, setT] = useState(null);
    const v = t || targets;
    const field = (k, label, hint) => (
        <label className="block text-[12.5px] font-bold">{ic(label)}
            <span className="flex items-center gap-2 mt-1">
                <input type="number" min={0} max={600} value={v[k]} onChange={e => setT({ ...v, [k]: e.target.value })} className="jb-input !w-24 tabular-nums" />
                <span className="font-medium" style={{ color: 'var(--muted)' }}>{ic(hint)}</span>
            </span>
        </label>
    );
    const save = async () => {
        try { await saveTargets(v, userProfile); toast?.('✅', 'Team targets saved'); setT(null); }
        catch (e) { console.error(e); toast?.('⚠️', 'Could not save the targets'); }
    };
    return (
        <Card title="Team daily targets" sub="Talk time for everyone who has no own time set below">
            <div className="grid sm:grid-cols-3 gap-4">
                {field('telecallerMin', 'Telecaller', `min (${dur((Number(v.telecallerMin) || 0) * 60)})`)}
                {field('counsellorMin', 'Counsellor', `min (${dur((Number(v.counsellorMin) || 0) * 60)})`)}
                {field('sessionMin', 'Counted per parent counselled', 'min')}
            </div>
            <p className="text-[12.5px] mt-3" style={{ color: 'var(--muted)' }}>
                Example: with {ic(Number(v.sessionMin) || 0)} min per session, a counsellor who counsels 4 parents in person needs {dur(Math.max(0, (Number(v.counsellorMin) || 0) - 4 * (Number(v.sessionMin) || 0)) * 60)} on the phone.
            </p>
            {t && <div className="mt-3 flex gap-2"><button type="button" className="jb-act jb-act-ink" onClick={save}>Save targets</button><button type="button" className="jb-act jb-act-line" onClick={() => setT(null)}>Cancel</button></div>}
        </Card>
    );
};

// Own daily talk time per person (Manager's ask, 20 Dec 2026). Empty box =
// the team value; a number replaces it for that person only.
const PersonRow = ({ row, team, userProfile }) => {
    const toast = useToast();
    const [v, setV] = useState(null);
    const [busy, setBusy] = useState(false);
    const shown = v ?? (row.ownMin ? String(row.baseMin) : '');
    const save = async (val) => {
        setBusy(true);
        try {
            await savePersonTarget(row.uid, val, userProfile);
            toast?.('✅', val === null ? `${row.name} is back on the team time` : `${row.name}: ${dur(Number(val) * 60)} a day`);
            setV(null);
        } catch (e) { console.error(e); toast?.('⚠️', e?.message?.includes('Minutes') ? e.message : 'Could not save the talk time'); }
        setBusy(false);
    };
    const dirty = v !== null && v !== (row.ownMin ? String(row.baseMin) : '');
    return (
        <li className="flex flex-wrap items-center gap-3 rounded-2xl px-3 py-2.5" style={{ background: row.ownMin ? 'var(--t-blue)' : 'var(--cream)' }}>
            <Avatar name={row.name} size={30} />
            <span className="flex-1 min-w-[140px]">
                <b className="block text-[13.5px] truncate">{ic(row.name)}</b>
                <span className="text-[12px]" style={{ color: 'var(--muted)' }}>{ic(row.ownMin ? `Own time: ${dur(row.baseMin * 60)} a day` : `Team time: ${dur(team * 60)} a day`)}</span>
            </span>
            <span className="flex items-center gap-1.5">
                <input type="number" min={0} max={900} inputMode="numeric" value={shown} placeholder={String(team)} aria-label={`Daily talk time for ${row.name}, in minutes`}
                    onChange={e => setV(e.target.value)} onKeyDown={e => e.key === 'Enter' && dirty && save(v === '' ? null : v)} className="jb-input !w-20 !py-1.5 tabular-nums" />
                <span className="text-[12px]" style={{ color: 'var(--muted)' }}>min</span>
                {dirty && <button type="button" disabled={busy} className="jb-act jb-act-ink !py-1.5 !px-3 text-[12.5px]" onClick={() => save(v === '' ? null : v)}>Save</button>}
                {row.ownMin && !dirty && <button type="button" disabled={busy} className="jb-act jb-act-line !py-1.5 !px-3 text-[12.5px]" onClick={() => save(null)}>Use team time</button>}
            </span>
        </li>
    );
};

const PersonTargets = ({ list, targets, counsellor, userProfile }) => {
    const team = counsellor ? targets.counsellorMin : targets.telecallerMin;
    const sorted = [...list].sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const own = sorted.filter(r => r.ownMin).length;
    return (
        <Card title={`Talk time per ${counsellor ? 'counsellor' : 'telecaller'}`}
            sub={`Leave a box empty to use the team time (${dur(team * 60)}). Type minutes to give that person their own daily time.${own ? ` ${own} with their own time.` : ''}`}>
            {sorted.length === 0 ? <Empty emoji="🎧">No {ic(counsellor ? 'counsellors' : 'telecallers')} at this centre yet.</Empty> : (
                <ul className="grid lg:grid-cols-2 gap-2">
                    {sorted.map(r => <PersonRow key={r.uid} row={r} team={team} userProfile={userProfile} />)}
                </ul>
            )}
            {counsellor && <p className="text-[12.5px] mt-3" style={{ color: 'var(--muted)' }}>Each parent counselled still counts as {ic(targets.sessionMin)} min of a counsellor's own time.</p>}
        </Card>
    );
};

const NoteBox = ({ row, userProfile }) => {
    const toast = useToast();
    const [v, setV] = useState(null);
    if (v === null) return <button type="button" className="jb-act jb-act-line !py-1 !px-2.5 text-[12px]" onClick={() => setV(row.managerNote || '')}>{ic(row.managerNote ? '✏️ Note' : '+ Note')}</button>;
    const save = async () => {
        const ok = await saveManagerNote(row, v, userProfile).catch(e => { console.error(e); return false; });
        toast?.(ok ? '💬' : '⚠️', ok ? 'Note saved' : `${row.name} has no calls today yet, so there is nothing to note on`);
        setV(null);
    };
    return (
        <span className="flex gap-1.5 mt-1.5">
            <input autoFocus value={v} onChange={e => setV(e.target.value)} maxLength={300} placeholder="What you agreed in the meeting" aria-label={`Note for ${row.name}`} className="jb-input !py-1.5 text-[13px] flex-1 min-w-0" onKeyDown={e => e.key === 'Enter' && save()} />
            <button type="button" className="jb-act jb-act-ink !py-1.5" onClick={save}>Save</button>
        </span>
    );
};

// BDE performance (Aditya, 21 Dec 2026): enquiries each BDE filled in the
// period and how many of those parents visited the centre (and joined).
const BdeBoard = ({ period, centre }) => {
    const [got, setGot] = useState(null);
    const { from, to } = useMemo(() => periodDays(period), [period]);
    const key = `${from}:${to}:${centre}`;
    useEffect(() => {
        let live = true;
        fetchBdeBoardData(from, to, centre).then(v => { if (live) setGot({ key, v }); }).catch(e => { console.error('bde board', e); if (live) setGot({ key, v: { bdes: [], leads: [], failed: true } }); });
        return () => { live = false; };
    }, [from, to, centre, key]);
    const data = got?.key === key ? got.v : null;
    const list = useMemo(() => {
        if (!data) return null;
        const t = new Date(); t.setHours(0, 0, 0, 0);
        return buildBdeBoard({ bdes: data.bdes, leads: data.leads, todayStart: t.getTime(), isClosed: isClosedStatus });
    }, [data]);
    const total = (list || []).reduce((a, r) => ({ filled: a.filled + r.filled, visited: a.visited + r.visited, joined: a.joined + r.joined }), { filled: 0, visited: 0, joined: 0 });
    return (
        <Card title={`BDE · ${PERIODS.find(p => p.value === period).label.toLowerCase()}`}
            sub={list && list.length ? `${total.filled} enquiries filled · ${total.visited} visited${total.filled ? ` (${Math.round((total.visited / total.filled) * 100)}%)` : ''} · ${total.joined} joined` : 'Enquiries each BDE filled and how many parents visited'}>
            {list === null ? <div className="jb-sk h-[140px] rounded-2xl" /> : data?.failed ? <Empty emoji="⚠️">Could not load the BDE numbers. Open the page again.</Empty> : list.length === 0 ? <Empty emoji="🧭">No BDE at this centre yet.</Empty> : (
                <div className="overflow-x-auto -mx-2">
                    <table className="w-full text-[13.5px]" style={{ minWidth: 640 }}>
                        <thead>
                            <tr className="text-left text-[12px]" style={{ color: 'var(--muted)' }}>
                                <th className="px-2 py-2">Name</th>
                                <th className="px-2 py-2 text-right">Enquiries filled</th>
                                <th className="px-2 py-2 w-[190px]">Visited</th>
                                <th className="px-2 py-2 text-right">Joined</th>
                                {period !== 'TODAY' && <th className="px-2 py-2 text-right">Filled today</th>}
                                <th className="px-2 py-2 text-right">Last enquiry</th>
                            </tr>
                        </thead>
                        <tbody>
                            {list.map((r, i) => (
                                <tr key={r.uid} className="jb-rise" style={{ animationDelay: `${Math.min(i, 10) * 40}ms` }}>
                                    <td className="px-2 py-2.5"><span className="flex items-center gap-2.5"><Avatar name={r.name} size={30} /><b className="truncate">{ic(r.name)}</b></span></td>
                                    <td className="px-2 py-2.5 text-right tabular-nums font-bold">{ic(r.filled)}</td>
                                    <td className="px-2 py-2.5"><span className="flex items-center gap-2"><span className="flex-1"><Bar value={r.visited} max={r.filled} /></span><b className="tabular-nums whitespace-nowrap text-right">{ic(r.visited)} <span className="font-semibold" style={{ color: 'var(--muted)' }}>({r.visitPct}%)</span></b></span></td>
                                    <td className="px-2 py-2.5 text-right tabular-nums">{ic(r.joined)}</td>
                                    {period !== 'TODAY' && <td className="px-2 py-2.5 text-right tabular-nums">{ic(r.today)}</td>}
                                    <td className="px-2 py-2.5 text-right tabular-nums" style={{ color: 'var(--muted)' }}>{lastCall(r.lastAt)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </Card>
    );
};

const Leaderboard = ({ userProfile }) => {
    const role = String(userProfile?.role || '').toUpperCase();
    const boss = role === 'MANAGER' || role === 'DIRECTOR';
    // Director picks on the page: both centres together (default) or one.
    const [dirCentre, setDirCentre] = useState('ALL');
    const centre = role === 'DIRECTOR' ? dirCentre : (userProfile?.centerId || 'ALL');
    const [period, setPeriod] = useState('TODAY');
    const [who, setWho] = useState(role === 'TELECALLER' ? 'TELECALLER' : 'COUNSELLOR');
    const [sort, setSort] = useState('pct');
    const { rows, targets, days } = useBoard({ period, centre, money: true, withCalls: boss, mine: boss ? null : userProfile?.uid });
    const team = useMemo(() => (rows || []).filter(r => (who === 'COUNSELLOR') === isCounsellor(r.role)), [rows, who]);
    const list = useMemo(() => ranked(team, sort), [team, sort]);
    const me = list.find(r => r.uid === userProfile?.uid);
    const behind = boss ? (rows || []).filter(r => r.todayTarget > 0 && r.todayPct < 100).sort((a, b) => a.todayPct - b.todayPct) : [];
    const counsellor = who === 'COUNSELLOR';
    const cols = counsellor ? ['Talk time', 'Calls', 'Counselled', 'Admissions', 'Collected', 'Last call'] : ['Talk time', 'Calls', 'Connected', 'Interested', 'Last call'];
    // Calls saved, but no phone talk time: made from a laptop or an old app build.
    const noLog = list.filter(r => r.calls > 0 && !(r.talk > 0)).length;

    return (
        <div className="space-y-5 max-w-[1180px]">
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="jb-h text-[28px]">{ic(boss ? '🏆 Leaderboard' : '🏆 Where I stand')}</h1>
                    <p className="jb-sub text-[14px]">Talk time against the daily target{ic(counsellor ? ', parents counselled, admissions and money collected' : ', calls and interested leads')}.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {role === 'DIRECTOR' && <Seg size="sm" label="Centre" value={dirCentre} onChange={setDirCentre} options={CENTRES.map(c => (c.value === 'ALL' ? { ...c, label: 'Both centres' } : c))} />}
                    {boss && <Seg size="sm" label="Team" value={who} onChange={(v) => { setWho(v); setSort('pct'); }} options={[{ value: 'COUNSELLOR', label: '🎓 Counsellors' }, { value: 'TELECALLER', label: '🎧 Telecallers' }]} />}
                    <Seg size="sm" label="Period" value={period} onChange={setPeriod} pillBg="var(--ink)" onInk="var(--on-ink)" options={PERIODS} />
                </div>
            </div>

            {(role === 'TELECALLER' || role === 'COUNSELLOR' || role === 'COUNSELOR') && <TargetCard userProfile={userProfile} />}
            {(role === 'COUNSELLOR' || role === 'COUNSELOR') && <MonthGoalCard userProfile={userProfile} />}

            {rows === null ? <div className="jb-sk h-[420px] rounded-3xl" /> : (
                <>
                    {!boss && <MyStanding me={me} list={list} sort={sort} sortLabel={SORTS[who].find(([k]) => k === sort)?.[1] || 'Target %'} />}
                    {boss && list.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                            {list.slice(0, 3).map((r, i) => (
                                <div key={r.uid} className="jb-rise rounded-[24px] p-5 flex items-center gap-3" style={{ background: ['var(--t-butter)', 'var(--t-blue)', 'var(--t-coral)'][i], animationDelay: `${i * 90}ms` }}>
                                    <span aria-hidden="true" className="text-[30px] jb-pop" style={{ animationDelay: `${200 + i * 90}ms` }}>{ic(MEDAL[r.rank - 1] || '🏅')}</span>
                                    <span className="min-w-0 flex-1">
                                        <b className="block truncate text-[15px]">{ic(r.name)}{ic(r.uid === userProfile?.uid ? ' (you)' : '')}</b>
                                        <span className="text-[13px]" style={{ color: 'var(--sub, var(--muted))' }}>
                                            {ic(sort === 'collected' ? inr(r.collected) : sort === 'admissions' ? `${r.admissions} admissions` : sort === 'calls' ? `${r.calls} calls` : sort === 'sessions' ? `${r.sessions} sessions` : sort === 'connected' ? `${r.connected} connected` : sort === 'warm' ? `${r.warm} sent` : `${dur(r.talk)} · ${r.pct}%`)}
                                        </span>
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}

                    {boss && me && list.length > 1 && <Compare me={me} team={list} counsellor={counsellor} />}

                    {boss && <Card title={`${counsellor ? 'Counsellors' : 'Telecallers'} · ${PERIODS.find(p => p.value === period).label.toLowerCase()}`}
                        sub={days > 1 ? `Target is ${days} days of each person's daily target` : `Team target today: ${dur((counsellor ? targets.counsellorMin : targets.telecallerMin) * 60)}${counsellor ? `, each parent counselled counts as ${targets.sessionMin} min` : ''}${team.some(r => r.ownMin) ? '. Some people have their own time.' : ''}`}
                        right={<div className="flex flex-wrap gap-1.5 justify-end">{SORTS[who].map(([k, label]) => (
                            <button key={k} type="button" aria-pressed={sort === k} onClick={() => setSort(k)} className={`jb-act ${sort === k ? 'jb-act-ink' : 'jb-act-line'} !py-1.5 !px-3 text-[12.5px]`}>{ic(label)}</button>
                        ))}</div>}>
                        {list.length === 0 ? <Empty emoji="🎧">No {ic(counsellor ? 'counsellors' : 'telecallers')} at this centre yet.</Empty> : (
                            <div className="overflow-x-auto -mx-2">
                                <table className="w-full text-[13.5px]" style={{ minWidth: 900 }}>
                                    <thead>
                                        <tr className="text-left text-[12px]" style={{ color: 'var(--muted)' }}>
                                            <th className="px-2 py-2 w-10">#</th><th className="px-2 py-2">Name</th><th className="px-2 py-2 w-[170px]">Target</th>
                                            {cols.map(c => <th key={c} className="px-2 py-2 text-right">{ic(c)}</th>)}
                                            {boss && <th className="px-2 py-2">Reason / note</th>}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {list.map((r, i) => {
                                            const mine = r.uid === userProfile?.uid;
                                            return (
                                                <tr key={r.uid} className="jb-rise" style={{ animationDelay: `${Math.min(i, 10) * 40}ms`, background: mine ? 'var(--leaf-soft, var(--okbg))' : undefined }}>
                                                    <td className="px-2 py-2.5 font-extrabold tabular-nums">{ic(MEDAL[r.rank - 1] || r.rank)}</td>
                                                    <td className="px-2 py-2.5"><span className="flex items-center gap-2.5"><Avatar name={r.name} size={30} /><b className="truncate">{ic(r.name)}{ic(mine ? ' (you)' : '')}</b>{r.ownMin && <span className="text-[11.5px] font-bold rounded-full px-2 py-0.5 shrink-0" style={{ background: 'var(--t-blue)' }} title="Own daily talk time">{dur(r.baseMin * 60)}</span>}</span></td>
                                                    <td className="px-2 py-2.5"><span className="flex items-center gap-2"><span className="flex-1"><Bar value={r.pct} max={100} tone={r.pct >= 100 ? 'var(--ok)' : r.pct < 40 ? 'var(--late)' : 'var(--leaf, var(--ok))'} /></span><b className="tabular-nums w-10 text-right">{ic(r.pct)}%</b></span></td>
                                                    <td className="px-2 py-2.5 text-right tabular-nums">
                                                        <b>{hms(r.talk)}</b>
                                                        {r.credit > 0 && <span className="block text-[11.5px] font-medium" title="Parents counselled count towards the target" style={{ color: 'var(--muted)' }}>+{dur(r.credit)} counselling</span>}
                                                        {r.estTalk > 0 && <span className="block text-[11.5px] font-medium" title="Timed on a laptop, not from the phone's call log, so it does not count to the target" style={{ color: 'var(--muted)' }}>~{hms(r.estTalk)} on laptop</span>}
                                                    </td>
                                                    {counsellor ? (
                                                        <>
                                                            <td className="px-2 py-2.5 text-right tabular-nums">{ic(r.calls)}</td>
                                                            <td className="px-2 py-2.5 text-right tabular-nums">{ic(r.sessions)}</td>
                                                            <td className="px-2 py-2.5 text-right tabular-nums">{ic(r.admissions)}</td>
                                                            <td className="px-2 py-2.5 text-right tabular-nums font-bold">{inr(r.collected)}</td>
                                                        </>
                                                    ) : (
                                                        <>
                                                            <td className="px-2 py-2.5 text-right tabular-nums">{ic(r.calls)}</td>
                                                            <td className="px-2 py-2.5 text-right tabular-nums">{ic(r.connected)}</td>
                                                            <td className="px-2 py-2.5 text-right tabular-nums">{ic(r.warm)}</td>
                                                        </>
                                                    )}
                                                    <td className="px-2 py-2.5 text-right tabular-nums whitespace-nowrap" style={{ color: r.lastCallAt ? 'var(--ink)' : 'var(--muted)' }}>{lastCall(r.lastCallAt)}</td>
                                                    {boss && (
                                                        <td className="px-2 py-2.5 text-[12.5px] max-w-[240px]">
                                                            {r.reason ? <span className="block"><Ico e="📝" /> {ic(r.reason)}</span> : r.todayTarget > 0 && r.todayPct < 100 ? <span style={{ color: 'var(--muted)' }}>No reason given</span> : null}
                                                            {r.managerNote && <span className="block" style={{ color: 'var(--muted)' }}><Ico e="💬" /> {ic(r.managerNote)}</span>}
                                                            {period === 'TODAY' && <NoteBox row={r} userProfile={userProfile} />}
                                                        </td>
                                                    )}
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                                {noLog > 0 && (
                                    <p className="text-[12.5px] mt-3 px-2" style={{ color: 'var(--muted)' }}>
                                        <Ico e="📱" /> {noLog} {noLog > 1 ? 'people have' : 'person has'} calls with no phone talk time. Calls from a laptop, or from an old KAP Sphere app, can't read the phone's call log. Ask them to call from the latest app on their phone.
                                    </p>
                                )}
                            </div>
                        )}
                    </Card>}

                    {boss && <BdeBoard period={period} centre={centre} />}

                    {boss && (
                        <div className="grid lg:grid-cols-2 gap-5">
                            <Card title="Behind today's target" sub="Talk to them in the review meeting">
                                {behind.length === 0 ? <Empty emoji="🎉">Everyone is on target today.</Empty> : (
                                    <ul className="space-y-2">
                                        {behind.slice(0, 12).map(r => (
                                            <li key={r.uid} className="flex items-center gap-3 rounded-2xl px-3 py-2.5" style={{ background: 'var(--cream)' }}>
                                                <Avatar name={r.name} size={32} />
                                                <span className="flex-1 min-w-0">
                                                    <b className="block text-[13.5px] truncate">{ic(r.name)} <span className="font-semibold" style={{ color: 'var(--muted)' }}>· {ic(isCounsellor(r.role) ? 'Counsellor' : 'Telecaller')}</span></b>
                                                    <span className="text-[12.5px]" style={{ color: 'var(--muted)' }}>{hms(r.todayTalk + r.todayCredit)} of {dur(r.todayTarget + r.todayCredit)}{ic(r.todayCredit > 0 ? ` (${dur(r.todayCredit)} counselling)` : '')}{ic(r.reason ? ` · “${r.reason}”` : ' · no reason yet')}</span>
                                                </span>
                                                <b className="tabular-nums" style={{ color: r.todayPct < 40 ? 'var(--late)' : 'var(--ink)' }}><Count value={r.todayPct} />%</b>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </Card>
                            <TargetsEditor targets={targets} userProfile={userProfile} />
                        </div>
                    )}
                    {boss && <PersonTargets list={team} targets={targets} counsellor={counsellor} userProfile={userProfile} />}
                    {boss && counsellor && <MonthTargets userProfile={userProfile} centre={centre} />}
                </>
            )}
        </div>
    );
};

export default Leaderboard;
