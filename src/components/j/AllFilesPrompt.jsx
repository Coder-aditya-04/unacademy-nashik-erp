// Android app: asks once for the folder where the phone saves call
// recordings (like TeleCRM's setting). The phone's folder picker gives KAP ERP
// a lasting read permission for that folder only, which the Play Store allows.
// Shows again on each app start until a folder is chosen.
import React, { useEffect, useState } from 'react';
import { App } from '@capacitor/app';
import { Layer } from './index';
import { useToast } from './context';
import { FOLDER_TIPS, inApp, pickRecordingsFolder, recordingsFolder } from '../../services/phone';
import { ic } from '../Ico';

export const FolderTips = () => (
    <ul className="text-[12.5px] mt-2 space-y-1">
        {FOLDER_TIPS.map(([brand, where]) => <li key={brand}><b>{ic(brand)}:</b> <span style={{ color: 'var(--muted)' }}>{ic(where)}</span></li>)}
    </ul>
);

const AllFilesPrompt = ({ userProfile }) => {
    const toast = useToast();
    const [show, setShow] = useState(false);
    const [later, setLater] = useState(false);
    const [suggest, setSuggest] = useState('');
    const uid = userProfile?.uid;
    useEffect(() => {
        if (!uid || !inApp()) return undefined;
        const check = () => recordingsFolder().then(r => { setShow(!r?.set); setSuggest(r?.suggest || ''); });
        check();
        const h = App.addListener('appStateChange', ({ isActive }) => { if (isActive) check(); });
        return () => { Promise.resolve(h).then(x => x?.remove?.()); };
    }, [uid]);
    if (!show || later) return null;
    const pick = async () => {
        const r = await pickRecordingsFolder().catch(e => ({ picked: false, error: e.message }));
        if (r?.picked) { setShow(false); toast?.('🎙️', `Recordings folder set: ${r.path} (${r.audioFiles || 0} recordings seen)`); }
        else if (r?.error) toast?.('⚠️', r.error);
    };
    return (
        <Layer>
            <div className="fixed inset-0 z-[70] bg-black/30" aria-hidden="true" />
            <div role="dialog" aria-modal="true" aria-label="Choose the call recordings folder" className="fixed z-[71] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100%-32px)] max-w-[420px] max-h-[86dvh] overflow-y-auto rounded-[24px] p-6 shell-fade"
                style={{ background: 'var(--panel)', color: 'var(--ink)', boxShadow: 'var(--card-sh)' }}>
                <h3 className="jb-h text-[20px]">Choose your call recordings folder</h3>
                <p className="text-[13.5px] mt-1.5" style={{ color: 'var(--muted)' }}>
                    So every call's recording reaches KAP ERP, pick the folder where this phone saves call recordings, then press <b>Use this folder</b> and <b>Allow</b>.
                    {suggest ? <> On this phone it is usually <b>{ic(suggest)}</b>.</> : null}
                </p>
                <FolderTips />
                <div className="flex gap-2 mt-4">
                    <button type="button" className="jb-act jb-act-ink flex-1 justify-center" onClick={pick}>Choose folder</button>
                    <button type="button" className="jb-act jb-act-line" onClick={() => setLater(true)}>Later</button>
                </div>
            </div>
        </Layer>
    );
};

export default AllFilesPrompt;
