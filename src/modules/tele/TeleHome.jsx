// Telecalling for the Manager and Director: upload leads, allocate them to
// telecallers, and watch today's calls. Copies the TeleCRM screens the team
// already uses (import with history, allocation, call report).
import React, { useEffect, useMemo, useState } from 'react';
import { Seg, Card, Empty, Tile, Count, Avatar } from '../../components/j';
import { RecordingPlayer } from '../../components/j/CallRecording';
import { workTime } from './workTime.js';
import { useToday } from '../../components/j/useMinute';
import { useToast } from '../../components/j/context';
import { CENTRES, CENTRE_NAME, dateLabel, timeLabel, ago } from '../j/data';
import { toMs } from '../../components/j/util';
import { normaliseRole } from '../../utils/navItems';
import {
    fetchKnownPhones, importLeads, subscribeUploads, fetchUnassigned, allocate, fetchTelecallers, subscribeTelecallers,
    countAssigned, fetchAssignedTo, subscribeCalls,
} from '../../services/teleService';
import { FIELDS, guessMapping, parseCsv, buildLeads, splitLeads } from './sheet';
import { STAGE, STAGES, RESULT, resultOf } from './constants';
import { TeleLeads, Campaigns } from './TeleCrm';
import { subscribeCampaigns, createCampaign, AUTO_RULES, deleteUpload, handOver } from '../../services/teleService';
import { Ico, ic } from '../../components/Ico';
import LeadOptionsEditor from './LeadOptionsEditor';
import HistoryImport from './HistoryImport';
import CallerCheck from './CallerCheck';
import Overview from './Overview';
import { VisitBoard } from './VisitList';
import { hms } from '../../utils/targets';
import { useSearchParams } from 'react-router-dom';
import { OFF, callTotals, groupByCaller, isMissed, talkLabel, teamOfCall } from './callTeams.js';

const SAMPLE = 'data:text/csv;charset=utf-8,' + encodeURIComponent('Student name,Phone,Parent phone,Class,Course,School,Board,UNSAT score,Rank,Area,Lead source,Collected by\nRiya Patil,9876543210,9876500000,11,NEET 2 year,KN Kela School,State,142,15,College Road,School camp,Vivek Patil\n');

