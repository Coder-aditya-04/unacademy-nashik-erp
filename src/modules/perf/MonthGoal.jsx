// Monthly targets (Aditya, 7 Dec 2026).
// MonthGoalCard: a counsellor sees this month's admissions and money collected
// against the Manager's target, and can set their own goal too.
// MonthTargets: the Manager (or Director) gives each counsellor a target.
import React, { useEffect, useMemo, useState } from 'react';
import { useBoard } from './useBoard';
import { monthKey, monthLabel, saveOwnGoal, saveTargetFor, subscribeGoals, subscribeMyGoal } from '../../services/goalService';
import { isCounsellor } from '../../utils/targets';
import { Avatar, Card, Empty } from '../../components/j';
import { useToast } from '../../components/j/context';
import { Ico, ic } from '../../components/Ico';

const inr = (n) => `₹${Math.round(n || 0).toLocaleString('en-IN')}`;
const lakh = (n) => (n >= 100000 ? `₹${(Math.round(n / 10000) / 10).toLocaleString('en-IN')} L` : inr(n));
const pace = () => { const d = new Date(); return d.getDate() / new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); };
const daysLeft = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() - d.getDate(); };

const Bar = ({ value, target }) => {
    const p = target > 0 ? Math.min(100, (value / target) * 100) : 0;
    const due = target > 0 ? Math.min(100, pace() * 100) : 0;
    return (
        <span className="relative block h-2.5 rounded-full overflow-hidden" style={{ background: 'var(--track)' }}>
            <span className="block h-full rounded-full" style={{ width: `${p}%`, background: p >= 100 ? 'var(--ok)' : 'var(--leaf, var(--ok))', transition: 'width .7s cubic-bezier(.22,1,.36,1)' }} />
            {due > 0 && due < 100 && <span aria-hidden="true" className="absolute top-0 bottom-0 w-[2px]" style={{ left: `${due}%`, background: 'var(--ink)', opacity: 0.35 }} />}
        </span>
    );
};

const Line = ({ emoji, label, value, target, fmt }) => {
    const need = Math.max(0, target - value);
    const behind = target > 0 && value < target * pace() * 0.85;
    return (
        <div>
            <div className="flex items-baseline justify-between gap-2 mb-1.5">
                <span className="text-[13px] font-bold"><Ico e={emoji} /> {ic(label)}</span>
                <span className="text-[13px] tabular-nums"><b className="text-[16px]">{fmt(value)}</b>{target > 0 && <span style={{ color: 'var(--muted)' }}> of {fmt(target)}</span>}</span>
            </div>
            <Bar value={value} target={target} />
            {target > 0 && <span className="block text-[12px] mt-1" style={{ color: behind ? 'var(--late)' : 'var(--muted)' }}>
                {ic(need === 0 ? '🎉 Done for this month' : `${fmt(need)} to go · ${daysLeft()} days left${behind ? ' · behind the pace' : ''}`)}
            </span>}
        </div>
    );
};

export const MonthGoalCard = ({ userProfile }) => {
    const toast = useToast();
    const ym = monthKey();
    const { rows } = useBoard({ period: 'MONTH', centre: userProfile?.centerId || 'ALL', money: true });
    const [goal, setGoal] = useState(undefined);
    const [edit, setEdit] = useState(null);
    const [busy, setBusy] = useState(false);
    useEffect(() => (userProfile?.uid ? subscribeMyGoal(userProfile.uid, ym, setGoal) : undefined), [userProfile?.uid, ym]);
    if (!userProfile?.uid || !isCounsellor(userProfile.role)) return null;
    if (!rows || goal === undefined) return <div className="jb-sk h-[170px] rounded-[24px]" />;
    const me = rows.find(r => r.uid === userProfile.uid) || { admissions: 0, collected: 0 };
    const set = goal?.set, own = goal?.own;
    const t = { admissions: set?.admissions || own?.admissions || 0, collection: set?.collection || own?.collection || 0 };
    const save = async () => {
        setBusy(true);
        try { await saveOwnGoal(userProfile, ym, edit); toast?.('🎯', 'Your goal for the month is saved'); setEdit(null); }
        catch (e) { console.error(e); toast?.('⚠️', 'Could not save'); }
        setBusy(false);
    };
    return (
        <section className="jb-card jb-rise" style={{ padding: 20 }} aria-label="This month's target">
            <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
                <div>
                    <p className="text-[12px] font-bold uppercase tracking-wide" style={{ color: 'var(--muted)' }}><Ico e="🎯" /> {ic(monthLabel(ym))}</p>
                    <p className="text-[13px]" style={{ color: 'var(--sub, var(--muted))' }}>
                        {ic(set ? `Target from ${set.by || 'your manager'}` : own ? 'Your own goal' : 'No target yet for this month')}
                        {ic(set && own ? ` · your own goal: ${own.admissions} admissions, ${lakh(own.collection)}` : '')}
                    </p>
                </div>
                {edit === null && <button type="button" className="jb-act jb-act-line !py-1.5" onClick={() => setEdit({ admissions: own?.admissions || '', collection: own?.collection || '' })}>{ic(own ? 'Change my goal' : 'Set my goal')}</button>}
            </div>
            {edit !== null && (
                <div className="flex flex-wrap items-end gap-2 mb-3 rounded-2xl p-3" style={{ background: 'var(--cream2)' }}>
                    <label className="block"><span className="block text-[12px] font-bold mb-1">Admissions</span>
                        <input className="jb-input !w-[110px]" inputMode="numeric" value={edit.admissions} onChange={e => setEdit(v => ({ ...v, admissions: e.target.value.replace(/\D/g, '') }))} aria-label="My admissions goal" /></label>
                    <label className="block"><span className="block text-[12px] font-bold mb-1">Money to collect (₹)</span>
                        <input className="jb-input !w-[150px]" inputMode="numeric" value={edit.collection} onChange={e => setEdit(v => ({ ...v, collection: e.target.value.replace(/\D/g, '') }))} aria-label="My collection goal" /></label>
                    <button type="button" disabled={busy} onClick={save} className="jb-act jb-act-ink">Save</button>
                    <button type="button" onClick={() => setEdit(null)} className="jb-act jb-act-line">Cancel</button>
                </div>
            )}
            <div className="grid sm:grid-cols-2 gap-x-6 gap-y-4">
                <Line emoji="🎓" label="Admissions" value={me.admissions} target={t.admissions} fmt={(v) => Math.round(v).toLocaleString('en-IN')} />
                <Line emoji="💰" label="Collected" value={me.collected} target={t.collection} fmt={lakh} />
            </div>
        </section>
    );
};

