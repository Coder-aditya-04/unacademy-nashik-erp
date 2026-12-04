import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, XCircle, Smartphone, RefreshCw } from 'lucide-react';
import { listOnlinePayments, approveOnlinePayment, rejectOnlinePayment } from '../../../services/onlinePaymentService';

// Accounts: fee payments parents made in the KAP Connect app. Approve adds
// the payment to the student's fees; reject leaves the fees as they are
// (refund it from the Razorpay dashboard).

const TABS = [
    { key: 'PENDING_VERIFICATION', label: 'To approve' },
    { key: 'APPROVED', label: 'Approved' },
    { key: 'REJECTED', label: 'Rejected' },
];

const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const when = (t) => {
    const ms = t?.toMillis ? t.toMillis() : t?.seconds ? t.seconds * 1000 : null;
    return ms ? new Date(ms).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
};

export default function OnlinePayments({ userProfile }) {
    const [tab, setTab] = useState('PENDING_VERIFICATION');
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(null);
    const [error, setError] = useState('');

    const load = useCallback(async () => {
        setLoading(true);
        setError('');
        try { setRows(await listOnlinePayments(tab)); }
        catch (e) { setError(e.message); }
        setLoading(false);
    }, [tab]);

    useEffect(() => { load(); }, [load]);

    const approve = async (op) => {
        if (!window.confirm(`Approve ${rupees(op.amount)} from ${op.studentName} (Roll ${op.rollNumber})? It will be added to the student's fees.`)) return;
        setBusy(op.id);
        try { await approveOnlinePayment(op.id, userProfile); await load(); }
        catch (e) { setError(e.message); }
        setBusy(null);
    };

    const reject = async (op) => {
        const reason = window.prompt('Why is this payment rejected? (Refund it from the Razorpay dashboard.)');
        if (!reason) return;
        setBusy(op.id);
        try { await rejectOnlinePayment(op.id, reason, userProfile); await load(); }
        catch (e) { setError(e.message); }
        setBusy(null);
    };

    const total = rows.reduce((s, r) => s + (Number(r.amount) || 0), 0);

    return (
        <div className="max-w-6xl mx-auto p-4 md:p-6">
            <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
                <div>
                    <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
                        <Smartphone className="w-6 h-6 text-emerald-600" /> App payments
                    </h1>
                    <p className="text-sm text-slate-500 mt-1">Fees parents paid in the KAP Connect app (Razorpay). Approve to add them to the student's fees.</p>
                </div>
                <button onClick={load} className="flex items-center gap-2 px-4 py-2 rounded-full border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50">
                    <RefreshCw className="w-4 h-4" /> Refresh
                </button>
            </div>

            <div className="flex gap-2 mb-4">
                {TABS.map(t => (
                    <button key={t.key} onClick={() => setTab(t.key)}
                        className={`px-4 py-1.5 rounded-full text-sm font-semibold transition ${tab === t.key ? 'bg-emerald-600 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                        {t.label}
                    </button>
                ))}
                {!loading && rows.length > 0 && (
                    <span className="ml-auto self-center text-sm text-slate-500">{rows.length} · {rupees(total)}</span>
                )}
            </div>

            {error && <div className="mb-4 p-3 rounded-xl bg-red-50 text-red-700 text-sm border border-red-100">{error}</div>}

            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                {loading ? (
                    <div className="p-10 text-center text-slate-400 text-sm">Loading…</div>
                ) : rows.length === 0 ? (
                    <div className="p-10 text-center text-slate-400 text-sm">Nothing here.</div>
                ) : (
                    <table className="w-full text-sm">
                        <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wide">
                            <tr>
                                <th className="text-left px-4 py-3">Student</th>
                                <th className="text-left px-4 py-3">Roll</th>
                                <th className="text-right px-4 py-3">Amount</th>
                                <th className="text-left px-4 py-3">Paid</th>
                                <th className="text-left px-4 py-3">Razorpay</th>
                                <th className="text-right px-4 py-3">{tab === 'PENDING_VERIFICATION' ? '' : 'Reviewed'}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map(op => (
                                <tr key={op.id} className="border-t border-slate-100">
                                    <td className="px-4 py-3 font-semibold text-slate-800">{op.studentName || '—'}</td>
                                    <td className="px-4 py-3 font-mono text-slate-600">{op.rollNumber}</td>
                                    <td className="px-4 py-3 text-right font-bold text-slate-900">{rupees(op.amount)}</td>
                                    <td className="px-4 py-3 text-slate-600">{when(op.paidAt)}{op.method ? ` · ${String(op.method).toUpperCase()}` : ''}</td>
                                    <td className="px-4 py-3 font-mono text-xs text-slate-500">{op.razorpayPaymentId || op.id}</td>
                                    <td className="px-4 py-3 text-right">
                                        {tab === 'PENDING_VERIFICATION' ? (
                                            <div className="flex justify-end gap-2">
                                                <button disabled={busy === op.id} onClick={() => approve(op)}
                                                    className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-50">
                                                    <CheckCircle2 className="w-4 h-4" /> Approve
                                                </button>
                                                <button disabled={busy === op.id} onClick={() => reject(op)}
                                                    className="flex items-center gap-1 px-3 py-1.5 rounded-full border border-red-200 text-red-600 text-xs font-bold hover:bg-red-50 disabled:opacity-50">
                                                    <XCircle className="w-4 h-4" /> Reject
                                                </button>
                                            </div>
                                        ) : (
                                            <span className="text-xs text-slate-500">{op.reviewedBy} · {when(op.reviewedAt)}{op.rejectReason ? ` · ${op.rejectReason}` : ''}</span>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
        </div>
    );
}
