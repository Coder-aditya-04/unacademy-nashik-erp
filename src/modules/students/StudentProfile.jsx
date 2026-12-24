// L4 · Student profile (design canvas board, approved 20 Nov 2026).
// Fees and history come from the ERP. Attendance and tests come
// from KAP Core and KAP Connect once the three apps are linked, so those
// cards say so instead of showing made-up numbers.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { doc, onSnapshot, getDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { clearAdmissionsCache } from '../../services/cacheService';
import { fetchBatches } from '../../services/batchService';
import { db } from '../../firebase';
import StudentManager from '../../components/StudentManager';
import RecordPayment from '../../components/j/RecordPayment';
import { canRecordPayment, markLeft, LEFT_REASONS } from '../../services/recordPayment';
import { updatePaymentReminder } from '../../services/paymentService';
import { Money } from '../../components/Money';
import { Card, Empty, Contact, Count, Layer, Seg } from '../../components/j';
import { useToast } from '../../components/j/context';
import { inr, toMs } from '../../components/j/util';
import { CENTRE_NAME, centreOf, paymentsOf, phoneOf, studentPhone, balanceOf, programLabel, dateLabel } from '../j/data';
import { dueInfo, parseDay } from '../../utils/recovery';
import { normaliseRole } from '../../utils/navItems';
import { FullTimeline, RatingTag } from '../../components/j/LeadBits';
import { paymentParts } from '../../utils/depositSplit';
import { buildTimeline } from '../../utils/timeline';
import HostelCard from '../../components/j/HostelCard';
import { rememberRecent } from '../../utils/recent';
import { Ico, ic } from '../../components/Ico';
import { saveStudentPhoto } from '../../services/inventoryService';

const CAN_COLLECT = ['DIRECTOR', 'MANAGER', 'ACCOUNTANT'];

const Ring = ({ pct, size = 132, stroke = 14, color = 'var(--ok)', children }) => {
    const r = (size - stroke) / 2, c = 2 * Math.PI * r;
    return (
        <div className="relative shrink-0" style={{ width: size, height: size }}>
            <svg width={size} height={size} aria-hidden="true" style={{ transform: 'rotate(-90deg)' }}>
                <circle cx={size / 2} cy={size / 2} r={r} fill="none" style={{ stroke: 'var(--track)' }} strokeWidth={stroke} />
                <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
                    strokeDasharray={`${c * Math.min(1, pct / 100)} ${c}`} style={{ transition: 'stroke-dasharray 1s cubic-bezier(.22,1,.36,1)' }} />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{ic(children)}</div>
        </div>
    );
};

const Later = ({ emoji, text }) => (
    <div className="rounded-2xl p-4 text-[13px] flex items-start gap-2.5" style={{ background: 'var(--cream)', color: 'var(--muted)' }}>
        <span aria-hidden="true" className="text-[18px]">{ic(emoji)}</span>
        <span>{ic(text)}</span>
    </div>
);

const initials = (n = '') => n.split(' ').filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?';

// Enquiry → Visited → Token → Roll number → Fees paid (design: Moorly stage line).
const StageLine = ({ stages }) => (
    <div className="mt-4">
        <div className="flex items-center">
            {stages.map((st, i) => (
                <div key={st.l} className="flex items-center" style={{ flex: i ? 1 : '0 0 auto' }}>
                    {i > 0 && <span className="h-[3px] flex-1 rounded" style={{ background: st.done ? 'var(--ok)' : 'var(--track)', transition: 'background .4s ease' }} />}
                    <span className="w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-extrabold shrink-0" style={{ background: st.done ? 'var(--ok)' : 'var(--cream2)', color: st.done ? 'var(--on-ink)' : 'var(--muted)' }}>{ic(st.done ? '✓' : i + 1)}</span>
                </div>
            ))}
        </div>
        <div className="flex justify-between mt-1.5 text-[11px] font-bold" style={{ color: 'var(--muted)' }}>
            {stages.map((st, i) => <span key={st.l} className={i === 0 ? 'text-left' : i === stages.length - 1 ? 'text-right' : 'text-center'} style={{ color: st.done ? 'var(--ink)' : 'var(--muted)' }}>{ic(st.l)}<br /><span className="font-medium">{ic(st.ms ? dateLabel(st.ms) : '')}</span></span>)}
        </div>
    </div>
);

