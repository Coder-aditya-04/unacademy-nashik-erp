// Fee receipt (design canvas board "Receipt", approved 20 Nov 2026), route
// /staff/receipt/:id/:n where n is the payment's place in admissions.payments.
// Read-only: it only shows what is already saved. The course fee receipt is the
// current software's PDF (generateTaxInvoice), shown on the page; the hostel
// receipt uses the same PDF with hostel refund rules (7 Dec 2026).
// n = 'deposit' is a new student's security deposit receipt (24 Dec 2026).
import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../../firebase';
import { CENTERS } from '../../utils/centers';
import { downloadOfficialReceipt, downloadHostelReceipt, downloadDepositReceipt } from '../../utils/receipt';
import { depositSplit, paymentParts, depositReceiptNo } from '../../utils/depositSplit';
import { useFeeStructure } from '../../hooks/useFeeStructure';
import { Card, Contact, Empty } from '../../components/j';
import { inr, toMs } from '../../components/j/util';
import { phoneOf, dateLabel } from '../j/data';
import { hostelTotal } from '../../services/hostelPay';
import { Ico, ic } from '../../components/Ico';

const longDate = (ms) => dateLabel(ms, { day: 'numeric', month: 'long', year: 'numeric' });

// hostel: the hostel receipt (own list a.hostelPayments, own numbers H-…).
const ReceiptPage = ({ hostel = false }) => {
    const { id, n } = useParams();
    const isDeposit = !hostel && n === 'deposit';
    const [a, setA] = useState(undefined);
    const split = hostel ? null : depositSplit(a);
    const idx = isDeposit ? (split ? split.idx : -1) : Number(n) || 0;
    const [err, setErr] = useState('');
    const [pdfBusy, setPdfBusy] = useState(false);
    // The course fee receipt is shown in the same format the current software
    // prints (Aditya, 5 Dec 2026), not a new design.
    const [pdfUrl, setPdfUrl] = useState('');
    const [pdfErr, setPdfErr] = useState('');
    const { feeStructures } = useFeeStructure();

    useEffect(() => onSnapshot(doc(db, 'admissions', id),
        (s) => setA(s.exists() ? { id: s.id, ...s.data() } : null),
        (e) => { console.error(e); setErr('You do not have access to this receipt, or the connection dropped.'); setA(null); }), [id]);

    const v = useMemo(() => {
        const raw = Array.isArray(hostel ? a?.hostelPayments : a?.payments) ? (hostel ? a.hostelPayments : a.payments) : [];
        const pay = raw[idx];
        if (!a || !pay) return null;
        const fee = hostel ? (hostelTotal(a) || 0) : (Number(a.amount) || 0);
        const listed = raw.reduce((s, p) => s + (Number(p.amount) || 0), 0);
        const opening = hostel ? 0 : Math.max(0, (Number(a.totalPaid) || 0) - listed); // paid before payments were itemised
        let running = opening;
        const rows = raw.map((p, i) => {
            running += Number(p.amount) || 0;
            return { i, amount: Number(p.amount) || 0, ms: toMs(p.date), mode: p.mode || '', type: p.type || 'Instalment', paidSoFar: running };
        });
        const me = rows[idx];
        const no = `${hostel ? 'H-' : ''}${a.rollNumber || a.id.slice(0, 6).toUpperCase()}-${String(idx + 1).padStart(2, '0')}`;
        const centre = CENTERS[a.centerId] || CENTERS.UN_COLLEGE;
        return { pay, me, rows, fee, opening, no, centre, balance: fee ? Math.max(0, fee - me.paidSoFar) : 0 };
    }, [a, idx, hostel]);


    const makePdf = (opts) => (hostel ? downloadHostelReceipt(a, idx, opts) : isDeposit ? downloadDepositReceipt(a, opts) : downloadOfficialReceipt(a, idx, feeStructures, opts));
    const pays = hostel ? a?.hostelPayments : a?.payments;
    useEffect(() => {
        if (!a || !Array.isArray(pays) || !pays[idx]) return undefined;
        let live = true; let url = '';
        setPdfUrl(''); setPdfErr('');
        makePdf({ blob: true })
            .then(u => { url = u; if (live) setPdfUrl(u); })
            .catch(e => { console.error(e); if (live) setPdfErr('Could not make the receipt. ' + e.message); });
        return () => { live = false; if (url) URL.revokeObjectURL(url); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hostel, isDeposit, a?.id, pays, idx, feeStructures]);

    if (a === undefined) return <div className="jb-sk h-[520px] rounded-3xl max-w-[760px] mx-auto" />;
    if (!v) return <Card className="max-w-[760px] mx-auto"><Empty emoji="🧾">{ic(err || 'This receipt could not be found.')}</Empty></Card>;

    const parts = hostel ? { fee: v.me.amount, deposit: 0 } : paymentParts(a, idx);
    const depositDue = split && (split.idx < 0 || split.idx > idx) ? split.amount : 0; // not paid by this receipt
    const onlyDeposit = isDeposit || (parts.deposit > 0 && parts.fee <= 0); // no course fee in this payment
    const wa = onlyDeposit
        ? `Dear Parent, we have received the refundable security deposit of ${inr(parts.deposit)} for ${a.studentName} (Roll no ${a.rollNumber || 'pending'}) on ${longDate(v.me.ms)}. Receipt no ${depositReceiptNo(a)}. The refund terms are on the receipt. – ${v.centre.name}`
        : `Dear Parent, we have received ${inr(parts.fee)}${hostel ? ' hostel fee' : ''} for ${a.studentName} (Roll no ${a.rollNumber || 'pending'}) on ${longDate(v.me.ms)}. Receipt no ${v.no}. ${parts.deposit > 0 ? `The security deposit of ${inr(parts.deposit)} is on its own receipt, no ${depositReceiptNo(a)}. ` : ''}${depositDue ? `Balance fee: ${inr(v.balance - depositDue)}, plus the security deposit of ${inr(depositDue)}.` : v.balance > 0 ? `Balance fee: ${inr(v.balance)}.` : 'All fees are now paid. Thank you!'} – ${v.centre.name}`;

    return (
        <div className="max-w-[760px] mx-auto space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 jb-noprint">
                <Link to={`/staff/student/${a.id}`} className="jb-act jb-act-line">← {ic(a.studentName)}</Link>
                <div className="flex flex-wrap items-center gap-2">
                    <Contact name={a.studentName} phone={phoneOf(a)} message={wa} />
                    {<button type="button" className="jb-act jb-act-ink" disabled={pdfBusy} onClick={async () => {
                        setPdfBusy(true);
                        try { await makePdf(); } catch (e) { console.error(e); alert('Could not make the receipt PDF. ' + e.message); }
                        setPdfBusy(false);
                    }}>{pdfBusy ? 'Making PDF…' : <><Ico e="⬇️" /> Download receipt (PDF)</>}</button>}
                    {pdfUrl && <a href={pdfUrl} target="_blank" rel="noreferrer" className="jb-act jb-act-line"><Ico e="🖨️" /> Open to print</a>}
                </div>
            </div>

            {parts.deposit > 0 && parts.fee > 0 && (
                <nav aria-label="Receipts for this payment" className="flex flex-wrap gap-2 jb-noprint">
                    <Link replace to={`/staff/receipt/${a.id}/${idx}`} aria-current={!isDeposit ? 'page' : undefined} className={`jb-act ${isDeposit ? 'jb-act-line' : 'jb-act-ink'}`}>Fee receipt · {inr(parts.fee)}</Link>
                    <Link replace to={`/staff/receipt/${a.id}/deposit`} aria-current={isDeposit ? 'page' : undefined} className={`jb-act ${isDeposit ? 'jb-act-ink' : 'jb-act-line'}`}>Deposit receipt · {inr(parts.deposit)}</Link>
                </nav>
            )}

                <section className="jb-card jb-rise" style={{ padding: 0, overflow: 'hidden' }}>
                    {pdfUrl ? <iframe title={`Receipt ${onlyDeposit ? depositReceiptNo(a) : v.no}`} src={pdfUrl} className="w-full block" style={{ height: '82vh', border: 0 }} />
                        : <div className="p-8 text-center text-[14px]" style={{ color: 'var(--muted)' }}>{ic(pdfErr || 'Making the receipt…')}</div>}
                </section>
        </div>
    );
};

export default ReceiptPage;
