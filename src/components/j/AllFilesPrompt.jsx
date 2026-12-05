// Android app: asks once for "All files access", which the app needs to pick
// up the phone recorder's call recordings on Android 11+ (TeleCRM asks for
// the same). Shows again on each app start until it is turned on.
import React, { useEffect, useState } from 'react';
import { App } from '@capacitor/app';
import { Layer } from './index';
import { allFilesAccess, inApp, openAllFilesSettings } from '../../services/phone';
import { Ico } from '../Ico';

const AllFilesPrompt = ({ userProfile }) => {
    const [show, setShow] = useState(false);
    const uid = userProfile?.uid;
    useEffect(() => {
        if (!uid || !inApp()) return undefined;
        const check = () => allFilesAccess().then(r => setShow(!!r?.needed && !r?.granted));
        check();
        const h = App.addListener('appStateChange', ({ isActive }) => { if (isActive) check(); });
        return () => { Promise.resolve(h).then(x => x?.remove?.()); };
    }, [uid]);
    if (!show) return null;
    return (
        <Layer>
            <div className="fixed inset-0 z-[70] bg-black/30" aria-hidden="true" />
            <div role="dialog" aria-modal="true" aria-label="Allow call recordings" className="fixed z-[71] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100%-32px)] max-w-[420px] rounded-[24px] p-6 shell-fade"
                style={{ background: 'var(--panel)', color: 'var(--ink)', boxShadow: 'var(--card-sh)' }}>
                <p className="text-[30px]" aria-hidden="true"><Ico e="🎙️" /></p>
                <h3 className="jb-h text-[20px] mt-1">Turn on call recordings</h3>
                <p className="text-[13.5px] mt-1.5" style={{ color: 'var(--muted)' }}>So every call's recording reaches KAP ERP, allow <b>All files access</b> for KAP ERP on the next screen, then come back.</p>
                <ol className="text-[13px] mt-3 list-decimal pl-5 space-y-1">
                    <li>Press <b>Open settings</b></li>
                    <li>Turn on <b>Allow access to manage all files</b></li>
                    <li>Press back to return here</li>
                </ol>
                <div className="flex gap-2 mt-4">
                    <button type="button" className="jb-act jb-act-ink flex-1 justify-center" onClick={() => openAllFilesSettings()}>Open settings</button>
                    <button type="button" className="jb-act jb-act-line" onClick={() => setShow(false)}>Later</button>
                </div>
            </div>
        </Layer>
    );
};

export default AllFilesPrompt;