const FeesCard = ({ v, onMore, bare = false }) => {
    const body = (
        <>
            <div className="flex items-center gap-5">
                <Ring pct={v.pct} size={120} color="#8FAE7B">
                    <span className="text-[24px] font-extrabold"><Count value={v.pct} />%</span>
                    <span className="text-[11px]" style={{ color: 'var(--muted)' }}>paid</span>
                </Ring>
                <div className="flex flex-col min-w-0">
                    <p className="text-[12px]" style={{ color: 'var(--muted)' }}>Paid</p><b className="text-[20px] mb-1.5"><Money value={v.paid} /></b>
                    <p className="text-[12px]" style={{ color: 'var(--muted)' }}>Still to pay</p><b className="text-[16px]"><Money value={v.bal} /></b>
                </div>
            </div>
            {v.due && (
                <div className="mt-3.5 px-3.5 py-3 rounded-2xl flex items-center gap-2.5" style={{ background: v.due.daysOverdue > 0 ? 'var(--t-coral)' : 'var(--t-butter)' }}>
                    <span aria-hidden="true" className="text-[18px]"><Ico e="⏰" /></span>
                    <div className="flex-1"><p className="text-[13px] font-extrabold">{ic(v.due.daysOverdue > 0 ? `${v.due.daysOverdue} days late` : `Next part due ${dateLabel(v.due.due)}`)}</p>
                        <p className="text-[11.5px]">{ic(v.due.promisedDate ? `Promised ${dateLabel(v.due.promisedDate)}` : 'Parent reminder goes 2 weeks before')}</p></div>
                </div>
            )}
            {!v.due && v.bal <= 100 && <p className="mt-3.5 jb-tag jb-tag-ok"><span className="kap-emo" aria-hidden="true">🎉</span> Fully paid</p>}
        </>
    );
    if (bare) return body;
    return <Card title="💰 Fees" right={onMore && <button type="button" className="text-[12.5px] font-bold" style={{ color: 'var(--muted)' }} onClick={onMore}>Plan ›</button>}>{ic(body)}</Card>;
};

// Student photo in the profile hero. Tap to add or change it; the same photo
// prints on the ID card.
const StudentPhoto = ({ a, canEdit, toast, initials: ini }) => {
    const [busy, setBusy] = useState(false);
    const face = a.photoUrl
        ? <img src={a.photoUrl} alt={`Photo of ${a.studentName}`} className="w-[96px] h-[96px] rounded-[30px] object-cover" />
        : <span className="w-[96px] h-[96px] rounded-[30px] flex items-center justify-center text-[34px] font-extrabold tracking-tight" style={{ background: 'var(--t-lilac)' }}>{ini}</span>;
    if (!canEdit) return face;
    return (
        <label className="block cursor-pointer group" title={a.photoUrl ? 'Change photo' : 'Add photo'}>
            {face}
            <input type="file" accept="image/*" capture="user" className="hidden" disabled={busy} aria-label={a.photoUrl ? 'Change photo' : 'Add photo'} onChange={async (e) => {
                const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
                setBusy(true);
                try { await saveStudentPhoto(a.id, f); toast?.('📸', 'Photo saved. It shows on the ID card too'); }
                catch (err) { console.error(err); toast?.('⚠️', err.message || 'Could not save the photo'); }
                setBusy(false);
            }} />
            <span className="absolute -left-1 -bottom-1 h-[26px] px-2 rounded-full flex items-center gap-1 text-[11px] font-extrabold" style={{ background: 'var(--panel)', color: 'var(--ink)', boxShadow: '0 0 0 1px var(--line), 0 4px 10px rgba(29,42,34,.12)' }}>
                <Ico e="📸" /> {ic(busy ? 'Saving…' : a.photoUrl ? 'Change' : 'Add photo')}
            </span>
        </label>
    );
};

const FamilyCard = ({ a, role }) => (
    <Card title="👨‍👩‍👧 Family and papers" delay={220}>
        {[[a.fatherName, 'Father', phoneOf(a)], [a.motherName, 'Mother', a.motherPhone], [a.studentName, 'Student', studentPhone(a) !== phoneOf(a) ? studentPhone(a) : '']].filter(([n, , ph]) => n && (ph || n !== a.studentName)).map(([n, rel, ph], i) => (
            <div key={rel} className="flex items-center gap-2.5 py-2" style={{ borderTop: i ? '1px solid var(--track)' : 'none' }}>
                <span aria-hidden="true" className="w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-extrabold shrink-0" style={{ background: ['var(--t-blue)', 'var(--t-coral)', 'var(--t-lilac)'][i] }}>{initials(n)}</span>
                <div className="flex-1 min-w-0"><p className="text-[13px] font-bold truncate">{n}</p><p className="text-[11.5px]" style={{ color: 'var(--muted)' }}>{ic(rel)}{ic(ph ? ` · ${ph}` : '')}</p></div>
                {ph && <Contact name={a.studentName} phone={ph} size="sm" who={rel === 'Student' ? 'student' : 'parent'} />}
            </div>
        ))}
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px] mt-3">
            {[['School', a.school || a.previousSchool], ['Address', [a.address, a.city, a.pincode].filter(Boolean).join(', ')], ['Counsellor', a.counsellorName || a.bookedBy]]
                .filter(([, x]) => x).map(([k, x]) => (<React.Fragment key={k}><dt style={{ color: 'var(--muted)' }}>{ic(k)}</dt><dd className="font-semibold break-words">{ic(x)}</dd></React.Fragment>))}
        </dl>
        {a.leadId && ['DIRECTOR', 'MANAGER', 'COUNSELLOR', 'BDE'].includes(role) && (
            <Link to={`/staff/leads/${a.leadId}`} className="jb-act jb-act-soft mt-4">Open enquiry ›</Link>
        )}
    </Card>
);

