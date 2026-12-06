// Stages & ratings (Aditya, 6 Dec 2026): the Director or a Manager adds
// their own "closed" stages and changes the rating words. Built-in stages
// stay, so old leads always keep a meaning.
import React, { useEffect, useState } from 'react';
import { Card } from '../../components/j';
import { useToast } from '../../components/j/context';
import { Ico, ic } from '../../components/Ico';
import { BUILTIN_CLOSE, useLeadOptions, saveLeadOptions, slug } from '../../utils/leadOptions';
import { STAGES } from './constants';

const row = { background: 'var(--cream)' };

const LeadOptionsEditor = ({ user }) => {
    const toast = useToast();
    const opts = useLeadOptions();
    const [stages, setStages] = useState(opts.closeStages);
    const [temps, setTemps] = useState(opts.temps.map(t => ({ id: t.id, label: t.label, emoji: t.emoji })));
    const [stars, setStars] = useState(opts.stars);
    const [reasons, setReasons] = useState(opts.lostReasons);
    const [newReason, setNewReason] = useState('');
    const [newStage, setNewStage] = useState('');
    const [busy, setBusy] = useState(false);
    const [dirty, setDirty] = useState(false);
    // Fill in from the saved copy once it arrives (unless the user already typed).
    useEffect(() => {
        if (dirty) return;
        setStages(opts.closeStages);
        setTemps(opts.temps.map(t => ({ id: t.id, label: t.label, emoji: t.emoji })));
        setStars(opts.stars);
        setReasons(opts.lostReasons);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [opts.version, dirty]);
    const touch = (f) => (...a) => { setDirty(true); f(...a); };

    const taken = (label) => {
        const id = slug(label);
        return !id || STAGES.some(s => s.id === id && !s.custom) || stages.some(s => s.id === id);
    };
    const addStage = touch(() => {
        const label = newStage.trim();
        if (taken(label)) { toast('⚠️', 'That stage is already there.'); return; }
        setStages(s => [...s, { id: slug(label), label }]);
        setNewStage('');
    });
    const save = async () => {
        if (!temps.filter(t => t.label.trim()).length) { toast('⚠️', 'Keep at least one rating word.'); return; }
        setBusy(true);
        try { await saveLeadOptions({ closeStages: stages, temps, stars, lostReasons: reasons }, user); setDirty(false); toast('✅', 'Saved. Everyone sees the new options now.'); }
        catch (e) { console.error(e); toast('⚠️', 'Could not save. Only the Director or a Manager can change these.'); }
        setBusy(false);
    };

    return (
        <div className="flex flex-col gap-4">
            <Card title="Stages for leads that end" sub="Used in Telecalling (after a call) and on Admissions (Not joining, and the Stage box on a student). The built-in ones always stay.">
                <div className="flex flex-wrap gap-2 mb-3">
                    {BUILTIN_CLOSE.map(s => <span key={s.id} className="jb-tag jb-tag-soft">{ic(s.label)}</span>)}
                </div>
                <ul className="flex flex-col gap-2">
                    {stages.map((s, i) => (
                        <li key={s.id} className="flex items-center gap-2 rounded-2xl px-3 py-2" style={row}>
                            <input className="jb-input !w-auto flex-1 min-w-0" aria-label="Stage name" value={s.label} maxLength={40}
                                onChange={touch(e => setStages(x => x.map((y, j) => (j === i ? { ...y, label: e.target.value } : y))))} />
                            <button type="button" className="jb-act jb-act-line" onClick={touch(() => setStages(x => x.filter((_, j) => j !== i)))} aria-label={`Remove ${s.label}`}><Ico e="🗑️" /> Remove</button>
                        </li>
                    ))}
                </ul>
                <div className="flex gap-2 mt-3">
                    <input className="jb-input flex-1" placeholder="New stage, e.g. Fees too high" value={newStage} maxLength={40} onChange={e => setNewStage(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addStage(); } }} aria-label="New stage name" />
                    <button type="button" className="jb-act jb-act-ink" onClick={addStage} disabled={!newStage.trim()}><Ico e="➕" /> Add stage</button>
                </div>
                <p className="text-[12px] mt-2" style={{ color: 'var(--muted)' }}>Removing a stage does not change leads already in it. They keep showing its name.</p>
            </Card>

            <Card title="Lost reasons" sub="Asked when a caller sets a lead to Lost (or another ending stage), like TeleCRM. The campaign report counts them.">
                <div className="flex flex-wrap gap-2">
                    {reasons.map((r, i) => (
                        <span key={r} className="jb-tag jb-tag-soft flex items-center gap-1.5">{ic(r)}
                            <button type="button" aria-label={`Remove ${r}`} onClick={touch(() => setReasons(x => x.filter((_, j) => j !== i)))} style={{ background: 'none' }}><Ico e="✕" /></button>
                        </span>
                    ))}
                </div>
                <div className="flex gap-2 mt-3">
                    <input className="jb-input flex-1" placeholder="New reason, e.g. Distance too far" value={newReason} maxLength={60} onChange={e => setNewReason(e.target.value)} aria-label="New lost reason" />
                    <button type="button" className="jb-act jb-act-ink" disabled={!newReason.trim() || reasons.includes(newReason.trim())} onClick={touch(() => { setReasons(x => [...x, newReason.trim()]); setNewReason(''); })}><Ico e="➕" /> Add reason</button>
                </div>
            </Card>

            <Card title="Lead rating" sub="The words shown next to every lead (Hot, Warm, Cold by default) and the stars.">
                <ul className="flex flex-col gap-2">
                    {temps.map((t, i) => (
                        <li key={i} className="flex items-center gap-2 rounded-2xl px-3 py-2" style={row}>
                            <input className="jb-input !w-[64px] !flex-none shrink-0 text-center" aria-label="Icon" value={t.emoji} maxLength={4}
                                onChange={touch(e => setTemps(x => x.map((y, j) => (j === i ? { ...y, emoji: e.target.value } : y))))} />
                            <input className="jb-input !w-auto flex-1 min-w-0" aria-label="Rating word" value={t.label} maxLength={24}
                                onChange={touch(e => setTemps(x => x.map((y, j) => (j === i ? { ...y, label: e.target.value } : y))))} />
                            <button type="button" className="jb-act jb-act-line" disabled={i === 0} onClick={touch(() => setTemps(x => { const n = [...x]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; return n; }))} aria-label="Move up">↑</button>
                            <button type="button" className="jb-act jb-act-line" onClick={touch(() => setTemps(x => x.filter((_, j) => j !== i)))} aria-label={`Remove ${t.label}`}><Ico e="🗑️" /></button>
                        </li>
                    ))}
                </ul>
                <div className="flex flex-wrap items-center gap-3 mt-3">
                    <button type="button" className="jb-act jb-act-line" disabled={temps.length >= 6} onClick={touch(() => setTemps(x => [...x, { id: '', label: '', emoji: '' }]))}><Ico e="➕" /> Add a rating word</button>
                    <label className="flex items-center gap-2 text-[13.5px] font-semibold">
                        <input type="checkbox" checked={stars} onChange={touch(e => setStars(e.target.checked))} /> Show 1 to 5 stars too
                    </label>
                </div>
                <p className="text-[12px] mt-2" style={{ color: 'var(--muted)' }}>Renaming a word keeps the leads that already have it. "Hot" is used to put leads first, so keep it if you want that.</p>
            </Card>

            <div className="flex justify-end">
                <button type="button" className="jb-act jb-act-ink" disabled={busy || !dirty} onClick={save}>{ic(busy ? 'Saving…' : dirty ? 'Save changes' : 'Saved')}</button>
            </div>
        </div>
    );
};

export default LeadOptionsEditor;
