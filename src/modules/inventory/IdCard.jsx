// Student ID card (Aditya, 7 Dec 2026): made by the inventory desk once half
// the fee is paid. Card size 54 x 86 mm (CR80); print on card stock or paper.
import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { doc, onSnapshot } from 'firebase/firestore';
import QRCode from 'qrcode';
import { db } from '../../firebase';
import { CENTERS } from '../../utils/centers';
import { Card, Empty } from '../../components/j';
import { programLabel, studentPhone, phoneOf } from '../j/data';
import { Ico, ic } from '../../components/Ico';
import { canGetKit, paidShare } from './kit';
import { saveStudentPhoto } from '../../services/inventoryService';
import { useToast } from '../../components/j/context';

const IdCard = ({ userProfile }) => {
    const { id } = useParams();
    const [a, setA] = useState(undefined);
    const [qr, setQr] = useState('');
    const [busy, setBusy] = useState(false);
    const toast = useToast();
    useEffect(() => onSnapshot(doc(db, 'admissions', id), (s) => setA(s.exists() ? { id: s.id, ...s.data() } : null), (e) => { console.error(e); setA(null); }), [id]);
    useEffect(() => {
        if (!a?.rollNumber) return;
        QRCode.toDataURL(String(a.rollNumber), { margin: 1, width: 420, color: { dark: '#2B2F3A', light: '#FFFFFF' } }).then(setQr).catch(() => setQr(''));
    }, [a?.rollNumber]);
    if (a === undefined) return <div className="jb-sk h-[420px] rounded-3xl max-w-[520px] mx-auto" />;
    if (!a) return <Card className="max-w-[520px] mx-auto"><Empty emoji="🪪">This student could not be found.</Empty></Card>;
    const c = CENTERS[a.centerId] || CENTERS.UN_COLLEGE;
    const boss = ['DIRECTOR', 'MANAGER'].includes(String(userProfile?.role || '').toUpperCase());
    const ok = canGetKit(a) || boss;
    const initials = String(a.studentName || '?').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
    return (
        <div className="max-w-[520px] mx-auto space-y-4">
            <div className="flex flex-wrap items-center gap-2 jb-noprint">
                <Link to="/staff/inventory" className="jb-act jb-act-line">← Inventory</Link>
                <label className="jb-act jb-act-line cursor-pointer" style={{ opacity: busy ? 0.5 : 1 }}>
                    <input type="file" accept="image/*" capture="user" className="hidden" disabled={busy} onChange={async (e) => {
                        const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
                        setBusy(true);
                        try { await saveStudentPhoto(a.id, f); toast?.('📸', 'Photo saved'); } catch (err) { console.error(err); toast?.('⚠️', err.message || 'Could not save the photo'); }
                        setBusy(false);
                    }} />
                    <Ico e="📸" /> {ic(busy ? 'Saving photo…' : a.photoUrl ? 'Change photo' : 'Add photo')}
                </label>
                <button type="button" className="jb-act jb-act-ink" disabled={!ok || !a.rollNumber} onClick={() => window.print()}><Ico e="🖨️" /> Print ID card</button>
            </div>
            {!a.rollNumber && <p className="jb-noprint text-[13px] rounded-xl px-3 py-2" style={{ background: 'var(--t-butter)' }}>No roll number yet. Accounts gives it when the admission is verified.</p>}
            {!ok && <p className="jb-noprint text-[13px] rounded-xl px-3 py-2" style={{ background: 'var(--t-butter)' }}>{ic(`Only ${Math.floor(paidShare(a) * 100)}% of the fee is paid. The ID card is made after half the fee is paid.`)}</p>}
            <div className="flex justify-center">
                {/* Design from Aditya's sample card (7 Dec 2026): blue card, logo pill,
                    round photo, name + roll pills, course and phone, big QR. */}
                <div className="jb-receipt" style={{ width: '54mm', height: '85.6mm', borderRadius: '3mm', overflow: 'hidden', background: '#3A7BC8', color: '#fff', boxShadow: '0 10px 30px rgba(29,42,34,.18)', fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif", display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '3.4mm 3mm 3mm', boxSizing: 'border-box', WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}>
                    <div style={{ background: '#fff', borderRadius: '99mm', padding: '1.4mm 4.5mm', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <img src={c.logoPath} alt={c.name} style={{ height: '6mm', display: 'block' }} />
                    </div>
                    <div style={{ width: '21mm', height: '21mm', borderRadius: '50%', background: '#fff', border: '0.8mm solid #fff', boxSizing: 'border-box', marginTop: '2.4mm', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '8mm', fontWeight: 800, color: '#3A7BC8', flexShrink: 0 }}>
                        {a.photoUrl ? <img src={a.photoUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : initials}
                    </div>
                    <div style={{ display: 'flex', flexShrink: 0, width: '100%', marginTop: '2.6mm', borderRadius: '1.6mm', overflow: 'hidden', fontSize: '2.7mm', fontWeight: 600, lineHeight: 1.1 }}>
                        <span style={{ flex: 1.25, background: '#E4EEF9', color: '#2F6DB5', padding: '1.6mm 1.4mm', textAlign: 'center', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{ic(a.studentName)}</span>
                        <span style={{ flex: 1, background: '#1F5FA8', color: '#fff', padding: '1.6mm 1.2mm', textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>{ic(a.rollNumber || 'Pending')}</span>
                    </div>
                    <div style={{ display: 'flex', flexShrink: 0, width: '100%', justifyContent: 'space-between', alignItems: 'center', marginTop: '1.3mm', padding: '0 1.6mm', fontSize: '2.5mm', fontWeight: 600 }}>
                        <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '55%' }}>{ic(a.batchAssigned || programLabel(a.program || a.standard))}</span>
                        <span style={{ whiteSpace: 'nowrap' }}>&#9742; {ic(phoneOf(a) || studentPhone(a) || '')}</span>
                    </div>
                    <div style={{ background: '#fff', marginTop: '1.4mm', width: '34mm', height: '34mm', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        {qr && <img src={qr} alt="" style={{ width: '32mm', height: '32mm', imageRendering: 'pixelated' }} />}
                    </div>
                </div>
            </div>
        </div>
    );
};

export default IdCard;