// Date the team will next chase the parent (saved as nextPaymentDate; the
// Accounts and Recovery desks read it).
const ReminderCard = ({ a, userProfile, toast }) => {
    const [d, setD] = useState(a.nextPaymentDate || '');
    const [busy, setBusy] = useState(false);
    useEffect(() => { setD(a.nextPaymentDate || ''); }, [a.nextPaymentDate]);
    const save = async () => {
        if (!d) return;
        setBusy(true);
        const r = await updatePaymentReminder(a.id, d, userProfile);
        setBusy(false);
        if (r.success) toast('🔔', `Reminder set for ${dateLabel(parseDay(d), { day: 'numeric', month: 'short', year: 'numeric' })}`);
        else toast('⚠️', 'Could not save the reminder. Try again.');
    };
    return (
        <Card title="🔔 Payment reminder" sub={a.nextPaymentDate ? `Set for ${dateLabel(parseDay(a.nextPaymentDate), { day: 'numeric', month: 'short', year: 'numeric' })}${a.reminderSetBy ? ` by ${a.reminderSetBy}` : ''}` : 'Pick the day to follow up with the parent'} delay={60}>
            <div className="flex gap-2">
                <input type="date" aria-label="Reminder date" value={d} onChange={(e) => setD(e.target.value)} className="jb-input flex-1 min-w-0" />
                <button type="button" onClick={save} disabled={!d || busy || d === a.nextPaymentDate} className="jb-act disabled:opacity-50" style={{ background: 'var(--ink)', color: 'var(--on-ink)' }}>{ic(busy ? 'Saving…' : 'Set')}</button>
            </div>
        </Card>
    );
};

// A student who leaves (with or without a refund) is marked here, so the
// fee reminders, Recovery and the batch stop counting them and the dropout
// % on Refunds & dropouts includes them (Aditya, 6 Dec 2026).
const LeftCard = ({ a, userProfile, toast, isDirector, hideForm = false }) => {
    const left = ['DROPPED', 'DROPOUT', 'LEFT', 'CANCELLED'].includes(String(a.status || '').toUpperCase());
    const [why, setWhy] = useState('');
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const save = async (back) => {
        if (!back && !why) { toast('✍️', 'Pick why the student left'); return; }
        setBusy(true);
        try {
            await markLeft(a, { why, note, back }, userProfile);
            toast(back ? '↩️' : '🚪', back ? 'Marked active again' : 'Marked as left. Reminders stop for this student.');
        } catch (e) { toast('⚠️', `Could not save: ${e.message}`); }
        setBusy(false);
    };
    if (left) return (
        <Card title="Student left" sub={`${a.leftReason || 'Reason not noted'}${a.leftNote ? ` · ${a.leftNote}` : ''}${a.leftBy ? ` · marked by ${a.leftBy}` : ''}`} delay={70}>
            {isDirector && <button type="button" disabled={busy} onClick={() => save(true)} className="jb-act jb-act-line">{ic(busy ? 'Saving…' : 'Undo: mark active again')}</button>}
        </Card>
    );
    if (hideForm) return null; // Dropout is in the payment card above
    return (
        <div id="student-left"><Card title="Student left?" sub="Give any refund above first, then mark the dropout" delay={70}>
            <div className="flex flex-wrap gap-1.5">
                {LEFT_REASONS.map(r => <button key={r} type="button" aria-pressed={why === r} onClick={() => setWhy(r)} className={`jb-act ${why === r ? 'jb-act-ink' : 'jb-act-line'}`} style={{ padding: '6px 10px', fontSize: 12.5 }}>{ic(r)}</button>)}
            </div>
            <input className="jb-input mt-2" placeholder="Note, e.g. moved to Pune with family" value={note} maxLength={160} onChange={e => setNote(e.target.value)} aria-label="Note" />
            <button type="button" disabled={busy || !why} onClick={() => save(false)} className="jb-act jb-act-ink mt-2 disabled:opacity-50">{ic(busy ? 'Saving…' : 'Mark as left')}</button>
        </Card></div>
    );
};

