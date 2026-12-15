// Screenshots (Aditya, 6 Dec 2026). The Android app blocks them outright
// (FLAG_SECURE). A website can't stop a laptop screenshot, so on the web we
// make a leaked picture traceable: a faint repeating line with the person's
// name and today's date across every staff page, and no copying of text
// outside input boxes.
import { useEffect, useMemo } from 'react';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const Watermark = ({ userProfile }) => {
    const text = `${userProfile?.name || userProfile?.email || 'KAP staff'} · ${new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`;
    const bg = useMemo(() => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="200"><text x="20" y="120" transform="rotate(-24 180 100)" font-family="sans-serif" font-size="15" font-weight="700" fill="#1D2A22" fill-opacity="0.07">${esc(text)}</text></svg>`;
        return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
    }, [text]);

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

    return <div aria-hidden="true" className="kap-watermark" style={{ backgroundImage: bg }} />;
};

export default Watermark;
