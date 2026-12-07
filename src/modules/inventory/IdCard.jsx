// Student ID card (Aditya, 7 Dec 2026): made by the inventory desk once half
// the fee is paid. Card size 54 x 86 mm (CR80); print on card stock or paper.
import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { doc, onSnapshot } from 'firebase/firestore';
import QRCode from 'qrcode';
import { db } from '../../firebase';
import { CENTERS } from '../../utils/centers';
import { admissionSession } from '../../utils/academicYear';
import { Card, Empty } from '../../components/j';
import { programLabel, studentPhone, phoneOf } from '../j/data';
import { Ico, ic } from '../../components/Ico';
import { canGetKit, paidShare } from './kit';

const IdCard = ({ userProfile }) => {
    const { id } = useParams();
    const [a, setA] = useState(undefined);
    const [qr, setQr] = useState('');
    useEffect(() => onSnapshot(doc(db, 'admissions', id), (s) => setA(s.exists() ? { id: s.id, ...s.data() } : null), (e) => { console.error(e); setA(null); }), [id]);
    useEffect(() => {
        if (!a?.rollNumber) return;
        QRCode.toDataURL(`KAP:${a.rollNumber}`, { margin: 0, width: 220, color: { dark: '#1F2A24', light: '#FFFFFF' } }).then(setQr).catch(() => setQr(''));
    }, [a?.rollNumber]);
    if (a === undefined) return <div className="jb-sk h-[420px] rounded-3xl max-w-[520px] mx-auto" />;
    if (!a) return <Card className="max-w-[520px] mx-auto"><Empty emoji="🪪">This student could not be found.</Empty></Card>;
    const c = CENTERS[a.centerId] || CENTERS.UN_COLLEGE;
    const boss = ['DIRECTOR', 'MANAGER'].includes(String(userProfile?.role || '').toUpperCase());
    const ok = canGetKit(a) || boss;
    const initials = String(a.studentName || '?').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
    return (
        <div className="max-w-[520px] mx-auto space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 jb-noprint">
                <Link to="/staff/inventory" className="jb-act jb-act-line">← Inventory</Link>
                <button type="button" className="jb-act jb-act-ink" disabled={!ok || !a.rollNumber} onClick={() => window.print()}><Ico e="🖨️" /> Print ID card</button>
            </div>
            {!a.rollNumber && <p className="jb-noprint text-[13px] rounded-xl px-3 py-2" style={{ background: 'var(--t-butter)' }}>No roll number yet. Accounts gives it when the admission is verified.</p>}
            {!ok && <p className="jb-noprint text-[13px] rounded-xl px-3 py-2" style={{ background: 'var(--t-butter)' }}>{ic(`Only ${Math.floor(paidShare(a) * 100)}% of the fee is paid. The ID card is made after half the fee is paid.`)}</p>}
            <div className="flex justify-center">
                <div className="jb-receipt" style={{ width: '54mm', height: '86mm', borderRadius: '3mm', overflow: 'hidden', background: '#fff', color: '#1F2A24', boxShadow: '0 10px 30px rgba(29,42,34,.15)', fontFamily: 'inherit', display: 'flex', flexDirection: 'column' }}>
                    <div style={{ background: `rgb(${c.color.join(',')})`, color: '#fff', padding: '2.2mm 3mm', display: 'flex', alignItems: 'center', gap: '2mm' }}>
                        <img src={c.logoPath} alt="" style={{ height: '6mm', background: '#fff', borderRadius: '1mm', padding: '0.5mm' }} />
                        <span style={{ fontSize: '2.5mm', fontWeight: 800, lineHeight: 1.15 }}>{ic(c.name)}</span>
                    </div>
                    <div style={{ padding: '3mm', textAlign: 'center', flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1.4mm' }}>
                        <div style={{ width: '20mm', height: '24mm', borderRadius: '2mm', border: '0.3mm solid #CBD3CC', background: '#F4EFE6', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '7mm', fontWeight: 800, color: '#9AA79C' }}>{a.photoUrl ? <img src={a.photoUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '2mm' }} /> : initials}</div>
                        <b style={{ fontSize: '3.4mm', lineHeight: 1.15 }}>{ic(a.studentName)}</b>
                        <span style={{ fontSize: '2.4mm', color: '#5E6A61' }}>{ic(programLabel(a.program || a.standard))}{ic(a.batchAssigned ? ` · ${a.batchAssigned}` : '')}</span>
                        <div style={{ fontSize: '2.4mm', lineHeight: 1.5, textAlign: 'left', width: '100%' }}>
                            <div><span style={{ color: '#5E6A61' }}>Roll no </span><b>{ic(a.rollNumber || 'Pending')}</b></div>
                            <div><span style={{ color: '#5E6A61' }}>Session </span><b>{ic(admissionSession(a))}</b></div>
                            <div><span style={{ color: '#5E6A61' }}>Parent </span><b>{ic(phoneOf(a) || studentPhone(a) || '—')}</b></div>
                        </div>
                        {qr && <img src={qr} alt="" style={{ width: '14mm', height: '14mm', marginTop: 'auto' }} />}
                    </div>
                    <div style={{ fontSize: '1.9mm', color: '#5E6A61', padding: '1.5mm 3mm', borderTop: '0.3mm solid #ECE6DA', textAlign: 'center' }}>{ic(c.address)}</div>
                </div>
            </div>
        </div>
    );
};

export default IdCard;
