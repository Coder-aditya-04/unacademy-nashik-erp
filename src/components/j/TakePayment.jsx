// Front desk "Take payment" sheet. Money taken at the counter goes to
// Accounts as a pending payment (paymentIntake.js); the student's balance
// changes only when Accounts verifies it.
import React, { useEffect, useRef, useState } from 'react';
import { Layer, Avatar } from './index';
import { takePayment } from '../../services/paymentIntake';
import { PAY_MODES } from '../../services/recordPayment';
import { PROOF_ACCEPT } from '../../services/proofService';
import { Ico, ic } from '../Ico';

const inr = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
const bare = { border: 0, boxShadow: 'none', background: 'transparent', outline: 'none' };

const TakePayment = ({ admission, userProfile, onClose, onDone }) => {
    const balance = Math.max(0, (Number(admission.amount) || 0) - (Number(admission.totalPaid) || 0));
    const [amount, setAmount] = useState('');
    const [mode, setMode] = useState('Cash');
    const [note, setNote] = useState('');
    const [file, setFile] = useState(null);
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState('');
    const [done, setDone] = useState(false);
    const fileRef = useRef(null);
    const amountRef = useRef(null);
    const amt = Number(amount) || 0;
    const needsProof = mode !== 'Cash';

    useEffect(() => { amountRef.current?.focus(); }, []);
    useEffect(() => {
        const k = (e) => { if (e.key === 'Escape' && !busy) onClose(); };
        window.addEventListener('keydown', k);
        return () => window.removeEventListener('keydown', k);
    }, [onClose, busy]);

    const send = async () => {
        setErr('');
        if (amt > balance && balance > 0) { setErr(`That is more than the ${inr(balance)} still to pay.`); return; }
        setBusy(true);
        try {
            await takePayment({ admission, amount: amt, mode, note, proofFile: file, userProfile });
            setDone(true);
            setTimeout(() => { onDone?.(); onClose(); }, 1300);
        } catch (e) {
            console.error(e);
            setErr(e.message || 'Could not send. Check the connection and try again.');
        }
        setBusy(false);
    };

    return (
        <Layer>
            <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center sm:p-4" style={{ background: 'rgba(29,42,34,.42)' }}
                onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
                <div role="dialog" aria-modal="true" aria-labelledby="tp-title"
                    className="kap shell-slide-in w-full sm:max-w-[460px] max-h-[92vh] overflow-y-auto rounded-t-[26px] sm:rounded-[26px] p-5 sm:p-6"
                    style={{ background: 'var(--panel)', color: 'var(--ink)', boxShadow: '0 24px 60px rgba(29,42,34,.25)' }}>
                    <div className="flex items-center gap-3">
                        <Avatar name={admission.studentName} size={44} />
                        <div className="flex-1 min-w-0">
                            <p id="tp-title" className="text-[18px] font-extrabold truncate">Take payment</p>
                            <p className="text-[12.5px] truncate" style={{ color: 'var(--muted)' }}>{ic(admission.studentName)}{ic(admission.rollNumber ? ` · roll ${admission.rollNumber}` : '')}</p>
                        </div>
                        <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="w-[38px] h-[38px] rounded-full" style={{ background: 'var(--cream2)' }}><Ico e="✕" /></button>
                    </div>

                    {done ? (
                        <div className="py-10 flex flex-col items-center text-center" role="status">
                            <span className="jb-pop w-[72px] h-[72px] rounded-full flex items-center justify-center text-[34px] font-extrabold" style={{ background: 'var(--ok)', color: 'var(--on-ink)' }}><Ico e="✓" /></span>
                            <p className="text-[20px] font-extrabold mt-4">{inr(amt)} sent to Accounts</p>
                            <p className="text-[13px] mt-1" style={{ color: 'var(--muted)' }}>The receipt is made once Accounts verifies it.</p>
                        </div>
                    ) : (
                        <div className="flex flex-col gap-3.5 mt-4">
                            <div className="grid grid-cols-2 gap-2.5">
                                <div className="rounded-2xl p-3" style={{ background: 'var(--t-coral)' }}><p className="text-[11.5px] font-bold">Still to pay</p><p className="text-[20px] font-extrabold">{inr(balance)}</p></div>
                                <div className="rounded-2xl p-3" style={{ background: 'var(--t-sage)' }}><p className="text-[11.5px] font-bold">Paid so far</p><p className="text-[20px] font-extrabold">{inr(admission.totalPaid)}</p></div>
                            </div>

                            <label className="block">
                                <span className="block text-[12.5px] font-bold mb-1.5">Amount received</span>
                                <span className="flex items-center gap-2 rounded-[16px] px-4 h-[58px]" style={{ background: 'var(--cream)', boxShadow: '0 0 0 1px var(--line)' }}>
                                    <span className="text-[20px] font-extrabold" style={{ color: 'var(--muted)' }}>₹</span>
                                    <input ref={amountRef} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, '').slice(0, 8))}
                                        placeholder="0" aria-label="Amount received" className="flex-1 min-w-0 text-[24px] font-extrabold" style={bare} />
                                </span>
                            </label>
                            {balance > 0 && (
                                <div className="flex flex-wrap gap-2">
                                    <button type="button" onClick={() => setAmount(String(balance))} aria-pressed={amt === balance}
                                        className="text-[12.5px] font-bold px-3 py-1.5 rounded-full" style={{ background: amt === balance ? 'var(--t-sage)' : 'var(--cream)', boxShadow: '0 0 0 1px var(--line)' }}>
                                        Full balance {inr(balance)}
                                    </button>
                                </div>
                            )}

                            <div>
                                <span className="block text-[12.5px] font-bold mb-1.5">Paid by</span>
                                <div className="flex flex-wrap gap-2">
                                    {PAY_MODES.map(m => (
                                        <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}
                                            className="rounded-full px-3.5 py-[8px] text-[12.5px] font-semibold transition-colors"
                                            style={mode === m ? { background: 'var(--ink)', color: 'var(--on-ink)' } : { background: 'var(--panel)', boxShadow: '0 0 0 1px var(--line)' }}>{ic(m)}</button>
                                    ))}
                                </div>
                            </div>

                            <div>
                                <span className="block text-[12.5px] font-bold mb-1.5">Proof {needsProof ? <span style={{ color: 'var(--late)' }}>*</span> : <span className="font-medium" style={{ color: 'var(--muted)' }}>· optional for cash</span>}</span>
                                <label className="flex items-center gap-3 rounded-[14px] px-3 py-2.5 cursor-pointer" style={{ background: 'var(--cream)', boxShadow: `inset 0 0 0 1.5px ${needsProof && !file ? 'var(--coral)' : 'var(--line)'}` }}>
                                    <span aria-hidden="true" className="text-[20px]"><Ico e="📎" /></span>
                                    <span className="flex-1 min-w-0 text-[13px] truncate">{ic(file ? file.name : mode === 'Cheque' ? 'Photo of the cheque' : needsProof ? 'Screenshot or photo of the payment' : 'Add a photo (optional)')}</span>
                                    {file && <button type="button" onClick={(e) => { e.preventDefault(); setFile(null); if (fileRef.current) fileRef.current.value = ''; }} className="text-[12px] font-bold" style={{ color: 'var(--coral)' }}>Remove</button>}
                                    <input ref={fileRef} type="file" accept={PROOF_ACCEPT} capture="environment" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] || null)} />
                                </label>
                            </div>

                            <label className="block">
                                <span className="block text-[12.5px] font-bold mb-1.5">Note for Accounts <span className="font-medium" style={{ color: 'var(--muted)' }}>· optional</span></span>
                                <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={mode === 'Cheque' ? 'Cheque no. and bank' : 'e.g. 2nd instalment, paid by father'} className="jb-input" />
                            </label>

                            {err && <p role="alert" className="text-[13px] font-semibold px-3 py-2 rounded-xl" style={{ background: 'var(--t-coral)' }}>{ic(err)}</p>}
                            <button type="button" disabled={busy || !(amt > 0) || (needsProof && !file)} onClick={send} className="jb-act jb-act-ink justify-center !py-3.5 text-[15px]">
                                {ic(busy ? 'Sending…' : `Send ${amt > 0 ? inr(amt) + ' ' : ''}to Accounts →`)}
                            </button>
                            <p className="text-[12px] text-center" style={{ color: 'var(--muted)' }}>Hand the money to Accounts. They verify it and the receipt is made.</p>
                        </div>
                    )}
                </div>
            </div>
        </Layer>
    );
};

export default TakePayment;
