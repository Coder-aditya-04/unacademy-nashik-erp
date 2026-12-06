// Student profile › Hostel: hostel fees on their own, apart from the course
// fee. Accounts and Director record hostel money here; each payment gets a
// hostel receipt with its own number (H-roll-01 …).
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, Empty } from './index';
import { useToast } from './context';
import { PAY_MODES } from '../../services/recordPayment';
import { useHostelFees } from '../../services/hostelService';
import { HOSTEL_BILLING } from '../../utils/feeData';
import { HOSTEL_KINDS, canTakeHostel, hostelBalance, hostelLabel, hostelPaidOf, hostelTotal, recordHostelPayment, setHostelPlan } from '../../services/hostelPay';
import { Ico, ic } from '../Ico';

const inr = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
const msOf = (v) => (v?.toMillis ? v.toMillis() : v?.seconds ? v.seconds * 1000 : Number(v) || 0);
const day = (ms) => (ms ? new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

const HostelCard = ({ a, userProfile }) => {
    const toast = useToast();
    const fees = useHostelFees();
    const can = canTakeHostel(userProfile?.role);
    const [amount, setAmount] = useState('');
    const [mode, setMode] = useState('Cash');
    const [kind, setKind] = useState('FEE');
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [plan, setPlan] = useState(a.hostelPlan || fees.plans[0]?.id || 'BOYS');
    const [billing, setBilling] = useState(a.hostelBilling || 'YEARLY');
    // Start on the hostel that matches the student's gender (boys and girls
    // hostels have different fees).
    useEffect(() => {
        if (a.hostelPlan || !fees.plans?.length) return;
        const g = String(a.gender || '').toUpperCase();
        const want = g.startsWith('F') ? /girl/i : g.startsWith('M') ? /boy/i : null;
        const hit = want && fees.plans.find(p => want.test(`${p.id} ${p.name}`));
        if (hit) setPlan(hit.id);
    }, [a.hostelPlan, a.gender, fees.plans]);
    const planName = (fees.plans || []).find(p => p.id === plan)?.name || '';
    const mismatch = (/girl/i.test(`${plan} ${planName}`) && /^M/i.test(a.gender || '')) || (/boy/i.test(`${plan} ${planName}`) && /^F/i.test(a.gender || ''));
    const list = a.hostelPayments || [];
    const total = hostelTotal(a), paid = hostelPaidOf(a), bal = hostelBalance(a);

    if (!a.hosteller) {
        return (
            <Card title="🏠 Hostel" sub="This student is a day scholar.">
                {can ? (
                    <div className="flex flex-wrap items-center gap-2">
                        <select value={plan} onChange={e => setPlan(e.target.value)} className="jb-input !w-auto" aria-label="Hostel">{fees.plans.map(p => <option key={p.id} value={p.id}>{ic(p.name)}</option>)}</select>
                        <select value={billing} onChange={e => setBilling(e.target.value)} className="jb-input !w-auto" aria-label="Billing">{HOSTEL_BILLING.map(b => <option key={b.value} value={b.value}>{ic(b.label)}</option>)}</select>
                        <button type="button" className="jb-act jb-act-ink" disabled={busy} onClick={async () => {
                            setBusy(true);
                            try { await setHostelPlan({ admission: a, fees, plan, billing }); toast?.('🏠', 'Now a hosteller'); } catch (e) { console.error(e); toast?.('⚠️', e.message || 'Could not save'); }
                            setBusy(false);
                        }}>Make hosteller</button>
                        {mismatch && <p className="w-full text-[12.5px] font-bold" style={{ color: 'var(--late)' }}>{ic(`Check: the student is ${/^M/i.test(a.gender) ? 'male' : 'female'} but this is ${planName}.`)}</p>}
                    </div>
                ) : <Empty emoji="🏫">Not staying in the hostel.</Empty>}
            </Card>
        );
    }

    const save = async () => {
        setBusy(true);
        try {
            const n = await recordHostelPayment({ admission: a, amount, mode, kind, note, userProfile });
            toast?.('🏠', `Hostel ${kind === 'REFUND' ? 'refund' : 'payment'} saved · receipt H-${a.rollNumber || a.id.slice(0, 6).toUpperCase()}-${String(n + 1).padStart(2, '0')}`);
            setAmount(''); setNote('');
        } catch (e) { console.error(e); toast?.('⚠️', e.message || 'Could not save'); }
        setBusy(false);
    };

    return (
        <div className="jb-grid21">
            <Card title="🏠 Hostel fees" sub={`${hostelLabel(a)} · kept separate from the course fee`}>
                <div className="grid grid-cols-3 gap-2.5">
                    {[[billing === 'MONTHLY' || a.hostelBilling === 'MONTHLY' ? 'Per month' : 'Fee + deposit', total != null ? inr(total) : `${inr(a.hostelFee)}`, 'var(--t-blue)'],
                      ['Paid', inr(paid), 'var(--t-sage)'],
                      ['Balance', bal == null ? 'Monthly' : bal > 0 ? inr(bal) : 'Nil 🎉', bal > 0 ? 'var(--t-coral)' : 'var(--t-sage)']].map(([k, v, bg]) => (
                        <div key={k} className="rounded-2xl p-3" style={{ background: bg }}>
                            <p className="text-[12px] font-bold" style={{ color: 'var(--sub)' }}>{ic(k)}</p>
                            <p className="text-[18px] font-extrabold tabular-nums">{ic(v)}</p>
                        </div>
                    ))}
                </div>
                <p className="text-[12.5px] mt-2" style={{ color: 'var(--muted)' }}>Fee {inr(a.hostelFee)}{ic(a.hostelBilling === 'MONTHLY' ? '/month' : '/year')}{ic(a.hostelDeposit ? ` · deposit ${inr(a.hostelDeposit)}` : '')}</p>
                <p className="text-[12px] font-bold mt-4 mb-2" style={{ color: 'var(--muted)' }}>HOSTEL RECEIPTS</p>
                {list.length === 0 ? <Empty emoji="🌱">No hostel payments yet.</Empty> : (
                    <div className="flex flex-col gap-2">
                        {list.map((p, i) => ({ p, i })).reverse().map(({ p, i }) => (
                            <Link key={p.id || i} to={`/staff/hostel-receipt/${a.id}/${i}`} className="jb-lift flex items-center gap-3 p-3 rounded-2xl" style={{ background: 'var(--cream)' }}>
                                <span aria-hidden="true" className="w-10 h-10 rounded-xl flex items-center justify-center text-[18px]" style={{ background: 'var(--t-lilac)' }}><Ico e="🏠" /></span>
                                <div className="flex-1 min-w-0"><b className="text-[14px]">{inr(p.amount)}</b><p className="text-[12px] truncate" style={{ color: 'var(--muted)' }}>H-{ic(a.rollNumber || a.id.slice(0, 6).toUpperCase())}-{String(i + 1).padStart(2, '0')} · {day(msOf(p.date))} · {ic(p.mode)} · {ic(p.type)}</p></div>
                                <span aria-hidden="true" style={{ color: 'var(--muted)' }}>›</span>
                            </Link>
                        ))}
                    </div>
                )}
            </Card>
            {can && (
                <Card title="Record hostel payment" sub="Goes on the hostel receipt only, not the course fee">
                    <div className="flex flex-col gap-2.5">
                        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="What is it for">
                            {HOSTEL_KINDS.map(k => <button key={k.value} type="button" role="radio" aria-checked={kind === k.value} className={`jb-act ${kind === k.value ? 'jb-act-ink' : 'jb-act-line'}`} style={{ padding: '6px 12px', fontSize: 13 }} onClick={() => setKind(k.value)}>{ic(k.label)}</button>)}
                        </div>
                        <input type="number" inputMode="numeric" min="1" value={amount} onChange={e => setAmount(e.target.value)} placeholder="Amount ₹" aria-label="Amount" className="jb-input" />
                        <select value={mode} onChange={e => setMode(e.target.value)} className="jb-input" aria-label="Paid by">{PAY_MODES.map(m => <option key={m}>{ic(m)}</option>)}</select>
                        <input value={note} onChange={e => setNote(e.target.value)} placeholder="Note (optional), e.g. December" aria-label="Note" className="jb-input" maxLength={200} />
                        <button type="button" className="jb-act jb-act-ink" disabled={busy || !(Number(amount) > 0)} onClick={save}>{ic(busy ? 'Saving…' : kind === 'REFUND' ? 'Save refund' : 'Save and make receipt')}</button>
                    </div>
                </Card>
            )}
        </div>
    );
};

export default HostelCard;
