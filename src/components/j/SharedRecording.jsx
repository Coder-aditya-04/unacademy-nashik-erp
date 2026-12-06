// Android app: a call recording shared into KAP ERP from the phone's own
// Phone app (Share › KAP ERP). Phones like Motorola and Pixel keep their
// recordings inside the Phone app, so this is how they reach the ERP. The
// person picks which of their recent calls it belongs to.
import React, { useEffect, useState } from 'react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../../firebase';
import { Layer } from './index';
import { useToast } from './context';
import { attachSharedRecording, onSharedRecording } from '../../services/phone';
import { Ico, ic } from '../Ico';

const msOf = (v) => (v?.toMillis ? v.toMillis() : v?.seconds ? v.seconds * 1000 : Number(v) || 0);
const talk = (s) => { s = Math.round(Number(s) || 0); return s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`; };
const when = (ms) => new Date(ms).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

const SharedRecording = ({ userProfile }) => {
    const toast = useToast();
    const uid = userProfile?.uid;
    const [shared, setShared] = useState(null);
    const [calls, setCalls] = useState(null);
    const [busy, setBusy] = useState('');

    useEffect(() => (uid ? onSharedRecording(setShared) : undefined), [uid]);
    useEffect(() => {
        if (!shared || !uid) return;
        setCalls(null);
        getDocs(query(collection(db, 'calls'), where('byUid', '==', uid)))
            .then(snap => {
                const since = Date.now() - 3 * 86400000;
                setCalls(snap.docs.map(d => ({ id: d.id, ...d.data() })).map(c => ({ ...c, ms: msOf(c.startedAt) || msOf(c.createdAt) }))
                    .filter(c => c.ms >= since).sort((a, b) => b.ms - a.ms).slice(0, 15));
            })
            .catch(e => { console.error(e); setCalls([]); });
    }, [shared, uid]);

    if (!shared) return null;
    const close = () => { setShared(null); setCalls(null); };
    const pick = async (c) => {
        setBusy(c.id);
        try { await attachSharedRecording({ callId: c.id, uid, shared }); toast?.('🎙️', `Recording saved on the call with ${c.studentName || c.phone}`); close(); }
        catch (e) { console.error(e); toast?.('⚠️', 'Could not save the recording. Check the internet and try again.'); }
        setBusy('');
    };
    return (
        <Layer>
            <div className="fixed inset-0 z-[70] bg-black/30" onClick={close} aria-hidden="true" />
            <div role="dialog" aria-modal="true" aria-label="Which call is this recording?" className="fixed z-[71] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100%-32px)] max-w-[460px] max-h-[80dvh] flex flex-col rounded-[24px] p-5 shell-fade"
                style={{ background: 'var(--panel)', color: 'var(--ink)', boxShadow: 'var(--card-sh)' }}>
                <h3 className="jb-h text-[20px]"><Ico e="🎙️" /> Which call is this?</h3>
                <p className="text-[13px] mt-0.5 break-all" style={{ color: 'var(--muted)' }}>{ic(shared.name)}</p>
                <div className="mt-3 flex-1 min-h-0 overflow-y-auto flex flex-col gap-2">
                    {calls === null && <div className="jb-sk h-[120px] rounded-2xl" />}
                    {calls?.length === 0 && <p className="text-[13.5px] py-4 text-center" style={{ color: 'var(--muted)' }}>No calls from you in the last 3 days. Call from the ERP app first, then share the recording.</p>}
                    {calls?.map(c => (
                        <button key={c.id} type="button" disabled={!!busy} onClick={() => pick(c)} className="text-left rounded-2xl px-3.5 py-2.5 jb-lift"
                            style={{ background: c.recordingPath ? 'var(--cream2)' : 'var(--t-sage)' }}>
                            <b className="text-[14px] block truncate">{ic(c.studentName || c.phone)}</b>
                            <span className="text-[12.5px]" style={{ color: 'var(--muted)' }}>
                                {when(c.ms)} · {ic(c.talkSeconds > 0 ? talk(c.talkSeconds) : 'talk time not read')}{ic(c.recordingPath ? ' · has a recording (replace)' : '')}
                            </span>
                            {busy === c.id && <span className="text-[12.5px] font-bold block">Saving…</span>}
                        </button>
                    ))}
                </div>
                <button type="button" className="jb-act jb-act-line mt-3 self-end" onClick={close}>Cancel</button>
            </div>
        </Layer>
    );
};

export default SharedRecording;