export const MonthTargets = ({ userProfile, centre }) => {
    const toast = useToast();
    const ym = monthKey();
    const { rows } = useBoard({ period: 'MONTH', centre, money: true });
    const [goals, setGoals] = useState({});
    const [draft, setDraft] = useState({});
    const [busy, setBusy] = useState('');
    useEffect(() => subscribeGoals(centre, ym, setGoals), [centre, ym]);
    const team = useMemo(() => (rows || []).filter(r => isCounsellor(r.role)).sort((a, b) => a.name.localeCompare(b.name)), [rows]);
    const val = (uid, k) => draft[uid]?.[k] ?? (goals[uid]?.set?.[k] || '');
    const put = (uid, k, v) => setDraft(d => ({ ...d, [uid]: { ...d[uid], [k]: v.replace(/\D/g, '') } }));
    const save = async (r) => {
        setBusy(r.uid);
        try {
            await saveTargetFor({ uid: r.uid, name: r.name, centerId: r.centerId }, ym, { admissions: val(r.uid, 'admissions'), collection: val(r.uid, 'collection') }, userProfile);
            setDraft(d => { const n = { ...d }; delete n[r.uid]; return n; });
            toast?.('🎯', `Target saved for ${r.name}`);
        } catch (e) { console.error(e); toast?.('⚠️', 'Could not save'); }
        setBusy('');
    };
    return (
        <Card title={`Monthly targets · ${monthLabel(ym)}`} sub="Give each counsellor a target. They see it on their home screen next to their own goal.">
            {rows === null ? <div className="jb-sk h-[200px] rounded-2xl" /> : team.length === 0 ? <Empty emoji="🎓">No counsellors at this centre yet.</Empty> : (
                <ul className="flex flex-col gap-2">
                    {team.map(r => {
                        const g = goals[r.uid] || {}, own = g.own, set = g.set;
                        const changed = !!draft[r.uid];
                        return (
                            <li key={r.uid} className="flex flex-wrap items-center gap-3 rounded-2xl px-3 py-2.5" style={{ background: 'var(--cream)' }}>
                                <Avatar name={r.name} size={34} />
                                <span className="flex-1 min-w-[170px]"><b className="block text-[13.5px] truncate">{ic(r.name)}</b>
                                    <span className="block text-[12px]" style={{ color: 'var(--muted)' }}>{ic(`So far: ${r.admissions} admissions · ${lakh(r.collected)}`)}{set?.admissions ? ic(` · ${Math.round((r.admissions / set.admissions) * 100)}% of target`) : ''}</span>
                                    <span className="block text-[12px]" style={{ color: 'var(--muted)' }}>{ic(own ? `Own goal: ${own.admissions} admissions, ${lakh(own.collection)}` : 'No own goal yet')}</span></span>
                                <label className="flex items-center gap-1.5 text-[12px] font-bold">Admissions
                                    <input className="jb-input !w-[80px] !py-1.5" inputMode="numeric" value={val(r.uid, 'admissions')} onChange={e => put(r.uid, 'admissions', e.target.value)} aria-label={`Admissions target for ${r.name}`} /></label>
                                <label className="flex items-center gap-1.5 text-[12px] font-bold">₹
                                    <input className="jb-input !w-[120px] !py-1.5" inputMode="numeric" value={val(r.uid, 'collection')} onChange={e => put(r.uid, 'collection', e.target.value)} aria-label={`Collection target for ${r.name}`} /></label>
                                <button type="button" disabled={!changed || busy === r.uid} onClick={() => save(r)} className="jb-act jb-act-ink !py-1.5 disabled:opacity-40">{ic(busy === r.uid ? 'Saving…' : 'Save')}</button>
                            </li>
                        );
                    })}
                </ul>
            )}
        </Card>
    );
};