/* ---------------- Upload ---------------- */
const Upload = ({ centre, user, onDone, campaigns = [], people = [] }) => {
    const toast = useToast();
    const [file, setFile] = useState(null);
    const [sheet, setSheet] = useState(null); // { headers, rows }
    const [map, setMap] = useState({});
    const [name, setName] = useState('');
    const [known, setKnown] = useState(null);
    const [busy, setBusy] = useState(false);
    const [saved, setSaved] = useState(0);
    const [err, setErr] = useState('');
    // Which campaign these leads go into. '' = keep in the pool and allocate later.
    const [into, setInto] = useState('');
    const [team, setTeam] = useState([]);
    // Off by default (Aditya, 19 Dec 2026): Managers give leads out themselves.
    const [shareNow, setShareNow] = useState(false);

    const read = async (f) => {
        setErr(''); setSheet(null); setFile(f); setName(f.name.replace(/\.(csv|xlsx)$/i, ''));
        try {
            let data;
            if (/\.csv$/i.test(f.name)) data = parseCsv(await f.text());
            else {
                const { readSheet } = await import('read-excel-file/browser');
                data = (await readSheet(f)).map(r => r.map(c => (c instanceof Date ? c.toISOString().slice(0, 10) : c ?? '')));
            }
            if (data.length < 2) throw new Error('The file has no rows under the header.');
            if (data.length > 100001) throw new Error('Please split files over 100,000 rows.');
            const headers = data[0].map(h => String(h ?? ''));
            setSheet({ headers, rows: data.slice(1) });
            setMap(guessMapping(headers));
            setKnown(await fetchKnownPhones(centre));
        } catch (e) { setErr(e.message || 'Could not read this file.'); }
    };

    const result = useMemo(() => (sheet && known ? buildLeads(sheet.rows, map, known) : null), [sheet, map, known]);
    const ready = result && map.phone != null && map.studentName != null && result.good.length > 0;

    const save = async () => {
        setBusy(true); setSaved(0);
        try {
            const owners = map.owner != null ? await fetchTelecallers(centre).catch(() => []) : [];
            const label = name.trim() || file.name;
            let campaign = null;
            if (into === 'NEW') {
                const crew = people.filter(p => team.includes(p.uid));
                if (!crew.length) throw new Error('Pick the callers for the new campaign.');
                const c = await createCampaign({ name: label, centerId: centre, team: crew, leads: [], user });
                campaign = { id: c.id, name: label.slice(0, 80), team: crew, total: 0 };
            } else if (into) campaign = campaigns.find(c => c.id === into) || null;
            const r = await importLeads({ leads: result.good, fileName: file.name, uploadName: label, centerId: centre, user, people: owners, campaign, share: shareNow, skipped: { dupes: result.dupes.length, bad: result.bad.length } }, setSaved);
            const waiting = r.saved - r.matched - r.shared;
            toast?.('📥', campaign
                ? `${r.saved} leads added to ${campaign.name}.${r.matched ? ` ${r.matched} went to their TeleCRM caller.` : ''}${r.shared ? ` ${r.shared} shared equally.` : ''}${waiting ? ` ${waiting} wait for you in Allocate.` : ''}`
                : r.matched ? `${r.saved} leads saved. ${r.matched} went straight to their old telecaller; allocate the rest.` : `${r.saved} leads saved. Allocate them next.`);
            setSheet(null); setFile(null); onDone(r.id, campaign?.id || null, waiting);
        } catch (e) { setErr(e.message); }
        setBusy(false);
    };

    return (
        <div className="space-y-4">
            {!sheet && (
                <label className="block rounded-3xl text-center cursor-pointer jb-lift" style={{ border: '2px dashed var(--line)', padding: '36px 16px', background: 'var(--panel)' }}>
                    <input type="file" accept=".csv,.xlsx" className="hidden" onChange={e => e.target.files?.[0] && read(e.target.files[0])} />
                    <p className="text-[34px]" aria-hidden="true"><Ico e="📥" /></p>
                    <p className="jb-h text-[18px] mt-1">Choose a .csv or .xlsx file</p>
                    <p className="text-[13px]" style={{ color: 'var(--muted)' }}>Up to 100,000 rows. First row must be the column names.</p>
                    <a href={SAMPLE} download="kap-leads-sample.csv" onClick={e => e.stopPropagation()} className="inline-block mt-3 text-[13px] font-bold underline">Download sample file</a>
                </label>
            )}
            {err && <p className="rounded-2xl p-3 text-[13.5px] font-semibold" style={{ background: 'var(--latebg)' }}><Ico e="⚠️" /> {ic(err)}</p>}

            {sheet && (
                <Card title={`📄 ${file?.name}`} sub={`${sheet.rows.length.toLocaleString('en-IN')} rows · match each ERP field to a column`}
                    right={<button type="button" className="jb-act jb-act-line" onClick={() => { setSheet(null); setFile(null); }}>Choose another</button>}>
                    <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
                        {FIELDS.map(f => (
                            <label key={f.key} className="flex items-center justify-between gap-2 rounded-2xl px-3 py-2" style={{ background: 'var(--cream)' }}>
                                <span className="text-[13px] font-bold">{ic(f.label)}{ic(f.need ? ' *' : '')}</span>
                                <select value={map[f.key] ?? ''} onChange={e => setMap(m => ({ ...m, [f.key]: e.target.value === '' ? undefined : Number(e.target.value) }))}
                                    className="text-[12.5px] rounded-lg px-2 py-1 max-w-[130px]" style={{ background: 'var(--panel)', border: '1px solid var(--line)' }}>
                                    <option value="">Not in file</option>
                                    {sheet.headers.map((h, i) => <option key={i} value={i}>{ic(h || `Column ${i + 1}`)}</option>)}
                                </select>
                            </label>
                        ))}
                    </div>

                    {result && (
                        <>
                            <div className="flex flex-wrap gap-2 mt-4 text-[13px] font-bold">
                                <span className="jb-tag jb-tag-ok">{result.good.length.toLocaleString('en-IN')} new leads</span>
                                {(() => { const inFile = result.dupes.filter(d => d.where === 'file').length; const inErp = result.dupes.length - inFile; return (<>
                                    {inErp > 0 && <span className="jb-tag jb-tag-next">{inErp.toLocaleString('en-IN')} already in the ERP (skipped)</span>}
                                    {inFile > 0 && <span className="jb-tag jb-tag-next">{inFile.toLocaleString('en-IN')} repeated in this file (kept once)</span>}
                                </>); })()}
                                <span className="jb-tag jb-tag-late">{result.bad.length.toLocaleString('en-IN')} without name or valid mobile</span>
                            </div>
                            <div className="overflow-x-auto mt-3">
                                <table className="w-full text-[12.5px]">
                                    <thead><tr className="text-left" style={{ color: 'var(--muted)' }}>{['Name', 'Phone', 'Parent', 'Class', 'School', 'Score', 'Stage'].map(h => <th key={h} className="font-semibold py-1 pr-3">{ic(h)}</th>)}</tr></thead>
                                    <tbody>{result.good.slice(0, 5).map(l => (
                                        <tr key={l.phone} style={{ borderTop: '1px solid var(--line)' }}>
                                            <td className="py-1.5 pr-3 font-bold">{ic(l.studentName)}</td><td className="pr-3 tabular-nums">{ic(l.phone)}</td><td className="pr-3 tabular-nums">{ic(l.parentPhone || '—')}</td>
                                            <td className="pr-3">{ic(l.currentClass || '—')}</td><td className="pr-3">{ic(l.school || '—')}</td><td className="pr-3">{ic(l.score || '—')}</td><td>{ic(STAGE[l.stage].label)}</td>
                                        </tr>))}</tbody>
                                </table>
                            </div>
                            {result.bad.length > 0 && <p className="text-[12px] mt-2" style={{ color: 'var(--muted)' }}>Rows skipped, for example line {result.bad.slice(0, 5).map(b => `${b.line} (${b.why})`).join(', ')}.</p>}
                        </>
                    )}

                    <div className="rounded-2xl p-3 mt-4" style={{ background: 'var(--cream)' }}>
                        <label className="flex flex-wrap items-center gap-2 text-[13px] font-bold">Put these leads into
                            <select value={into} onChange={e => setInto(e.target.value)} className="jb-input !w-auto !py-1.5" aria-label="Campaign">
                                <option value="">No campaign: keep them waiting, I'll allocate later</option>
                                {campaigns.filter(c => c.status !== 'DONE').map(c => <option key={c.id} value={c.id}>{`${c.name} (${(c.team || []).length} callers)`}</option>)}
                                <option value="NEW">A new campaign named after this upload…</option>
                            </select>
                        </label>
                        {into === 'NEW' && (
                            <div className="flex flex-wrap gap-1.5 mt-2">
                                {people.length === 0 ? <span className="text-[12.5px]" style={{ color: 'var(--muted)' }}>No telecallers or counsellors at this centre yet.</span> : people.map(p => (
                                    <button key={p.uid} type="button" aria-pressed={team.includes(p.uid)} onClick={() => setTeam(x => (x.includes(p.uid) ? x.filter(y => y !== p.uid) : [...x, p.uid]))}
                                        className={`jb-act ${team.includes(p.uid) ? 'jb-act-ink' : 'jb-act-line'}`} style={{ padding: '6px 10px', fontSize: 12.5 }}>{ic(team.includes(p.uid) ? '✓ ' : '')}{ic(p.role === 'COUNSELLOR' ? `${p.name} (Counsellor)` : p.name)}</button>
                                ))}
                            </div>
                        )}
                        {into && (
                            <label className="flex items-center gap-2 text-[13px] mt-2"><input type="checkbox" checked={shareNow} onChange={e => setShareNow(e.target.checked)} /> Share them equally among the campaign's callers now</label>
                        )}
                        <p className="text-[12.5px] mt-1.5" style={{ color: 'var(--muted)' }}>{ic(`${map.owner != null ? 'A lead whose TeleCRM caller matches a caller here goes straight to that caller. ' : ''}${into && shareNow
                            ? "The rest are shared out equally to the campaign's callers as soon as they are saved. You can still move any of them later in Allocate."
                            : 'The rest wait in Allocate until you give them to the callers you choose.'}`)}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 mt-4">
                        <input value={name} onChange={e => setName(e.target.value)} placeholder="Name this upload, e.g. School camp Nov 26" maxLength={80}
                            className="flex-1 min-w-[220px] rounded-xl px-3 py-2 text-[13.5px]" style={{ background: 'var(--panel)', border: '1px solid var(--line)' }} />
                        <button type="button" disabled={!ready || busy} onClick={save} className="jb-act jb-act-ink" style={{ opacity: ready && !busy ? 1 : 0.5 }}>
                            {ic(busy ? `Saving ${saved.toLocaleString('en-IN')} of ${result.good.length.toLocaleString('en-IN')}…` : `Save ${result?.good.length.toLocaleString('en-IN') || 0} leads to ${CENTRE_NAME[centre] || centre}`)}
                        </button>
                    </div>
                    {busy && <div className="h-2 rounded-full overflow-hidden mt-3" style={{ background: 'var(--track)' }}><div className="h-full rounded-full" style={{ width: `${(saved / Math.max(1, result.good.length)) * 100}%`, background: 'var(--ok)', transition: 'width .3s' }} /></div>}
                </Card>
            )}
        </div>
    );
};

