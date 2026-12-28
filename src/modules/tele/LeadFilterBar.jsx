// TeleCRM-style filters for a list of telecalling leads (Aditya, 17 Dec 2026).
// Quick chips for the common asks (never called, not called for 3+ days,
// follow-up overdue, hot), then "More filters" for the rest and the order.
import React, { useState } from 'react';
import { Ico, ic } from '../../components/Ico';
import { TEMPS } from '../../utils/timeline';
import DateFilter from './DateFilter';
import { LAST_CALL, FOLLOW, CALLS_MADE, SORTS, EMPTY, ratingChoices, activeCount, choices } from './leadFilters';

const QUICK = [
    { id: 'never', label: 'Never called', patch: { lastCall: 'NEVER' } },
    { id: 'stale', label: 'Not called 3+ days', patch: { lastCall: 'NOT3' } },
    { id: 'over', label: 'Follow-up overdue', patch: { follow: 'OVERDUE' } },
    { id: 'today', label: 'Follow-up today', patch: { follow: 'TODAY' } },
    { id: 'score', label: 'Best UNSAT first', patch: { sort: 'SCORE' } },
];
const on = (x, patch) => Object.entries(patch).every(([k, v]) => x[k] === v);

const LeadFilterBar = ({ value, onChange, leads = [], compact = false }) => {
    const [more, setMore] = useState(false);
    const x = value || EMPTY;
    const set = (k) => (e) => onChange({ ...x, [k]: e.target.value });
    const toggle = (patch) => {
        if (on(x, patch)) onChange({ ...x, ...Object.fromEntries(Object.keys(patch).map(k => [k, EMPTY[k]])) });
        else onChange({ ...x, ...patch });
    };
    const n = activeCount(x);
    const sources = choices(leads, 'source');
    const classes = choices(leads, 'currentClass');
    const chip = { padding: compact ? '4px 9px' : '5px 11px', fontSize: 12 };
    return (
        <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
                {QUICK.map(q => (
                    <button key={q.id} type="button" aria-pressed={on(x, q.patch)} onClick={() => toggle(q.patch)}
                        className={`jb-act ${on(x, q.patch) ? 'jb-act-ink' : 'jb-act-line'}`} style={chip}>{ic(q.label)}</button>
                ))}
                <DateFilter value={x} onChange={onChange} />
                <button type="button" aria-expanded={more} onClick={() => setMore(m => !m)} className={`jb-act ${more ? 'jb-act-soft' : 'jb-act-line'}`} style={chip}>
                    <Ico e="🔎" /> {ic(more ? 'Fewer filters' : `More filters${n ? ` · ${n}` : ''}`)}
                </button>
                {(n > 0 || x.sort !== 'RECENT') && <button type="button" onClick={() => onChange({ ...EMPTY })} className="jb-act jb-act-line" style={chip}>Clear</button>}
            </div>
            {more && (
                <div className="jb-rise flex flex-wrap gap-2 rounded-2xl px-3 py-3" style={{ background: 'var(--cream)' }}>
                    <select value={x.lastCall} onChange={set('lastCall')} className="jb-input !w-auto" aria-label="Last call">{LAST_CALL.map(o => <option key={o.value} value={o.value}>{ic(o.label)}</option>)}</select>
                    <select value={x.follow} onChange={set('follow')} className="jb-input !w-auto" aria-label="Follow-up">{FOLLOW.map(o => <option key={o.value} value={o.value}>{ic(o.label)}</option>)}</select>
                    <select value={x.calls} onChange={set('calls')} className="jb-input !w-auto" aria-label="Calls made">{CALLS_MADE.map(o => <option key={o.value} value={o.value}>{ic(o.label)}</option>)}</select>
                    <select value={x.rating} onChange={set('rating')} className="jb-input !w-auto" aria-label="Rating">{ratingChoices(TEMPS).map(o => <option key={o.value} value={o.value}>{ic(o.label)}</option>)}</select>
                    <span className="flex items-center gap-1 text-[12.5px]">
                        <span style={{ color: 'var(--muted)' }}>UNSAT</span>
                        <input value={x.scoreMin} onChange={set('scoreMin')} inputMode="numeric" placeholder="from" className="jb-input !w-[72px]" aria-label="UNSAT score from" />
                        <input value={x.scoreMax} onChange={set('scoreMax')} inputMode="numeric" placeholder="to" className="jb-input !w-[72px]" aria-label="UNSAT score to" />
                    </span>
                    {sources.length > 1 && <select value={x.source} onChange={set('source')} className="jb-input !w-auto max-w-[220px]" aria-label="Source">
                        <option value="">Every source</option>{sources.map(s => <option key={s} value={s}>{ic(s)}</option>)}</select>}
                    {classes.length > 1 && <select value={x.cls} onChange={set('cls')} className="jb-input !w-auto" aria-label="Class">
                        <option value="">Every class</option>{classes.map(s => <option key={s} value={s}>{ic(`Class ${s}`)}</option>)}</select>}
                    <select value={x.sort} onChange={set('sort')} className="jb-input !w-auto" aria-label="Order">{SORTS.map(o => <option key={o.value} value={o.value}>{ic(o.label)}</option>)}</select>
                </div>
            )}
        </div>
    );
};

export default LeadFilterBar;