// Batch: the Manager (own centre) or Director places an admitted student.
// Picked from the centre's batches, so names always match the batch pages.
const BatchCard = ({ a, userProfile, toast }) => {
    const centre = a.centerId || 'UN_COLLEGE';
    const [list, setList] = useState(null);
    const [pick, setPick] = useState('');
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        let live = true;
        fetchBatches(centre).then(b => live && setList((b || []).filter(x => String(x.status || 'ACTIVE').toUpperCase() !== 'CLOSED'))).catch(() => live && setList([]));
        return () => { live = false; };
    }, [centre]);
    useEffect(() => { setPick(''); }, [a.batchAssigned]);
    const save = async () => {
        const b = (list || []).find(x => x.id === pick);
        if (!b) return;
        setBusy(true);
        try {
            await updateDoc(doc(db, 'admissions', a.id), { batchAssigned: b.name, batchId: b.id, batchSetBy: userProfile?.name || 'Team', batchSetAt: serverTimestamp(), updatedAt: serverTimestamp() });
            clearAdmissionsCache();
            toast('✅', `Placed in ${b.name}`);
        } catch (e) { toast('⚠️', `Could not save: ${e.message}`); }
        setBusy(false);
    };
    const same = (list || []).filter(b => !a.program || !b.course || b.course === a.program);
    const shown = same.length ? same : (list || []);
    return (
        <Card title="Batch" sub={a.batchAssigned ? `Now in ${a.batchAssigned}${a.batchSetBy ? ` · placed by ${a.batchSetBy}` : ''}` : 'Not placed in a batch yet'} delay={70}>
            {list === null ? <div className="j-sk h-10" /> : shown.length === 0 ? <p className="text-[13px]" style={{ color: 'var(--muted)' }}>No batches at this centre yet. Add one in Batches.</p> : (
                <div className="flex gap-2">
                    <select className="jb-input !w-auto flex-1 min-w-0" value={pick} onChange={e => setPick(e.target.value)} aria-label="Batch">
                        <option value="">{a.batchAssigned ? 'Move to another batch…' : 'Pick a batch…'}</option>
                        {shown.filter(b => b.name !== a.batchAssigned).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                    </select>
                    <button type="button" disabled={!pick || busy} onClick={save} className="jb-act jb-act-ink disabled:opacity-50">{ic(busy ? 'Saving…' : 'Place')}</button>
                </div>
            )}
        </Card>
    );
};

