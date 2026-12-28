// The calling screen of the queue, laid out like TeleCRM's lead view
// (Aditya, 21 Dec 2026): "Lead 3 of 120" with previous / next, the status
// pill, one big green Call button, then Details and Activity tabs. Up next
// sits on the right as a plain list. On a phone the Call button stays
// pinned at the bottom while the telecaller scrolls the details.
import React, { useState } from 'react';
import { Card, Contact, Avatar } from '../../components/j';
import { RatingPicker } from '../../components/j/LeadBits';
import { toMs } from '../../components/j/util';
import { ago, programLabel } from '../j/data';
import { ratingText } from '../../utils/timeline';
import { STAGE, resultOf } from './constants';
import { scoreOf } from './leadFilters';
import { Ico, ic } from '../../components/Ico';
import './tele.css';

const mins = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}m` : s >= 60 ? `${Math.round(s / 60)}m` : `${Math.round(s)}s`);
const st = (l) => STAGE[l?.stage || 'NEW'] || STAGE.NEW;

const Status = ({ lead }) => <span className="tc-status" style={{ background: st(lead).tone }}>{ic(st(lead).label)}</span>;

const badge = (l) => (l.nextFollowUp ? { t: String(l.nextFollowUp).slice(5).replace('-', '/'), bg: 'var(--t-butter)' }
    : !Number(l.callCount || 0) ? { t: 'New', bg: 'var(--t-blue)' }
        : { t: `${l.callCount}×`, bg: 'var(--cream2)' });

const Activity = ({ history, lead }) => (history.length === 0
    ? <p className="text-[13px] mt-3" style={{ color: 'var(--muted)' }}>No calls yet{ic(lead.uploadName ? ` · came from “${lead.uploadName}”` : '')}.</p>
    : (
        <ol className="tc-timeline">
            {history.slice(0, 20).map((h, i) => {
                const e = h.type === 'RATING' ? '⭐' : h.type === 'TASK' ? '📅' : h.type === 'STAGE' ? '🔀' : h.type === 'NOTE' ? '📝' : resultOf(h).e || '📞';
                const title = h.type === 'RATING' ? `Rated ${ratingText(h.to)}` : h.type === 'TASK' ? 'Follow-up task' : h.type === 'STAGE' ? 'Stage changed' : h.type === 'NOTE' ? 'Remark' : resultOf(h).label || 'Call';
                return (
                    <li key={i}>
                        <span className="tc-tl-ico" aria-hidden="true"><Ico e={e} /></span>
                        <span className="flex-1 min-w-0">
                            <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                                <b>{ic(title)}{h.stage && h.type !== 'RATING' ? <span className="font-semibold" style={{ color: 'var(--sub)' }}>{ic(` · ${STAGE[h.stage]?.label || h.stage}`)}</span> : null}</b>
                                <span className="text-[12px] whitespace-nowrap" style={{ color: 'var(--muted)' }}>{ic(toMs(h.at) ? ago(toMs(h.at)) : '')}</span>
                            </span>
                            <span className="block text-[12px]" style={{ color: 'var(--muted)' }}>{ic([h.by, h.talkSeconds ? `talked ${mins(h.talkSeconds)}` : '', h.lostReason ? `reason: ${h.lostReason}` : ''].filter(Boolean).join(' · '))}</span>
                            {h.note && <span className="block mt-0.5" style={{ color: 'var(--sub)' }}>{ic(h.note)}</span>}
                        </span>
                    </li>
                );
            })}
        </ol>
    ));

const CallScreen = ({ cur, queue, later = 0, calledToday = false, calling, onFinish, onSelect, onDial, onLog, onRate }) => {
    // Each lead opens on Details.
    const [pick, setPick] = useState(['', 'DETAILS']);
    const tab = pick[0] === cur.id ? pick[1] : 'DETAILS';
    const setTab = (x) => setPick([cur.id, x]);
    const i = queue.findIndex(l => l.id === cur.id);
    const prev = i > 0 ? queue[i - 1] : null;
    const next = i >= 0 ? queue[i + 1] : queue[0];
    // Newest first by time (old TeleCRM history is added later but is older).
    const history = (cur.activity || []).map((h, k) => [h, k]).sort((a, b) => ((toMs(b[0].at) || 0) - (toMs(a[0].at) || 0)) || b[1] - a[1]).map(x => x[0]);
    const fields = [['Phone', cur.phone], ['Parent phone', cur.parentPhone], ['Class', cur.currentClass], ['Course', programLabel(cur.courseInterest)], ['School', cur.school], ['Board', cur.board],
        ['UNSAT score', cur.score || cur.unsatScore], ['Rank', cur.rank], ['Area', cur.area], ['Source', cur.source || cur.uploadName], ['Collected by', cur.collectedBy],
        ['Calls made', cur.callCount ? String(cur.callCount) : ''], ['Last call', toMs(cur.lastCallAt) ? ago(toMs(cur.lastCallAt)) : ''], ['Next follow-up', cur.nextFollowUp]].filter(([, x]) => x);
    const first = String(cur.studentName || '').split(' ')[0] || 'lead';
    const callBtn = (
        <a data-queue="1" href={`tel:+91${cur.phone}`} onClick={(e) => onDial(cur, cur.phone, e)} className="tc-callbtn"><Ico e="📞" /> Call {ic(first)}</a>
    );
    return (
        <div className="tc-call">
            <Card delay={60}>
                <div className="tc-lead-top">
                    <span className="tc-pos">{ic(i >= 0 ? `Lead ${i + 1} of ${queue.length}` : 'Opened from your leads')}</span>
                    <span className="flex items-center gap-2">
                        <Status lead={cur} />
                        <span className="tc-nav">
                            <button type="button" aria-label="Previous lead" disabled={!prev} onClick={() => prev && onSelect(prev.id)}>‹</button>
                            <button type="button" aria-label="Next lead" disabled={!next || next.id === cur.id} onClick={() => next && onSelect(next.id)}>›</button>
                        </span>
                    </span>
                </div>
                <div className="tc-hero">
                    <Avatar name={cur.studentName} size={52} />
                    <div className="min-w-0 flex-1">
                        <p className="text-[11.5px] font-bold tracking-wide" style={{ color: cur.nextFollowUp ? 'var(--warn, #C0841A)' : 'var(--muted)' }}>{ic(cur.nextFollowUp ? `CALL-BACK ${cur.nextFollowUp}` : cur.callCount ? `CALLED ${cur.callCount}× · LAST ${toMs(cur.lastCallAt) ? ago(toMs(cur.lastCallAt)).toUpperCase() : ''}` : 'NEW LEAD · NEVER CALLED')}</p>
                        <h2 className="truncate">{ic(cur.studentName)}</h2>
                        <p className="text-[13.5px] tabular-nums" style={{ color: 'var(--sub)' }}>{ic(cur.phone)}{ic(cur.parentPhone ? ` · parent ${cur.parentPhone}` : '')}{ic(scoreOf(cur) != null ? ` · UNSAT ${cur.score || cur.unsatScore}` : '')}</p>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 mt-3">
                    {callBtn}
                    {cur.parentPhone && <a data-queue="1" href={`tel:+91${cur.parentPhone}`} onClick={(e) => onDial(cur, cur.parentPhone, e)} className="jb-act jb-act-soft" style={{ padding: '12px 16px', fontSize: 14.5 }}><Ico e="📞" /> Call parent</a>}
                    <Contact name={cur.studentName} phone={cur.phone} who="student" message={`Hello ${first}, this is Unacademy Nashik.`} />
                    <button type="button" className="jb-act jb-act-line" onClick={() => onLog(cur)}><Ico e="✍️" /> Update status</button>
                    {next && next.id !== cur.id && <button type="button" className="jb-act jb-act-line" onClick={() => onSelect(next.id)}>Skip ›</button>}
                </div>
                {calledToday && !calling && <p className="mt-3 text-[13px] font-semibold" style={{ color: 'var(--muted)' }}>Already called today.</p>}
                {calling && (
                    <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl px-3 py-2.5" style={{ background: 'var(--okbg)' }}>
                        <span className="flex-1 min-w-[180px] text-[13px] font-semibold jb-pulse">{ic(`On the call with ${calling.name || first}…`)}</span>
                        <button type="button" className="jb-act jb-act-ink" onClick={onFinish}>Call finished: update status</button>
                    </div>
                )}
                <div className="mt-4"><RatingPicker compact value={{ temperature: cur.temperature, stars: cur.stars }} onChange={onRate} /></div>
                {cur.lastNote && <p className="mt-3 rounded-xl px-3 py-2 text-[13px]" style={{ background: 'var(--cream)' }}><Ico e="📝" /> <b>Last remark:</b> {ic(cur.lastNote)}</p>}

                <div className="tc-tabs" role="tablist">
                    <button type="button" role="tab" aria-selected={tab === 'DETAILS'} onClick={() => setTab('DETAILS')}>Details</button>
                    <button type="button" role="tab" aria-selected={tab === 'ACTIVITY'} onClick={() => setTab('ACTIVITY')}>{ic(`Activity${history.length ? ` (${history.length})` : ''}`)}</button>
                </div>
                {tab === 'DETAILS' ? (
                    <dl className="tc-fields">
                        {fields.map(([k, x]) => <div key={k}><dt>{ic(k)}</dt><dd>{ic(x)}</dd></div>)}
                    </dl>
                ) : <Activity history={history} lead={cur} />}
            </Card>

            <Card title="Up next" sub={`${queue.length} in this list · tap one to open it`} delay={120}>
                <div className="tc-upnext">
                    {queue.slice(0, 15).map(l => {
                        const b = badge(l);
                        return (
                            <button key={l.id} type="button" onClick={() => onSelect(l.id)} aria-current={l.id === cur.id}>
                                <span className="tc-dot" style={{ background: st(l).tone }} />
                                <span className="min-w-0">
                                    <span className="tc-up-name">{ic(l.studentName)}</span>
                                    <span className="tc-up-meta">{ic([st(l).label, l.callCount ? `last call ${ago(toMs(l.lastCallAt))}` : '', scoreOf(l) != null ? `UNSAT ${l.score || l.unsatScore}` : ''].filter(Boolean).join(' · '))}</span>
                                </span>
                                <span className="jb-tag" style={{ background: b.bg, color: 'var(--ink)' }}>{ic(b.t)}</span>
                            </button>
                        );
                    })}
                </div>
                {queue.length > 15 && <p className="text-[12px] px-1 mt-2" style={{ color: 'var(--muted)' }}>and {queue.length - 15} more</p>}
                {later > 0 && <p className="text-[12px] mt-3" style={{ color: 'var(--muted)' }}>{ic(`${later} leads have a later call-back or were called today.`)}</p>}
            </Card>

            <div className="tc-sticky-call" aria-label="Quick call">
                {callBtn}
                <button type="button" className="jb-act jb-act-line" onClick={() => onLog(cur)} aria-label="Update status"><Ico e="✍️" /></button>
                {next && next.id !== cur.id && <button type="button" className="jb-act jb-act-line" onClick={() => onSelect(next.id)} aria-label="Next lead">›</button>}
            </div>
        </div>
    );
};

export default CallScreen;