/* ---------------- Allocate ---------------- */
const Allocate = ({ centre, user, uploads, uploadId, setUploadId, people, campaigns = [] }) => {
    const toast = useToast();
    const [pool, setPool] = useState(null);
    const [poolErr, setPoolErr] = useState('');
    const [stages, setStages] = useState(['NEW']);
    const [pick, setPick] = useState([]);
    const [mode, setMode] = useState('EQUAL');
    const [counts, setCounts] = useState({});
    const [howMany, setHowMany] = useState('');
    const [load, setLoad] = useState({});
    const [busy, setBusy] = useState(false);
    const [tick, setTick] = useState(0);

    useEffect(() => {
        let live = true;
        setPool(null); setPoolErr('');
        fetchUnassigned(centre, uploadId || null).then(p => live && setPool(p)).catch(e => { if (live) { setPool([]); setPoolErr(e?.code || e?.message || 'error'); } });
        return () => { live = false; };
    }, [centre, uploadId, tick]);
    // An upload that went into a campaign: tick that campaign's callers
    // (Aditya, 20 Dec 2026: make upload to allocate smooth).
    const upl = uploads.find(u => u.id === uploadId);
    const camp = upl?.campaignId ? campaigns.find(c => c.id === upl.campaignId) : null;
    useEffect(() => {
        if (!camp) return;
        setPick((camp.team || []).map(t => t.uid).filter(uid => people.some(p => p.uid === uid)));
    }, [camp?.id, people]); // eslint-disable-line react-hooks/exhaustive-deps
    // Stages: start on New, or on every stage present when none are New.
    useEffect(() => {
        if (!pool || !pool.length) return;
        if (!pool.some(l => (l.stage || 'NEW') === 'NEW')) setStages(STAGES.filter(s => s.open).map(s => s.id));
    }, [pool]);
    useEffect(() => {
        let live = true;
        Promise.all(people.map(async p => [p.uid, await countAssigned(p.uid).catch(() => 0)])).then(r => live && setLoad(Object.fromEntries(r)));
        return () => { live = false; };
    }, [people, tick]);

    const avail = (pool || []).filter(l => stages.includes(l.stage || 'NEW'));
    const n = Math.min(avail.length, Number(howMany) > 0 ? Number(howMany) : avail.length);
    const ids = avail.slice(0, n).map(l => l.id);
    const plan = splitLeads(ids, pick, mode === 'COUNT' ? counts : null);
    const planned = Object.values(plan).reduce((s, a) => s + a.length, 0);
    const names = Object.fromEntries(people.map(p => [p.uid, p.name]));

    const go = async () => {
        setBusy(true);
        try { const done = await allocate(plan, names, user); toast?.('🎧', `${done} leads allocated`); setTick(t => t + 1); setPick([]); setCounts({}); }
        catch (e) { toast?.('⚠️', e.message); }
        setBusy(false);
    };
    // A caller is absent: their uncalled leads go to someone else today.
    const [giveFrom, setGiveFrom] = useState('');
    const giveTo = async (p, toUid) => {
        const q = people.find(x => x.uid === toUid);
        if (!q) return;
        setBusy(true);
        try {
            const mine = (await fetchAssignedTo(p.uid)).filter(l => !l.callCount && !l.archived && !l.promotedLeadId);
            if (!mine.length) { toast?.('ℹ️', `${p.name} has no uncalled leads`); }
            else { const k = await handOver(mine, { to: q }, user); toast?.('🔁', `${k} uncalled leads moved from ${p.name} to ${q.name}`); }
            setGiveFrom(''); setTick(t => t + 1);
        } catch (e) { toast?.('⚠️', e.message || 'Could not move the leads'); }
        setBusy(false);
    };
    const takeBack = async (p) => {
        const mine = (await fetchAssignedTo(p.uid)).filter(l => !l.callCount);
        if (!mine.length) { toast?.('ℹ️', `${p.name} has no uncalled leads`); return; }
        await allocate({ null: mine.map(l => l.id) }, names, user);
        toast?.('↩️', `${mine.length} uncalled leads taken back from ${p.name}`); setTick(t => t + 1);
    };

    return (
        <div className="jb-grid21">
            <Card title="Share out leads" sub="Pick the leads, then the telecallers">
                <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] font-bold">From</span>
                        <select value={uploadId || ''} onChange={e => setUploadId(e.target.value || null)} className="jb-act jb-act-line">
                            <option value="">All unallocated leads</option>
                            {uploads.map(u => <option key={u.id} value={u.id}>{ic(u.name)} ({ic(u.saved || u.total)})</option>)}
                        </select>
                        <span className="text-[12.5px]" style={{ color: 'var(--muted)' }}>{ic(pool === null ? 'Counting…' : `${(pool || []).length.toLocaleString('en-IN')} waiting`)}</span>
                        {camp && <span className="text-[12.5px] font-semibold">{ic(`· in campaign ${camp.name}`)}</span>}
                        {poolErr && <span className="text-[12.5px] font-semibold" style={{ color: 'var(--late, #B4442A)' }}>{ic(`Could not load the waiting leads (${poolErr}). Refresh and try again.`)}</span>}
                    </div>
                    <div>
                        <p className="text-[12px] font-bold mb-1.5 flex items-center gap-2" style={{ color: 'var(--muted)' }}>STAGES TO INCLUDE
                            <button type="button" className="underline font-semibold" onClick={() => setStages(STAGES.filter(s => s.open).map(s => s.id))}>All</button>
                            <button type="button" className="underline font-semibold" onClick={() => setStages(['NEW'])}>New only</button></p>
                        <div className="flex flex-wrap gap-1.5">
                            {STAGES.filter(s => s.open).map(s => {
                                const on = stages.includes(s.id); const c = (pool || []).filter(l => (l.stage || 'NEW') === s.id).length;
                                return <button key={s.id} type="button" onClick={() => setStages(x => (on ? x.filter(y => y !== s.id) : [...x, s.id]))} className={`jb-act ${on ? 'jb-act-ink' : 'jb-act-line'}`} style={{ padding: '6px 10px', fontSize: 12.5 }}>{ic(s.label)} · {ic(c)}</button>;
                            })}
                        </div>
                    </div>
                    <div>
                        <p className="text-[12px] font-bold mb-1.5" style={{ color: pick.length ? 'var(--muted)' : 'var(--late, #B4442A)' }}>{ic(pick.length ? `TELECALLERS · ${pick.length} picked` : 'TELECALLERS · tap the callers who should get these leads')}</p>
                        {people.length === 0 ? <p className="text-[13px]" style={{ color: 'var(--muted)' }}>No callers yet. Add staff with the Telecaller or Counsellor role, then approve them.</p> : (
                            <div className="flex flex-wrap gap-1.5">
                                {people.map(p => {
                                    const on = pick.includes(p.uid);
                                    return <button key={p.uid} type="button" onClick={() => setPick(x => (on ? x.filter(y => y !== p.uid) : [...x, p.uid]))} className={`jb-act ${on ? 'jb-act-ink' : 'jb-act-line'}`} style={{ padding: '6px 10px', fontSize: 12.5 }}>{ic(on ? '✓ ' : '')}{ic(p.name)}</button>;
                                })}
                            </div>
                        )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                        <Seg size="sm" label="Split" value={mode} onChange={setMode} options={[{ value: 'EQUAL', label: 'Equal (round robin)' }, { value: 'COUNT', label: 'Set a number each' }]} />
                        {mode === 'EQUAL' && (
                            <label className="text-[13px] font-bold flex items-center gap-2">How many
                                <input type="number" min={1} value={howMany} onChange={e => setHowMany(e.target.value)} placeholder={String(avail.length)} className="w-24 rounded-lg px-2 py-1" style={{ background: 'var(--panel)', border: '1px solid var(--line)' }} />
                            </label>
                        )}
                    </div>
                    {mode === 'COUNT' && pick.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                            {pick.map(uid => (
                                <label key={uid} className="text-[13px] flex items-center gap-2 rounded-xl px-3 py-1.5" style={{ background: 'var(--cream)' }}>{ic(names[uid])}
                                    <input type="number" min={0} value={counts[uid] || ''} onChange={e => setCounts(c => ({ ...c, [uid]: e.target.value }))} className="w-20 rounded-lg px-2 py-1" style={{ background: 'var(--panel)', border: '1px solid var(--line)' }} />
                                </label>
                            ))}
                        </div>
                    )}
                    {pick.length > 0 && planned > 0 && (
                        <div className="rounded-2xl p-3 text-[13px]" style={{ background: 'var(--okbg)' }}>
                            {pick.map(uid => <span key={uid} className="mr-4"><b>{ic(names[uid])}</b> gets {ic(plan[uid].length)}</span>)}
                        </div>
                    )}
                    <button type="button" className="jb-act jb-act-ink" disabled={!planned || busy} onClick={go} style={{ opacity: planned && !busy ? 1 : 0.5 }}>
                        {ic(busy ? 'Allocating…' : !avail.length ? 'No leads in these stages' : !pick.length ? 'Pick callers first' : `Allocate ${planned.toLocaleString('en-IN')} leads`)}
                    </button>
                </div>
            </Card>
            <Card title="Current load" sub="Leads with each caller now. Someone absent? Give their uncalled leads to another caller.">
                {people.length === 0 ? <Empty emoji="🎧">No telecallers yet.</Empty> : (
                    <div className="space-y-2">
                        {people.map(p => (
                            // Name and count on one line, the buttons below, so a narrow
                            // card never squeezes the name (Aditya, 19 Dec 2026).
                            <div key={p.uid} className="rounded-2xl px-3 py-2" style={{ background: 'var(--cream)' }}>
                                <div className="flex items-center gap-3">
                                <Avatar name={p.name} size={32} />
                                <span className="flex-1 min-w-0"><b className="block text-[13.5px] truncate">{ic(p.name)}</b><span className="block text-[12px] truncate" style={{ color: 'var(--muted)' }}>{ic(CENTRE_NAME[p.centerId] || p.centerId)}</span></span>
                                <span className="shrink-0 text-right"><b className="block tabular-nums text-[16px] leading-tight">{ic(load[p.uid] ?? '…')}</b><span className="text-[11px]" style={{ color: 'var(--muted)' }}>leads</span></span>
                                </div>
                                <div className="flex flex-wrap justify-end gap-2 mt-2">
                                {giveFrom === p.uid ? (
                                    <select autoFocus defaultValue="" disabled={busy} onChange={e => giveTo(p, e.target.value)} onBlur={() => !busy && setGiveFrom('')} className="jb-act jb-act-line" style={{ padding: '5px 9px', fontSize: 12 }} aria-label={`Give ${p.name}'s uncalled leads to`}>
                                        <option value="" disabled>Give to…</option>
                                        {people.filter(x => x.uid !== p.uid).map(x => <option key={x.uid} value={x.uid}>{ic(x.name)}</option>)}
                                    </select>
                                ) : (
                                    <button type="button" className="jb-act jb-act-line" style={{ padding: '5px 9px', fontSize: 12 }} onClick={() => setGiveFrom(p.uid)}>Give uncalled to…</button>
                                )}
                                <button type="button" className="jb-act jb-act-line" style={{ padding: '5px 9px', fontSize: 12 }} onClick={() => takeBack(p)}>Take back uncalled</button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </Card>
        </div>
    );
};

/* ---------------- Calls today ---------------- */
const DAYS = [{ value: 'TODAY', label: 'Today' }, { value: 'YESTERDAY', label: 'Yesterday' }, { value: 'WEEK', label: 'Last 7 days' }, { value: 'MONTH', label: '30 days' }];
const TEAMS = [{ value: 'TELE', label: '🎧 Telecallers' }, { value: 'COUNSELLOR', label: '🧑‍🏫 Counsellors' }, { value: 'STAFF', label: '⏰ Recovery & others' }, { value: 'ALL', label: 'Everyone' }];
const TEAM_SUB = { TELE: 'All telecallers', COUNSELLOR: 'All counsellors', STAFF: 'Recovery, front desk, BDE, managers', ALL: 'Everyone' };
const isHot = (stage) => STAGE[stage]?.hot;
const CallsToday = ({ centre, people, staff, user, team, setTeam }) => {
    const [calls, setCalls] = useState(null);
    const [range, setRange] = useState('TODAY');
    const [who, setWho] = useState('');
    const [recOnly, setRecOnly] = useState(false);
    const [missedOnly, setMissedOnly] = useState(false);
    const [check, setCheck] = useState(''); // caller being checked one by one
    const today = useToday();
    const since = useMemo(() => today - ({ TODAY: 0, YESTERDAY: 1, WEEK: 6, MONTH: 29 }[range]) * 864e5, [range, today]);
    const until = range === 'YESTERDAY' ? today : Infinity;
    useEffect(() => { setCalls(null); return subscribeCalls(centre, since, setCalls); }, [centre, since]);
    const v = useMemo(() => {
        const inTeam = (c) => team === 'ALL' || teamOfCall(c, staff) === team;
        const list = (calls || []).filter(c => inTeam(c) && (toMs(c.startedAt) || 0) < until).slice().sort((a, b) => (toMs(b.startedAt) || 0) - (toMs(a.startedAt) || 0));
        // Everyone in the team shows, even with no calls yet, so a caller who
        // has not started stands out (counsellors too, Aditya 17 Dec 2026).
        const rows = groupByCaller(list, { people, staff, team }).map(g => {
            const t = callTotals(g.list, isHot), w = workTime(g.list);
            return [g.uid, { name: g.name, ...t, work: w.active, breaks: w.breaks, first: w.first, last: w.last }];
        }).sort((a, b) => (a[0] === OFF) - (b[0] === OFF) || b[1].n - a[1].n);
        const hours = Array.from({ length: 13 }, (_, i) => ({ h: 8 + i, n: list.filter(c => new Date(toMs(c.startedAt)).getHours() === 8 + i).length }));
        const shown = list.filter(c => (!who || c.byUid === who) && (!recOnly || c.recordingPath) && (!missedOnly || isMissed(c)));
        return { list, shown, rows, hours, ...callTotals(list, isHot) };
    }, [calls, people, staff, until, who, recOnly, missedOnly, team]);
    if (calls === null) return <div className="jb-sk h-[360px] rounded-3xl" />;
    const peak = Math.max(1, ...v.hours.map(h => h.n));
    return (
        <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
                <Seg label="Team" value={team} onChange={(t) => { setTeam(t); setWho(''); setCheck(''); }} options={TEAMS} />
                <Seg size="sm" label="Days" value={range} onChange={setRange} options={DAYS} />
            </div>
            <div className="jb-grid4">
                <Tile tone="blue" emoji="📞" title={range === 'TODAY' ? 'Calls today' : `Calls · ${DAYS.find(d => d.value === range)?.label}`} value={<Count value={v.n} />} sub={TEAM_SUB[team]} />
                <Tile tone="sage" emoji="✅" title="Connected" value={<Count value={v.conn} />} sub={v.n ? `${Math.round((v.conn / v.n) * 100)}% of calls` : 'No calls yet'} delay={60} />
                <Tile tone="butter" emoji="⏱️" title="Talk time" value={hms(v.talk)} sub={`🎙️ ${v.recorded} call${v.recorded === 1 ? '' : 's'} recorded`} delay={120} />
                <Tile tone="coral" emoji="🔥" title="Interested" value={<Count value={v.interested} />} sub="Interested or visit booked or done" delay={180} />
            </div>
            <div className="jb-grid21">
                <Card title="Leaderboard" sub="Tap a name to check that person one by one. Working time = calls with gaps under 15 min">
                    {v.rows.length === 0 ? <Empty emoji="🎧">No calls yet.</Empty> : (
                        <div className="overflow-x-auto -mx-1 px-1">
                        <table className="w-full text-[13px]" style={{ minWidth: 680 }}>
                            <thead><tr className="text-left" style={{ color: 'var(--muted)' }}>{['#', team === 'TELE' ? 'Telecaller' : 'Caller', 'Calls', 'Connected', 'Talk', 'Working', 'Breaks', 'Interested', 'First – last call'].map(h => <th key={h} className="font-semibold py-1.5">{ic(h)}</th>)}</tr></thead>
                            <tbody>{v.rows.map(([uid, r], i) => (
                                <tr key={uid} style={{ borderTop: '1px solid var(--line)' }}>
                                    <td className="py-2">{ic(i === 0 && r.n ? '🏆' : i + 1)}</td><td className="font-bold"><button type="button" className="hover:underline text-left font-bold" disabled={uid === OFF} onClick={() => setCheck(uid)} aria-pressed={check === uid}>{ic(r.name)} ›</button></td>
                                    <td className="tabular-nums font-bold">{ic(r.n)}</td><td className="tabular-nums">{ic(r.conn)}</td><td className="tabular-nums">{hms(r.talk)}</td><td className="tabular-nums">{talkLabel(r.work)}</td><td className="tabular-nums" style={{ color: r.breaks > 3600 ? 'var(--late)' : 'inherit' }}>{talkLabel(r.breaks)}</td><td className="tabular-nums">{ic(r.interested)}</td>
                                    <td style={{ color: 'var(--muted)' }}>{ic(r.first ? `${timeLabel(r.first)} – ${timeLabel(r.last)}` : 'Not started')}</td>
                                </tr>))}</tbody>
                        </table>
                        </div>
                    )}
                </Card>
                <Card title="Calls by hour" sub="8 AM to 8 PM">
                    <div className="flex items-end gap-1.5 h-[140px]">
                        {v.hours.map(h => (
                            <div key={h.h} className="flex-1 flex flex-col items-center gap-1">
                                <span className="text-[10.5px] tabular-nums" style={{ color: 'var(--muted)' }}>{ic(h.n || '')}</span>
                                <div className="w-full rounded-md jb-grow" style={{ height: `${(h.n / peak) * 100}px`, minHeight: 3, background: h.n ? 'var(--ok)' : 'var(--track)' }} />
                                <span className="text-[10px]" style={{ color: 'var(--muted)' }}>{ic(h.h > 12 ? h.h - 12 : h.h)}</span>
                            </div>
                        ))}
                    </div>
                </Card>
            </div>
            {check && (() => {
                const ids = v.rows.map(([uid]) => uid).filter(uid => uid !== OFF);
                const i = Math.max(0, ids.indexOf(check));
                const p = people.find(x => x.uid === check) || { uid: check, name: v.rows[i]?.[1]?.name || 'Caller', role: staff[check]?.role || 'TELECALLER' };
                const go = (d) => setCheck(ids[(i + d + ids.length) % ids.length]);
                return <CallerCheck key={check} person={p} calls={v.list} multiDay={range !== 'TODAY'} user={user} pos={`${i + 1} of ${ids.length}`}
                    onPrev={() => go(-1)} onNext={() => go(1)} onClose={() => setCheck('')} />;
            })()}
            <Card title="Calls and recordings" sub="Tap play to listen"
                right={<div className="flex flex-wrap items-center gap-2">
                    <select value={who} onChange={e => setWho(e.target.value)} className="jb-act jb-act-line" aria-label="Caller">
                        <option value="">{ic(TEAM_SUB[team])}</option>
                        {v.rows.map(([uid, r]) => <option key={uid} value={uid}>{ic(r.name)}</option>)}
                    </select>
                    <button type="button" aria-pressed={recOnly} onClick={() => setRecOnly(x => !x)} className={`jb-act ${recOnly ? 'jb-act-ink' : 'jb-act-line'}`}><Ico e="🎙️" /> Recorded only</button>
                    <button type="button" aria-pressed={missedOnly} onClick={() => setMissedOnly(x => !x)} className={`jb-act ${missedOnly ? 'jb-act-ink' : 'jb-act-line'}`}><Ico e="📵" /> Missed calls</button>
                </div>}>
                {v.shown.length === 0 ? <Empty emoji="☕">{ic(missedOnly ? 'No missed calls from parents in this time.' : recOnly ? 'No recorded calls here yet.' : 'No calls for this choice.')}</Empty> : (
                    <div className="space-y-1.5">
                        {v.shown.slice(0, 80).map(c => (
                            <div key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-3 py-2" style={{ background: 'var(--cream)' }}>
                                <span className="text-[12px] tabular-nums min-w-16" style={{ color: 'var(--muted)' }}>{ic(range === 'TODAY' ? '' : `${dateLabel(toMs(c.startedAt))} `)}{timeLabel(toMs(c.startedAt))}</span>
                                <b className="text-[13px]">{ic(c.studentName)}</b>
                                <span className="text-[12px]">{ic(resultOf(c).e)} {ic(resultOf(c).label)}</span>
                                <span className="jb-tag jb-tag-soft">{ic(STAGE[c.stage]?.label)}</span>
                                {c.note && <span className="text-[12px] truncate max-w-[340px]" style={{ color: 'var(--sub)' }}>“{ic(c.note)}”</span>}
                                <span className="ml-auto text-[12px]" style={{ color: 'var(--muted)' }}>{ic(c.by)} · {ic(hms(c.talkSeconds))}</span>
                                {c.recordingPath ? <RecordingPlayer path={c.recordingPath} compact /> : c.result === 'CONNECTED' ? <span className="text-[11.5px] px-2 py-0.5 rounded-full" style={{ background: 'var(--cream2)', color: 'var(--muted)' }}><Ico e="🎙️" /> no recording</span> : null}
                            </div>
                        ))}
                    </div>
                )}
            </Card>
        </div>
    );
};

/* ---------------- Page ---------------- */
// Director: remove a wrong upload (its leads and the campaign made from it).
const UndoUpload = ({ u }) => {
    const toast = useToast();
    const [ask, setAsk] = useState(false);
    const [busy, setBusy] = useState('');
    const go = async () => {
        setBusy('Removing…');
        try {
            const r = await deleteUpload(u, (n, t) => setBusy(`Removing ${n} of ${t}…`));
            toast?.('🗑️', `Removed ${r.deleted} leads${r.campaignsDeleted ? ' and the campaign' : ''}${r.kept ? `. ${r.kept} already on the Admissions board were kept` : ''}`);
        } catch (e) { console.error(e); toast?.('⚠️', 'Could not remove the upload'); }
        setBusy(''); setAsk(false);
    };
    if (busy) return <span className="ml-2 text-[12px] font-semibold">{ic(busy)}</span>;
    if (!ask) return <button type="button" className="jb-act jb-act-line ml-2" style={{ padding: '5px 9px', fontSize: 12 }} onClick={() => setAsk(true)}>Remove</button>;
    return (
        <span className="ml-2 inline-flex items-center gap-1.5 text-[12px]">
            <span>{ic(`Remove ${u.saved ?? 0} leads?`)}</span>
            <button type="button" className="jb-act jb-act-ink" style={{ padding: '5px 9px', fontSize: 12, background: 'var(--late, #B4442A)' }} onClick={go}>Yes, remove</button>
            <button type="button" className="jb-act jb-act-line" style={{ padding: '5px 9px', fontSize: 12 }} onClick={() => setAsk(false)}>Cancel</button>
        </span>
    );
};

const TeleHome = ({ userProfile }) => {
    const role = normaliseRole(userProfile?.role);
    const isDir = role === 'DIRECTOR';
    // Opens on the TeleCRM-style Overview (Aditya, 21 Dec 2026).
    // ?phone=… comes from the search box at the top: that lead, in Leads.
    const [params] = useSearchParams();
    const findPhone = params.get('phone') || '';
    const [tab, setTab] = useState(findPhone ? 'LEADS' : 'OVERVIEW');
    useEffect(() => { if (findPhone) setTab('LEADS'); }, [findPhone]);
    const [centre, setCentre] = useState(isDir ? 'UN_COLLEGE' : (String(userProfile?.centerId || '').trim().toUpperCase() || 'UN_COLLEGE'));
    const [uploads, setUploads] = useState([]);
    const [uploadId, setUploadId] = useState(null);
    const [people, setPeople] = useState([]);
    const [staff, setStaff] = useState({}); // every login, on or off
    const [team, setTeam] = useState('TELE'); // same choice in Overview and Calls, so both show the same numbers
    useEffect(() => subscribeUploads(centre, setUploads), [centre]);
    const [campaigns, setCampaigns] = useState([]);
    useEffect(() => subscribeCampaigns(centre, setCampaigns), [centre]);
    useEffect(() => subscribeTelecallers(centre, (list, all) => { setPeople(list); setStaff(all); }), [centre]);

    return (
        <div className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="jb-h text-[26px]">Telecalling</h1>
                    <p className="jb-sub text-[14px]">Overview, leads, campaigns, uploads and calls.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                    {isDir && <Seg size="sm" label="Centre" options={CENTRES.filter(c => c.value !== 'ALL')} value={centre} onChange={setCentre} />}
                    <Seg size="sm" label="View" value={tab} onChange={setTab} pillBg="var(--ink)" onInk="var(--on-ink)"
                        options={[{ value: 'OVERVIEW', label: '📊 Overview' }, { value: 'LEADS', label: '📋 Leads' }, { value: 'VISITS', label: '🏫 Visits' }, { value: 'CAMPAIGNS', label: '📣 Campaigns' }, { value: 'UPLOAD', label: '📥 Upload' }, { value: 'ALLOCATE', label: '🎧 Allocate' }, { value: 'CALLS', label: '📞 Calls & recordings' }, { value: 'RULES', label: '⚙️ Automatic rules' }, { value: 'OPTIONS', label: '🏷️ Stages & ratings' }]} />
                </div>
            </div>

            {tab === 'OPTIONS' && <LeadOptionsEditor user={userProfile} />}
            {tab === 'RULES' && (
                <Card title="Automatic rules" sub="These run on every call so no lead is missed">
                    <ul className="flex flex-col gap-2">
                        {AUTO_RULES.map(([e, when, then]) => (
                            <li key={when} className="flex items-start gap-3 rounded-2xl px-3.5 py-3" style={{ background: 'var(--cream)' }}>
                                <span aria-hidden="true" className="text-[18px] mt-0.5"><Ico e={e} /></span>
                                <span><b className="block text-[14px]">{ic(`When: ${when}`)}</b><span className="text-[13.5px]">{ic(`Then: ${then}`)}</span></span>
                            </li>
                        ))}
                    </ul>
                </Card>
            )}
            {tab === 'OVERVIEW' && <Overview centre={centre} people={people} staff={staff} user={userProfile} team={team} setTeam={setTeam} onOpenLeads={() => setTab('LEADS')} />}
            {tab === 'VISITS' && <VisitBoard centre={centre} user={userProfile} />}
            {tab === 'LEADS' && <TeleLeads key={findPhone} find={findPhone} centre={centre} user={userProfile} people={people} campaigns={campaigns} />}
            {tab === 'CAMPAIGNS' && <Campaigns centre={centre} user={userProfile} people={people} uploads={uploads} />}
            {tab === 'UPLOAD' && (
                <>
                    <Upload centre={centre} user={userProfile} campaigns={campaigns} people={people} onDone={(id, cid, waiting) => { setUploadId(id); setTab(waiting > 0 || !cid ? 'ALLOCATE' : 'CAMPAIGNS'); }} />
                    <HistoryImport centre={centre} />
                    <Card title="Upload history" sub={`${uploads.length} files for ${CENTRE_NAME[centre]}`}>
                        {uploads.length === 0 ? <Empty emoji="🗂️">No uploads yet.</Empty> : (
                            <table className="w-full text-[13px] block sm:table overflow-x-auto">
                                <thead><tr className="text-left" style={{ color: 'var(--muted)' }}>{['Upload', 'Leads', 'Skipped', 'By', 'When', ''].map(h => <th key={h} className="font-semibold py-1.5">{ic(h)}</th>)}</tr></thead>
                                <tbody>{uploads.map(u => (
                                    <tr key={u.id} style={{ borderTop: '1px solid var(--line)' }}>
                                        <td className="py-2"><b>{ic(u.name)}</b><span className="block text-[11.5px]" style={{ color: 'var(--muted)' }}>{ic(u.fileName)}</span></td>
                                        <td className="tabular-nums font-bold">{ic(u.saved ?? 0)}{ic(u.status === 'SAVING' ? ' …' : '')}</td>
                                        <td className="tabular-nums" style={{ color: 'var(--muted)' }}>{(u.duplicates || 0) + (u.invalid || 0)}</td>
                                        <td>{ic(u.by)}</td>
                                        <td style={{ color: 'var(--muted)' }}>{ic(toMs(u.createdAt) ? `${dateLabel(toMs(u.createdAt))} · ${ago(toMs(u.createdAt))}` : 'now')}</td>
                                        <td className="whitespace-nowrap"><button type="button" className="jb-act jb-act-line" style={{ padding: '5px 9px', fontSize: 12 }} onClick={() => { setUploadId(u.id); setTab('ALLOCATE'); }}>Allocate ›</button>
                                            {role === 'DIRECTOR' && <UndoUpload u={u} />}</td>
                                    </tr>))}</tbody>
                            </table>
                        )}
                    </Card>
                </>
            )}
            {tab === 'ALLOCATE' && <Allocate centre={centre} user={userProfile} uploads={uploads} uploadId={uploadId} setUploadId={setUploadId} people={people} campaigns={campaigns} />}
            {tab === 'CALLS' && <CallsToday centre={centre} people={people} staff={staff} user={userProfile} team={team} setTeam={setTeam} />}
        </div>
    );
};

export default TeleHome;