const StudentProfile = ({ userProfile }) => {
    const { id } = useParams();
    const navigate = useNavigate();
    const role = normaliseRole(userProfile?.role);
    const toast = useToast();
    const [a, setA] = useState(undefined);
    const [lead, setLead] = useState(null);
    const [collect, setCollect] = useState(false);
    const amountRef = useRef(null);
    const canPay = canRecordPayment(userProfile?.role);
    const [payKind, setPayKind] = useState('PAY'); // Payment, Refund or Dropout in the Fees tab
    const goCollect = (kind = 'PAY') => { setPayKind(kind); setTab('fees'); setTimeout(() => { (amountRef.current || document.getElementById('student-left'))?.scrollIntoView({ behavior: 'smooth', block: 'center' }); amountRef.current?.focus({ preventScroll: true }); }, 450); };
    const location = useLocation();
    const [tab, setTab] = useState(location.state?.tab || new URLSearchParams(location.search).get('tab') || 'over');
    const [err, setErr] = useState('');

    useEffect(() => onSnapshot(doc(db, 'admissions', id),
        (s) => setA(s.exists() ? { id: s.id, ...s.data() } : null),
        (e) => { console.error(e); setErr('You do not have access to this student, or the connection dropped.'); setA(null); }), [id]);
    useEffect(() => {
        if (a?.studentName) rememberRecent({ to: `/staff/student/${a.id}`, name: a.studentName, sub: [programLabel(a.program), a.rollNumber ? String(a.rollNumber).replace(/^(\d{3})(\d{2})(\d+)$/, '$1 $2 $3') : ''].filter(Boolean).join(' · ') });
    }, [a?.id, a?.studentName, a?.program, a?.rollNumber]);
    useEffect(() => {
        if (!a?.leadId) return;
        getDoc(doc(db, 'leads', a.leadId)).then(s => setLead(s.exists() ? s.data() : null)).catch(() => setLead(null));
    }, [a?.leadId]);

    const v = useMemo(() => {
        if (!a) return null;
        const fee = Number(a.amount) || 0;
        const paid = Number(a.totalPaid) || 0;
        const pays = paymentsOf(a).sort((x, y) => x.ms - y.ms);
        const due = dueInfo(a);
        const original = Number(a.originalFee || a.totalFee || a.baseFee) || 0;
        const disc = original > fee ? original - fee : 0;
        const plan = Array.isArray(a.installments) && a.installments.length
            ? a.installments.map((x, i) => ({ n: i + 1, amount: Number(x.amount) || 0, due: parseDay(x.dueDate || x.date) }))
            : null;
        let cum = 0;
        const parts = plan?.map(p => { cum += p.amount; return { ...p, done: paid >= cum - 500, left: Math.min(p.amount, Math.max(0, cum - paid)) }; });
        const events = buildTimeline({ lead, admission: a });
        const tl = lead?.timeline || [];
        const firstOf = (re) => { const t = tl.filter(x => re.test(String(x.type || '') + ' ' + String(x.result || ''))).map(x => toMs(x.date)).filter(Boolean).sort((p, q) => p - q)[0]; return t || null; };
        const verifiedMs = a.rollNumber ? (toMs(a.verifiedAt) || toMs(a.approvedAt) || null) : null;
        const stages = [
            { l: 'Enquiry', ms: toMs(lead?.createdAt) || null, done: true },
            { l: 'Visited', ms: firstOf(/VISIT|COUNSELLING/i), done: !!firstOf(/VISIT|COUNSELLING/i) || !!pays.length },
            { l: 'Token paid', ms: pays[0]?.ms || null, done: pays.length > 0 },
            { l: 'Roll number', ms: verifiedMs, done: !!a.rollNumber },
            { l: 'Fees paid', ms: null, done: balanceOf(a) <= 100 },
        ];
        return { stages, fee, paid, bal: balanceOf(a), pct: fee ? Math.round((paid / fee) * 100) : 0, pays, due, disc, original, parts, events };
    }, [a, lead]);

    if (a === undefined) return <div className="flex flex-col gap-4" aria-busy="true"><div className="jb-sk h-40" /><div className="jb-grid3"><div className="jb-sk h-72" /><div className="jb-sk h-72" /><div className="jb-sk h-72" /></div></div>;
    if (!a) return <Card><Empty emoji="🔎">{ic(err || 'This student was not found.')}</Empty><div className="text-center"><button type="button" className="jb-act jb-act-line" onClick={() => navigate(-1)}>← Back</button></div></Card>;

    const active = ['ACTIVE', 'COMPLETED'].includes(a.status);
    const canDrop = ['DIRECTOR', 'MANAGER', 'ACCOUNTANT', 'ADMIN'].includes(role) && ['ACTIVE', 'COMPLETED', 'TOKEN_PAID', 'REFUNDED'].includes(String(a.status || '').toUpperCase());
    const statusTag = ['DROPPED', 'DROPOUT', 'LEFT'].includes(String(a.status || '').toUpperCase()) ? ['jb-tag-late', 'Left']
        : a.status === 'REFUNDED' || Number(a.refundAmount) > 0 ? ['jb-tag-late', 'Refunded']
        : active ? ['jb-tag-ok', '● Active'] : ['jb-tag-next', 'Waiting for Accounts'];
    const parentName = a.fatherName || a.motherName || a.parentName || 'Parent';
    const reminder = `Namaste ${parentName}, this is Unacademy Nashik about ${a.studentName}.`;
    const roll = a.rollNumber ? String(a.rollNumber).replace(/^(\d{3})(\d{2})(\d+)$/, '$1 $2 $3') : '';
    const bookedMs = toMs(a.createdAt) || toMs(a.enrollmentDate);
    const admittedLine = bookedMs ? `admitted ${dateLabel(bookedMs, { day: 'numeric', month: 'short', year: 'numeric' })} by ${a.counsellorName || a.bookedBy || 'desk'}` : '';
    const feeTag = v.bal <= 100 ? ['🎉 Fees fully paid', 'var(--t-sage)'] : v.due?.daysOverdue > 0 ? [`⏰ Fee ${v.due.daysOverdue} days late`, 'var(--t-coral)'] : v.due ? [`💳 Next fee ${dateLabel(v.due.due)}`, 'var(--t-butter)'] : null;

    return (
        <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2"><button type="button" className="jb-act jb-act-soft" onClick={() => navigate(-1)}>← Back</button></div>

            {/* Hero card (design L4) */}
            <section className="jb-card jb-rise relative overflow-hidden" style={{ padding: '24px 26px' }}>
                <span aria-hidden="true" className="absolute rounded-full" style={{ right: -60, top: -80, width: 280, height: 280, background: 'var(--t-sage)', opacity: .55 }} />
                <span aria-hidden="true" className="absolute rounded-full" style={{ right: 150, top: -120, width: 200, height: 200, background: 'var(--t-butter)', opacity: .45 }} />
                <div className="relative flex flex-col lg:flex-row lg:items-center gap-5">
                    <div className="relative w-[96px] h-[96px] shrink-0">
                        <StudentPhoto a={a} canEdit={role !== 'RECOVERY'} toast={toast} initials={initials(a.studentName)} />
                        <span title={statusTag[1]} className="absolute -right-1 -bottom-1 w-[26px] h-[26px] rounded-full flex items-center justify-center text-[13px] font-extrabold" style={{ background: active ? 'var(--ok)' : statusTag[0] === 'jb-tag-late' ? 'var(--late)' : '#E0A526', color: 'var(--on-ink)', boxShadow: '0 0 0 3px var(--panel)' }}>{ic(active ? '✓' : statusTag[0] === 'jb-tag-late' ? '↩' : '…')}</span>
                    </div>
                    <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2.5 flex-wrap">
                            <h1 className="text-[28px] sm:text-[36px] font-extrabold tracking-[-.025em] leading-tight">{ic(a.studentName)}</h1>
                            {a.rollNumber && <button type="button" onClick={() => { try { navigator.clipboard?.writeText(String(a.rollNumber)); } catch { /* clipboard blocked */ } toast('📋', 'Roll number copied'); }}
                                aria-label={`Copy roll number ${roll}`} className="rounded-full px-3 py-1.5 text-[13px] font-extrabold tabular-nums" style={{ background: 'var(--ink)', color: 'var(--on-ink)' }}><Ico e="🎫" /> {ic(roll)}</button>}
                        </div>
                        <p className="text-[14px] mt-1.5" style={{ color: 'var(--muted)' }}>{[programLabel(a.program), a.batchAssigned, CENTRE_NAME[centreOf(a)], admittedLine].filter(Boolean).join(' · ')}</p>
                        <div className="flex flex-wrap gap-2 mt-3">
                            <span className="text-[12px] font-bold px-[11px] py-[5px] rounded-full" style={{ background: statusTag[0] === 'jb-tag-ok' ? 'var(--t-sage)' : statusTag[0] === 'jb-tag-late' ? 'var(--t-coral)' : 'var(--t-butter)', color: statusTag[0] === 'jb-tag-ok' ? 'var(--ok)' : 'var(--ink)' }}>{ic(statusTag[1])}</span>
                            {feeTag && <span className="text-[12px] font-bold px-[11px] py-[5px] rounded-full" style={{ background: feeTag[1] }}>{ic(feeTag[0])}</span>}
                            {v.disc > 0 && <span className="text-[12px] font-bold px-[11px] py-[5px] rounded-full" style={{ background: 'var(--t-butter)' }}><Ico e="🏅" /> {inr(v.disc)} off</span>}
                            {a.admissionMode && <span className="text-[12px] font-bold px-[11px] py-[5px] rounded-full" style={{ background: 'var(--t-blue)' }}>{ic(a.admissionMode === 'ONLINE' ? '💻 Online' : '🏫 Classroom')}</span>}
                            {a.hosteller && <span role="button" tabIndex={0} onClick={() => setTab('hostel')} className="cursor-pointer text-[12px] font-bold px-[11px] py-[5px] rounded-full" style={{ background: 'var(--t-lilac)' }}><Ico e="🏠" /> Hosteller{ic(a.hostelFee ? ` · ${inr(a.hostelFee)}${a.hostelBilling === 'MONTHLY' ? '/month' : '/yr'}` : '')}</span>}
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                        <Contact name={a.studentName} phone={phoneOf(a)} labelled message={reminder} />
                        {studentPhone(a) && studentPhone(a) !== phoneOf(a) && <Contact name={a.studentName} phone={studentPhone(a)} who="student" />}
                        {canPay && <button type="button" className="jb-act jb-act-ink !py-3" onClick={() => goCollect()}><Ico e="🧾" /> Collect fee</button>}
                        {/* Was only a small switch inside the Fees tab; Accounts could not find it (Aditya, 22 Dec 2026). */}
                        {canDrop && <button type="button" className="jb-act jb-act-soft !py-3" onClick={() => goCollect('DROP')}><Ico e="🚪" /> Dropout</button>}
                        {role === 'DIRECTOR' && <button type="button" className="jb-act jb-act-soft !py-3" onClick={() => setCollect(true)}><Ico e="✏️" /> Edit fee, course, batch</button>}
                    </div>
                </div>
            </section>

            <div className="jb-rise flex justify-between items-center gap-3 flex-wrap" style={{ animationDelay: '80ms' }}>
                <div className="max-w-full overflow-x-auto -mx-1 px-1 pb-1"><Seg label="Profile sections" value={tab} onChange={setTab} pillBg="var(--ink)" onInk="var(--on-ink)"
                    options={[{ value: 'over', label: 'Overview' }, { value: 'fees', label: 'Fees' }, { value: 'hostel', label: 'Hostel' }, { value: 'att', label: 'Attendance' }, { value: 'tests', label: 'Tests' }, { value: 'hist', label: 'History' }]} /></div>
                <p className="text-[12.5px]" style={{ color: 'var(--muted)' }}>Fees from ERP · attendance and tests from KAP Core · same data parents see in KAP Connect</p>
            </div>

            {tab === 'over' && (
                <div key="over" className="flex flex-col gap-4">
                    {['DIRECTOR', 'MANAGER'].includes(role) && ['ACTIVE', 'COMPLETED', 'TOKEN_PAID'].includes(String(a.status || '').toUpperCase()) && <BatchCard a={a} userProfile={userProfile} toast={toast} />}
                    <div className="jb-grid3">
                        <FeesCard v={v} onMore={() => setTab('fees')} />
                        <Card title="🗓️ Attendance" right={<button type="button" className="text-[12.5px] font-bold" style={{ color: 'var(--muted)' }} onClick={() => setTab('att')}>More ›</button>} delay={60}>
                            <Later emoji="🔗" text="Comes from KAP Core once the apps are linked. The last 14 class days will show as squares, like the parent app." />
                            <div className="grid grid-cols-7 gap-1.5 mt-3" aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <span key={i} className="aspect-square rounded-md" style={{ background: 'var(--track)' }} />)}</div>
                        </Card>
                        <Card title="📝 Tests" right={<button type="button" className="text-[12.5px] font-bold" style={{ color: 'var(--muted)' }} onClick={() => setTab('tests')}>More ›</button>} delay={120}>
                            <Later emoji="🔗" text="Marks and rank come from the test system through KAP Core. They appear here after the link is made." />
                        </Card>
                    </div>
                    <div className="jb-grid21">
                        <Card title="🧭 Journey with us" right={<button type="button" className="text-[12.5px] font-bold" style={{ color: 'var(--muted)' }} onClick={() => setTab('hist')}>Full history ›</button>} delay={180}>
                            <StageLine stages={v.stages} />
                            <div className="mt-4 flex flex-col gap-2">
                                {v.events.slice(0, 3).map((e, i) => (
                                    <div key={i} className="jb-rise flex items-center gap-3 px-3 py-2.5 rounded-[14px]" style={{ background: 'var(--cream)' }}>
                                        <span aria-hidden="true" className="w-8 h-8 rounded-full flex items-center justify-center shrink-0" style={{ background: 'var(--panel)' }}>{ic(e.emoji)}</span>
                                        <div className="flex-1 min-w-0"><p className="text-[13px] font-bold truncate">{ic(e.title)}</p><p className="text-[11.5px] truncate" style={{ color: 'var(--muted)' }}>{[e.detail, e.by].filter(Boolean).join(' · ')}</p></div>
                                        <span className="text-[11.5px] whitespace-nowrap" style={{ color: 'var(--muted)' }}>{dateLabel(e.ms)}</span>
                                    </div>
                                ))}
                                {v.events.length === 0 && <Empty emoji="🌱">Nothing recorded yet.</Empty>}
                            </div>
                        </Card>
                        <FamilyCard a={a} role={role} />
                    </div>
                </div>
            )}

            {tab === 'fees' && (
                <div key="fees" className="jb-grid21">
                    <Card title={v.parts ? `Payment plan · ${v.parts.length} parts` : 'Payment plan'} sub={v.original > v.fee ? `Course fee ${inr(v.original)} − ${inr(v.original - v.fee)} = ${inr(v.fee)}` : `Course fee ${inr(v.fee)}`} delay={40}>
                        {v.parts ? (
                            <>
                                <div className="flex h-[14px] rounded-lg overflow-hidden gap-[3px] mt-1 mb-3">
                                    {v.parts.map(p => <span key={p.n} style={{ flex: p.amount || 1, background: p.done ? 'var(--ok)' : 'var(--track)' }} />)}
                                </div>
                                <div className="flex flex-col gap-2">
                                    {v.parts.map((p, i) => {
                                        const next = !p.done && (i === 0 || v.parts[i - 1].done);
                                        return (
                                            <div key={p.n} className="jb-rise flex items-center gap-3 px-3 py-2.5 rounded-2xl" style={{ background: next ? 'var(--nextbg)' : 'var(--cream)' }}>
                                                <span className="w-[34px] h-[34px] rounded-full flex items-center justify-center text-[13px] font-extrabold shrink-0" style={{ background: p.done ? 'var(--ok)' : next ? 'var(--t-butter)' : 'var(--cream2)', color: p.done ? 'var(--on-ink)' : 'var(--ink)' }}>{ic(p.done ? '✓' : p.n)}</span>
                                                <div className="flex-1 min-w-0"><p className="text-[14px] font-extrabold">Part {ic(p.n)}</p><p className="text-[12px]" style={{ color: 'var(--muted)' }}>{ic(p.done ? 'Paid' : p.due ? `Due ${dateLabel(p.due, { day: 'numeric', month: 'short', year: 'numeric' })}` : 'Date not set')}</p></div>
                                                <b className="text-[15px]"><Money value={p.amount} /></b>
                                            </div>
                                        );
                                    })}
                                </div>
                            </>
                        ) : <FeesCard v={v} bare />}
                    </Card>
                    <div className="flex flex-col gap-4 min-w-0">
                    {v.bal > 0 && !(a.status === 'REFUNDED' || Number(a.refundAmount) > 0) && ['DIRECTOR', 'MANAGER', 'ACCOUNTANT', 'ADMIN', 'COUNSELLOR', 'BDE'].includes(role) && <ReminderCard a={a} userProfile={userProfile} toast={toast} />}
                    {canPay && <RecordPayment student={a} userProfile={userProfile} balance={v.bal} nextDue={(v.parts || []).find(p => !p.done)?.left || 0} amountRef={amountRef} kind={payKind} setKind={setPayKind} />}
                    {['DIRECTOR', 'MANAGER', 'ACCOUNTANT', 'ADMIN'].includes(role) && ['ACTIVE', 'COMPLETED', 'TOKEN_PAID', 'REFUNDED', 'DROPPED', 'DROPOUT', 'LEFT', 'CANCELLED'].includes(String(a.status || '').toUpperCase()) && <LeftCard a={a} userProfile={userProfile} toast={toast} isDirector={role === 'DIRECTOR'} hideForm={canPay} />}
                    <Card title="Receipts" sub="Open, download or send on WhatsApp" delay={80}>
                        {v.pays.length === 0 && <Empty emoji="🌱">No payments yet.</Empty>}
                        <div className="flex flex-col gap-2">
                            {v.pays.slice().reverse().flatMap((p) => {
                                // A new student's deposit has its own receipt, so that payment shows as two rows.
                                const n = (a.payments || []).indexOf(p.raw);
                                const parts = paymentParts(a, n);
                                return [
                                    ...(parts.deposit > 0 ? [{ p, to: 'deposit', amount: parts.deposit, label: 'Security deposit' }] : []),
                                    ...(parts.deposit > 0 && parts.fee <= 0 ? [] : [{ p, to: n, amount: parts.deposit > 0 ? parts.fee : p.amount, label: p.type?.split('/')[0] || 'Payment' }]),
                                ];
                            }).map(({ p, to, amount, label }, i) => (
                                <Link key={i} to={`/staff/receipt/${a.id}/${to}`} className="jb-lift flex items-center gap-3 p-3 rounded-2xl" style={{ background: 'var(--cream)' }}>
                                    <span aria-hidden="true" className="w-10 h-10 rounded-xl flex items-center justify-center text-[18px]" style={{ background: 'var(--t-sage)' }}><Ico e="🧾" /></span>
                                    <div className="flex-1 min-w-0"><b className="text-[14px]"><Money value={amount} /></b><p className="text-[12px] truncate" style={{ color: 'var(--muted)' }}>{dateLabel(p.ms, { day: 'numeric', month: 'short', year: 'numeric' })} · {ic(p.mode || 'mode not noted')} · {ic(label)}</p></div>
                                    <span aria-hidden="true" style={{ color: 'var(--muted)' }}>›</span>
                                </Link>
                            ))}
                        </div>
                    </Card>
                    </div>
                </div>
            )}

            {tab === 'hostel' && <HostelCard key="hostel" a={a} userProfile={userProfile} />}
            {tab === 'att' && <Card key="att" title="🗓️ Attendance"><Later emoji="🔗" text="Attendance is managed in KAP Core. Once the ERP and KAP Core are linked, the month view and the last 14 class days show here, the same as in the parent app." /></Card>}
            {tab === 'tests' && <Card key="tests" title="📝 Tests"><Later emoji="🔗" text="Tests run in the CBT system and reach the ERP through KAP Core. Scores, subject split and rank in batch show here after the link." /></Card>}
            {tab === 'hist' && (
                <Card key="hist" title="🧭 Full history" sub="Every call, note and payment" right={<RatingTag lead={lead} />}>
                    <FullTimeline events={v.events} user={userProfile} phones={[phoneOf(a), a.motherPhone, studentPhone(a), lead?.phone, lead?.parentPhone]} />
                </Card>
            )}

            {collect && (
                <Layer>
                    <div className="kap-modal-host">
                        <StudentManager student={a} onClose={() => setCollect(false)} refreshData={() => {}} userProfile={userProfile} />
                    </div>
                </Layer>
            )}
        </div>
    );
};

export default StudentProfile;
