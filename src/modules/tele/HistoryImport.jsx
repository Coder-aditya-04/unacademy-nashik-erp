// Old call history from TeleCRM (6 Dec 2026): the Director or Manager loads
// TeleCRM's call history file once, after the leads themselves. Each lead
// then shows its past calls, stage changes and follow-up tasks.
import React, { useState } from 'react';
import { Card } from '../../components/j';
import { useToast } from '../../components/j/context';
import { Ico, ic } from '../../components/Ico';
import { parseCsv, parseCallHistory } from './sheet';
import { importCallHistory } from '../../services/teleService';
import { CENTRE_NAME } from '../j/data';

const HistoryImport = ({ centre }) => {
    const toast = useToast();
    const [file, setFile] = useState(null);
    const [parsed, setParsed] = useState(null);
    const [busy, setBusy] = useState('');
    const [done, setDone] = useState(null);
    const read = async (f) => {
        setFile(f); setDone(null); setParsed(null);
        try {
            const rows = parseCsv(await f.text()).filter(r => r.some(c => String(c).trim()));
            setParsed(parseCallHistory(rows));
        } catch (e) { console.error(e); toast('⚠️', 'Could not read that file. Use the .csv call history from TeleCRM.'); }
    };
    const save = async () => {
        setBusy('Saving…');
        try {
            const r = await importCallHistory(parsed.byLead, centre, (n, t) => setBusy(`Saving ${n} of ${t} leads…`));
            setDone(r); toast('✅', `${r.events} past events added to ${r.leads} leads`);
        } catch (e) { console.error(e); toast('⚠️', 'Could not save. Only the Director or Manager can do this.'); }
        setBusy('');
    };
    return (
        <Card title="Old call history and remarks from TeleCRM" sub={`Upload the leads first, then the call history file and/or the remarks file. Past calls, remarks, stage changes and follow-up tasks are added to each ${CENTRE_NAME[centre] || ''} lead, matched by TeleCRM lead id or phone. Loading it twice adds nothing twice.`}>
            <div className="flex flex-wrap items-center gap-3">
                <label className="jb-act jb-act-line cursor-pointer">
                    <input type="file" accept=".csv" className="hidden" aria-label="Call history file" onChange={e => e.target.files?.[0] && read(e.target.files[0])} />
                    <Ico e="📂" /> {ic(file ? file.name : 'Choose the call history or remarks .csv')}
                </label>
                {parsed && <span className="text-[13px]">{ic(`${parsed.events.toLocaleString('en-IN')} events for ${parsed.byLead.size.toLocaleString('en-IN')} leads · ${parsed.skipped} rows skipped (field changes, empty notes)`)}</span>}
                {parsed && parsed.events > 0 && !done && <button type="button" className="jb-act jb-act-ink" disabled={!!busy} onClick={save}>{ic(busy || 'Add to the leads')}</button>}
            </div>
            {done && (
                <p className="text-[13px] mt-3 rounded-xl px-3 py-2" style={{ background: 'var(--okbg)' }}>
                    <Ico e="✅" /> {ic(`${done.events} events added to ${done.leads} leads.${done.missing ? ` ${done.missing} events had no matching lead at this centre (upload those leads first, or pick the other centre).` : ''}`)}
                </p>
            )}
        </Card>
    );
};
export default HistoryImport;
