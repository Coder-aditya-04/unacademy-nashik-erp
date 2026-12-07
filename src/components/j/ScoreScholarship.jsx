// Scholarship by UNSAT / IST score (Aditya, 7 Dec 2026), inside the fee
// calculator's Discount step. The counsellor types the score, sees the band
// and uses it with one tap. The whole scale is shown so everyone knows it;
// Manager and Director can edit the bands here.
import React, { useEffect, useState } from 'react';
import { Seg } from './index';
import { useToast } from './context';
import { TESTS, bandFor } from '../../utils/scoreScale';
import { saveScale } from '../../services/scoreScaleService';
import { Ico, ic } from '../Ico';

const ScoreScholarship = ({ scale, startScore = '', onUse, canEdit, user, current }) => {
    const toast = useToast();
    const [test, setTest] = useState('UNSAT');
    const [score, setScore] = useState(startScore ? String(startScore) : '');
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState(null);
    const [busy, setBusy] = useState(false);
    useEffect(() => { if (startScore) setScore(String(startScore)); }, [startScore]);
    if (!scale) return null;
    const t = scale[test];
    const band = bandFor(scale, test, score);
    const used = band && Math.round(current) === band.pct;

    const save = async () => {
        setBusy(true);
        try { await saveScale({ ...scale, [test]: draft }, user); toast?.('🎓', `${test} scale saved`); setDraft(null); }
        catch (e) { console.error(e); toast?.('⚠️', 'Could not save the scale'); }
        setBusy(false);
    };
    const row = (i, k, v) => setDraft(d => ({ ...d, bands: d.bands.map((b, j) => (j === i ? { ...b, [k]: v.replace(/\D/g, '') } : b)) }));

    return (
        <div className="rounded-2xl p-3.5 mb-4" style={{ background: 'var(--t-lilac)' }}>
            <div className="flex flex-wrap items-center gap-2.5">
                <b className="text-[13.5px]"><Ico e="🏅" /> Scholarship by test score</b>
                <Seg size="sm" label="Test" value={test} onChange={(v) => { setTest(v); setDraft(null); }} options={TESTS.map(x => ({ value: x.id, label: x.label }))} />
                <label className="inline-flex items-center gap-1.5 rounded-full px-3 py-1" style={{ background: 'var(--panel)', boxShadow: '0 0 0 1px var(--line)' }}>
                    <span className="text-[12.5px] font-bold">Score</span>
                    <input inputMode="numeric" value={score} onChange={e => setScore(e.target.value.replace(/[^\d.]/g, '').slice(0, 5))} aria-label={`${test} score`} placeholder="e.g. 152"
                        className="w-16 text-[15px] font-extrabold text-center" style={{ border: 0, background: 'transparent', outline: 'none' }} />
                    <span className="text-[12px]" style={{ color: 'var(--muted)' }}>/ {ic(t.outOf)}</span>
                </label>
                {score !== '' && (band
                    ? <button type="button" onClick={() => onUse(band.pct, test, score, t.outOf)} disabled={used} className="jb-act jb-act-ink !py-1.5 disabled:opacity-60">{ic(used ? `✓ ${band.pct}% used` : `Use ${band.pct}% scholarship`)}</button>
                    : <span className="text-[12.5px] font-semibold">{ic(`Below ${t.bands[t.bands.length - 1]?.min ?? 0}: no score scholarship`)}</span>)}
                <button type="button" onClick={() => setOpen(o => !o)} className="text-[12.5px] font-bold underline ml-auto" aria-expanded={open}>{ic(open ? 'Hide the scale' : 'See the scale')}</button>
            </div>
            {open && (
                <div className="mt-3 rounded-xl p-3" style={{ background: 'var(--panel)' }}>
                    {draft === null ? (
                        <>
                            <div className="flex flex-wrap gap-1.5">
                                {t.bands.map((b, i) => {
                                    const top = i === 0 ? t.outOf : t.bands[i - 1].min - 1;
                                    const on = band && band.min === b.min;
                                    return <span key={b.min} className="rounded-full px-3 py-1.5 text-[12.5px] font-semibold tabular-nums" style={on ? { background: 'var(--ink)', color: 'var(--on-ink, #fff)' } : { background: 'var(--cream)' }}>{ic(`${b.min}–${top}: ${b.pct}%`)}</span>;
                                })}
                            </div>
                            <p className="text-[12px] mt-2" style={{ color: 'var(--muted)' }}>{ic(`${test} score out of ${t.outOf}. The discount is on tuition. Above 65% still needs the Director.`)}</p>
                            {canEdit && <button type="button" className="jb-act jb-act-line !py-1.5 mt-2" onClick={() => setDraft({ outOf: t.outOf, bands: t.bands.map(b => ({ min: String(b.min), pct: String(b.pct) })) })}>Edit the {ic(test)} scale</button>}
                        </>
                    ) : (
                        <div className="space-y-2">
                            <label className="flex items-center gap-2 text-[12.5px] font-bold">Score out of
                                <input className="jb-input !w-[90px] !py-1.5" inputMode="numeric" value={draft.outOf} onChange={e => setDraft(d => ({ ...d, outOf: e.target.value.replace(/\D/g, '') }))} /></label>
                            {draft.bands.map((b, i) => (
                                <div key={i} className="flex flex-wrap items-center gap-2 text-[12.5px]">
                                    <span>Score from</span>
                                    <input className="jb-input !w-[80px] !py-1.5" inputMode="numeric" value={b.min} onChange={e => row(i, 'min', e.target.value)} aria-label={`Band ${i + 1} lowest score`} />
                                    <span>gets</span>
                                    <input className="jb-input !w-[70px] !py-1.5" inputMode="numeric" value={b.pct} onChange={e => row(i, 'pct', e.target.value)} aria-label={`Band ${i + 1} discount`} />
                                    <span>%</span>
                                    <button type="button" className="jb-act jb-act-line !py-1 !px-2.5" onClick={() => setDraft(d => ({ ...d, bands: d.bands.filter((_, j) => j !== i) }))} aria-label={`Remove band ${i + 1}`}>✕</button>
                                </div>
                            ))}
                            <div className="flex flex-wrap gap-2 pt-1">
                                <button type="button" className="jb-act jb-act-line !py-1.5" onClick={() => setDraft(d => ({ ...d, bands: [...d.bands, { min: '', pct: '' }] }))}>＋ Add a band</button>
                                <button type="button" disabled={busy} className="jb-act jb-act-ink !py-1.5" onClick={save}>{ic(busy ? 'Saving…' : 'Save scale')}</button>
                                <button type="button" className="jb-act jb-act-line !py-1.5" onClick={() => setDraft(null)}>Cancel</button>
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

export default ScoreScholarship;
