// Play a telecaller's call recording, or attach it by hand when the app
// could not find the phone recorder's file. Used on the calling queue,
// Telecalling › Calls and the lead timeline.
import React, { useRef, useState } from 'react';
import { recordingUrl, attachRecordingFile, inApp, uploadRecording } from '../../services/phone';
import { useToast } from './context';
import { Ico, ic } from '../Ico';

export const RecordingPlayer = ({ path, compact = false }) => {
    const [url, setUrl] = useState(null);
    const [state, setState] = useState('idle'); // idle | loading | error
    if (!path) return null;
    const load = async () => {
        setState('loading');
        try { setUrl(await recordingUrl(path)); setState('idle'); }
        catch (e) { console.error('recording', e); setState('error'); }
    };
    if (url) return <audio controls autoPlay src={url} className={compact ? 'h-9 w-full max-w-[260px]' : 'h-10 w-full max-w-[320px]'} aria-label="Call recording" />;
    return (
        <button type="button" onClick={load} disabled={state === 'loading'} className="jb-act !py-1.5 !px-3 text-[12.5px]"
            style={{ background: state === 'error' ? 'var(--t-coral)' : 'var(--t-sage)', color: 'var(--ink)' }}>
            {ic(state === 'loading' ? 'Loading…' : state === 'error' ? '⚠️ Can’t play (no access)' : '▶ Play recording')}
        </button>
    );
};

// Recording state of one call: play it, or (for the caller) attach the file.
export const CallRecording = ({ call, user, compact = false }) => {
    const toast = useToast();
    const fileRef = useRef(null);
    const [busy, setBusy] = useState(false);
    const [path, setPath] = useState(call?.recordingPath || null);
    const current = call?.recordingPath || path;
    if (current) return <RecordingPlayer path={current} compact={compact} />;
    const mine = user?.uid && call?.byUid === user.uid;
    if (!mine) return <span className="text-[11.5px] font-bold px-2 py-1 rounded-full" style={{ background: 'var(--cream2)', color: 'var(--muted)' }}><Ico e="🎙️" /> No recording yet{ic(call?.by ? ` · ${call.by} can add it` : '')}</span>;
    const pick = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setBusy(true);
        try { setPath(await attachRecordingFile({ callId: call.id, uid: user.uid, file })); toast?.('🎙️', 'Recording attached'); }
        catch (err) { console.error(err); toast?.('⚠️', err.message || 'Could not attach the recording'); }
        setBusy(false);
        if (fileRef.current) fileRef.current.value = '';
    };
    return (
        <div className="flex flex-col gap-1">
            <span className="text-[11.5px] font-bold" style={{ color: 'var(--late)' }}><Ico e="🎙️" /> No recording yet</span>
            {inApp() && <span className="text-[11.5px]" style={{ color: 'var(--muted)' }}>Phone app › Recents › this call › Share the recording › KAP ERP</span>}
            {inApp() && <button type="button" disabled={busy} className="jb-act jb-act-soft !py-1.5 !px-3 text-[12.5px] self-start" onClick={async () => {
                setBusy(true);
                try {
                    const at = call.startedAt?.toMillis ? call.startedAt.toMillis() : call.startedAt?.seconds ? call.startedAt.seconds * 1000 : Number(call.startedAt) || Date.now();
                    const u = await uploadRecording({ callId: call.id, number: call.phone, since: at, uid: user.uid, talkSeconds: call.talkSeconds || 0, quick: true });
                    if (u.uploaded) { setPath(u.path); toast?.('🎙️', 'Recording found and saved'); }
                    else toast?.('🎙️', 'Not found. Choose the folder where this phone saves call recordings (My profile › Call recordings), then try again.');
                } catch (err) { console.error(err); toast?.('⚠️', err.message || 'Could not look for the recording'); }
                setBusy(false);
            }}><Ico e="🔄" /> Find it on this phone</button>}
            <label className="jb-act jb-act-line !py-1.5 !px-3 text-[12.5px] cursor-pointer self-start">
                {ic(busy ? 'Uploading…' : '📎 Attach recording file')}
                <input ref={fileRef} type="file" accept="audio/*,.m4a,.mp3,.amr,.aac,.wav,.ogg,.opus,.3gp,.awb" className="sr-only" onChange={pick} disabled={busy} />
            </label>
        </div>
    );
};
