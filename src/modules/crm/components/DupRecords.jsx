// Earlier records of a phone number (Aditya, 20 Dec 2026): who has it, how
// many counselling sessions were done and which stage it is at, from every
// source (enquiries, admissions, telecalling) and every year.
// rows come from describePhone() (utils/dupInfo.js).
import React from 'react';
import { ic } from '../../../components/Ico';

const day = (ms) => (ms ? new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : null);
const CENTRE = { UN_COLLEGE: 'College Road', UN_NASHIK_RD: 'Nashik Road' };
const TONE = { ADMISSION: 'var(--t-sage)', LEAD: 'var(--t-blue)', TELE: 'var(--t-butter)' };

const Fact = ({ k, v }) => (v === null || v === undefined || v === '' ? null : (
    <span className="inline-flex flex-col min-w-[74px]">
        <span className="text-[10.5px] font-bold uppercase tracking-wide" style={{ color: 'var(--muted)' }}>{ic(k)}</span>
        <span className="text-[13px] font-semibold">{ic(String(v))}</span>
    </span>
));

const DupRecords = ({ rows = [] }) => (
    <ul className="flex flex-col gap-2 mt-2.5">
        {rows.map(r => (
            <li key={`${r.kind}-${r.id}`} className="rounded-xl px-3 py-2.5" style={{ background: 'var(--panel)', boxShadow: '0 0 0 1px var(--line)' }}>
                <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full px-2.5 py-[3px] text-[11.5px] font-bold" style={{ background: TONE[r.kind] }}>{ic(r.label)}</span>
                    <b className="text-[14px]">{ic(r.name)}</b>
                    {r.session && <span className="text-[11.5px]" style={{ color: 'var(--muted)' }}>{ic(`Session ${r.session}`)}</span>}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-2">
                    <Fact k={r.kind === 'TELE' ? 'Caller' : 'Counsellor'} v={r.owner} />
                    <Fact k="Stage" v={r.stage} />
                    {r.kind !== 'ADMISSION' && <Fact k="Counselling" v={r.sessions ? `${r.sessions} ${r.sessions === 1 ? 'session' : 'sessions'}` : 'Not yet'} />}
                    {r.kind !== 'ADMISSION' && <Fact k="Calls" v={r.calls || 0} />}
                    {r.quote ? <Fact k="Quote" v={`₹${Number(r.quote).toLocaleString('en-IN')}`} /> : null}
                    {r.kind === 'ADMISSION' && <Fact k="Roll no" v={r.roll} />}
                    {r.kind === 'ADMISSION' && <Fact k="Course" v={r.course} />}
                    {r.kind === 'TELE' && <Fact k="Campaign" v={r.campaign} />}
                    {r.kind === 'LEAD' && <Fact k="Added by" v={r.addedBy} />}
                    <Fact k="Added" v={day(r.createdMs)} />
                    {r.lastMs && <Fact k="Last activity" v={day(r.lastMs)} />}
                    {r.nextFollowUp && <Fact k="Next call" v={String(r.nextFollowUp).slice(0, 10)} />}
                    <Fact k="Centre" v={CENTRE[r.centerId] || null} />
                </div>
            </li>
        ))}
    </ul>
);

export default DupRecords;
