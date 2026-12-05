// Profile (Android app only): shows what the app can see of the phone's call
// recordings, so a phone whose recordings don't reach the ERP can be fixed.
import React, { useEffect, useState } from 'react';
import { ensurePermissions, inApp, pickRecordingsFolder, recordingsFolder, scanRecordings } from '../../services/phone';
import { FolderTips } from './AllFilesPrompt';
import { Ico, ic } from '../Ico';

const Row = ({ k, v, bad }) => (
    <div className="flex justify-between gap-3 py-1.5 text-[13.5px]" style={{ borderTop: '1px solid var(--line)' }}>
        <span style={{ color: 'var(--muted)' }}>{ic(k)}</span><b className="text-right break-all" style={{ color: bad ? 'var(--late)' : 'var(--ink)' }}>{ic(v)}</b>
    </div>
);

const RecordingCheck = () => {
    const [r, setR] = useState(null);
    const [busy, setBusy] = useState(false);
    const [folder, setFolder] = useState(null);
    useEffect(() => { if (inApp()) recordingsFolder().then(setFolder); }, []);
    if (!inApp()) return null;
    const choose = async () => {
        const x = await pickRecordingsFolder().catch(() => null);
        if (x?.picked) setFolder({ set: true, path: x.path, audioFiles: x.audioFiles });
    };
    const run = async () => {
        setBusy(true);
        try { await ensurePermissions().catch(() => {}); setR(await scanRecordings()); }
        catch (e) { setR({ error: e.message || String(e) }); }
        setBusy(false);
    };
    const googlePhone = /com\.google\.android\.dialer/.test(r?.dialer || '');
    return (
        <section className="jb-card jb-rise" style={{ padding: 20 }}>
            <h2 className="jb-h text-[18px] leading-tight"><Ico e="🎙️" /> Call recordings</h2>
            <div className="rounded-2xl p-3 mt-2" style={{ background: folder?.set ? 'var(--t-sage)' : 'var(--t-butter)' }}>
                <p className="text-[12.5px] font-bold">RECORDINGS FOLDER</p>
                <p className="text-[14px] font-bold break-all">{ic(folder?.set ? folder.path : 'Not chosen yet')}</p>
                {folder?.set && folder.audioFiles != null && <p className="text-[12.5px]">{ic(folder.audioFiles)} recordings seen in it</p>}
                {!folder?.set && folder?.suggest && <p className="text-[12.5px]">Usually <b>{ic(folder.suggest)}</b> on this phone</p>}
                <button type="button" className="jb-act jb-act-ink mt-2" onClick={choose}>{ic(folder?.set ? 'Change folder' : 'Choose folder')}</button>
                <FolderTips />
            </div>
            <p className="jb-sub text-[13px] mt-0.5">Make one call from the ERP, end it, then press Check. Send a screenshot of this card if recordings don’t show.</p>
            <button type="button" className="jb-act jb-act-ink mt-3" disabled={busy} onClick={run}>{ic(busy ? 'Checking…' : 'Check this phone')}</button>
            {r?.error && <p className="text-[13px] mt-3" style={{ color: 'var(--late)' }}>{ic(r.error)}</p>}
            {r && !r.error && (
                <div className="mt-3">
                    <Row k="Phone" v={`${r.model} · Android ${r.android}`} />
                    <Row k="Phone app" v={r.dialer || 'unknown'} />
                    <Row k="Call log allowed" v={r.callLog ? 'Yes' : 'No'} bad={!r.callLog} />
                    <Row k="Audio files allowed" v={r.audio ? 'Yes' : 'No'} bad={!r.audio} />
                    <Row k="Recordings folder" v={r.folder || 'Not chosen'} bad={!r.folder} />
                    {r.folder && <Row k="Recordings in that folder" v={`${r.folderAudio || 0}${r.folderNewest ? ` · newest from last 3 days: ${r.folderNewest}` : ''}`} bad={!r.folderAudio} />}
                    <Row k="All files access" v={r.allFiles ? 'Yes' : 'No (not needed with a folder)'} />
                    {r.newestRecording && <Row k="Newest recording found" v={r.newestRecording} />}
                    <Row k="Recorder folders found" v={(r.folders || []).length ? r.folders.join(', ') : 'None'} bad={!(r.folders || []).length} />
                    <p className="text-[12.5px] font-bold mt-2">Audio files from the last 3 days</p>
                    {(r.media || []).length === 0 ? <p className="text-[12.5px]" style={{ color: 'var(--late)' }}>None seen{ic(r.mediaError ? ` (${r.mediaError})` : '')}</p>
                        : r.media.map((m, i) => <p key={i} className="text-[12px] break-all" style={{ color: 'var(--muted)' }}>{ic(m)}</p>)}
                    {googlePhone && <p className="text-[13px] mt-3 rounded-2xl p-3" style={{ background: 'var(--t-butter)' }}>This phone uses the Google Phone app, which keeps recordings to itself. After a call, open it in Phone › Recents, press Share on the recording and pick KAP ERP.</p>}
                </div>
            )}
        </section>
    );
};

export default RecordingCheck;
