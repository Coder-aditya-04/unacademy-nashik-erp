// "Visited on / visit booked for / last called / follow-up / added" with a
// from and to date, for telecalling leads (Aditya, 28 Dec 2026). Used in the
// filter bar of Leads and My leads, and above the calling queue.
import React from 'react';
import { ic } from '../../components/Ico';
import { DATE_KINDS, DATE_SPANS, spanDates, EMPTY } from './leadFilters';

const DateFilter = ({ value, onChange }) => {
    const x = value || EMPTY;
    const span = DATE_SPANS.find(s => { const d = spanDates(s.value); return d.dateFrom === x.dateFrom && d.dateTo === x.dateTo; })?.value ?? 'OWN';
    return (
        <span className="inline-flex flex-wrap items-center gap-2">
            <select value={x.dateKind} className="jb-input !w-auto !py-1.5" aria-label="Filter by date"
                onChange={e => onChange({ ...x, dateKind: e.target.value, ...(e.target.value ? {} : { dateFrom: '', dateTo: '' }) })}>
                {DATE_KINDS.map(o => <option key={o.value} value={o.value}>{ic(o.label)}</option>)}
            </select>
            {x.dateKind && (<>
                <select value={span} className="jb-input !w-auto !py-1.5" aria-label="Period" onChange={e => e.target.value !== 'OWN' && onChange({ ...x, ...spanDates(e.target.value) })}>
                    {DATE_SPANS.map(o => <option key={o.value} value={o.value}>{ic(o.label)}</option>)}
                    {span === 'OWN' && <option value="OWN">Chosen dates</option>}
                </select>
                <input type="date" value={x.dateFrom} max={x.dateTo || undefined} onChange={e => onChange({ ...x, dateFrom: e.target.value })} className="jb-input !w-auto !py-1.5" aria-label="From date" />
                <span className="text-[12.5px]" style={{ color: 'var(--muted)' }}>to</span>
                <input type="date" value={x.dateTo} min={x.dateFrom || undefined} onChange={e => onChange({ ...x, dateTo: e.target.value })} className="jb-input !w-auto !py-1.5" aria-label="To date" />
            </>)}
        </span>
    );
};

export default DateFilter;
