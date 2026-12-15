// Screenshots (Aditya, 6 Dec 2026). The Android app blocks them outright
// (FLAG_SECURE). A website can't stop a laptop screenshot, so on the web we
// block copying of text outside input boxes. The visible name + date
// watermark was removed on 15 Dec 2026: Aditya said it spoils the look.
import { useEffect } from 'react';

const Watermark = () => {
    useEffect(() => {
        const typing = (el) => !!el?.closest?.('input, textarea, [contenteditable="true"]');
        const onCopy = (e) => {
            if (typing(document.activeElement)) return;
            e.preventDefault();
            e.clipboardData?.setData('text/plain', '');
        };
        const onMenu = (e) => { if (!typing(e.target) && !e.target.closest?.('a[href]')) e.preventDefault(); };
        document.addEventListener('copy', onCopy);
        document.addEventListener('cut', onCopy);
        document.addEventListener('contextmenu', onMenu);
        return () => {
            document.removeEventListener('copy', onCopy);
            document.removeEventListener('cut', onCopy);
            document.removeEventListener('contextmenu', onMenu);
        };
    }, []);

    return null;
};

export default Watermark;
