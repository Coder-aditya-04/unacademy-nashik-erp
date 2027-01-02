// "Search students, rolls, phones" pill in the top bar (design L1/L4).
// Roll number and phone are exact matches; names match from the start.
import { centreIds } from '../../services/scope';
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { collection, getDocs, limit, query, where, orderBy, startAt, endAt } from 'firebase/firestore';
import { db } from '../../firebase';
import { Ico, ic } from '../Ico';
import { cleanPhone } from '../j/util';
import { subscribeMyQueue } from '../../services/teleService';
import { findLeads } from '../../modules/tele/leadSearch';
import { STAGE } from '../../modules/tele/constants';

const SEES_ALL = ['DIRECTOR', 'ACCOUNTANT']; // a centre Manager searches their own centre
const titleCase = (s) => s.trim().toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
const rows = (snap, kind) => snap.docs.map(d => ({ id: d.id, kind, ...d.data() }));

// A caller's own telecalling leads, from the list their queue already has open.
const myQueue = (uid) => new Promise((done) => {
    let stop = null, got = false;
    const finish = (list) => { if (got) return; got = true; done(list || []); setTimeout(() => stop?.(), 0); };
    stop = subscribeMyQueue(uid, finish);
    setTimeout(() => finish([]), 8000);
});
const stageName = (s) => STAGE[s || 'NEW']?.label || '';

// Telecallers work only in the calling queue (Aditya, 2 Jan 2027): this box
// searched the Admissions enquiries, so a tap opened the admission screen and
// their own leads were never found. Now it searches their leads, and for a full
// number says who else has it.
const searchMine = async (t, phone, uid) => {
    const mine = findLeads(await myQueue(uid), t).map(l => ({ ...l, kind: 'tele' }));
    if (mine.length || !phone) return mine;
    const [a, b] = await Promise.all([
        getDocs(query(collection(db, 'tele_leads'), where('phone', '==', phone), limit(3))),
        getDocs(query(collection(db, 'leads'), where('phone', '==', phone), limit(3))),
    ]);
    const other = rows(a, 'other').map(l => ({ ...l, who: l.assignedToName ? `With ${l.assignedToName}` : 'Not given to a caller yet' }));
    return other.length ? other : rows(b, 'other').map(l => ({ id: l.id, kind: 'other', studentName: l.studentName, phone, who: `On Admissions${l.assignedToName ? ` with ${l.assignedToName}` : ''}` }));
};

const runSearch = async (text, role, centerId, uid) => {
    const t = text.trim();
    if (role === 'TELECALLER') return uid ? searchMine(t, cleanPhone(t), uid) : [];
    const digits = t.replace(/\D/g, '');
    const scope = SEES_ALL.includes(role) || !centerId ? [] : [where('centerId', 'in', centreIds(String(centerId).toUpperCase()))];
    const lscope = role === 'MANAGER' ? scope : [];
    const adm = collection(db, 'admissions');
    const leads = collection(db, 'leads');
    const jobs = [];
    if (digits.length === 9) jobs.push(getDocs(query(adm, ...scope, where('rollNumber', '==', digits), limit(3))).then(s => rows(s, 'student')));
    // +91…, 0… and spaces are fine. Looks at the student's and the parent's
    // number; some old records keep the number as a number, not text.
    const phone = /[a-z]/i.test(t) ? '' : cleanPhone(t);
    if (phone) {
        const forms = [phone, `+91${phone}`, Number(phone)];
        ['phone', 'parentPhone'].forEach(field => {
            jobs.push(getDocs(query(adm, ...scope, where(field, 'in', forms), limit(3))).then(s => rows(s, 'student')));
            jobs.push(getDocs(query(leads, ...lscope, where(field, 'in', forms), limit(3))).then(s => rows(s, 'lead')));
        });
    }
    if (!digits && t.length >= 2) {
        const name = titleCase(t);
        jobs.push(getDocs(query(adm, ...scope, orderBy('studentName'), startAt(name), endAt(name + ''), limit(5))).then(s => rows(s, 'student')));
        jobs.push(getDocs(query(leads, ...lscope, orderBy('studentName'), startAt(name), endAt(name + ''), limit(5))).then(s => rows(s, 'lead')));
    }
    // Telecalling leads: a counsellor's own by name or number, any in the centre
    // by full number for the Manager and Director.
    if (role === 'COUNSELLOR' && uid) jobs.push(myQueue(uid).then(l => findLeads(l, t, 5).filter(x => !x.promotedLeadId).map(x => ({ ...x, kind: 'tele' }))));
    if (phone && (role === 'MANAGER' || role === 'DIRECTOR')) {
        ['phone', 'parentPhone'].forEach(field => jobs.push(getDocs(query(collection(db, 'tele_leads'), ...lscope, where(field, '==', phone), limit(3)))
            .then(s => rows(s, 'teleAny').filter(x => !x.promotedLeadId))));
    }
    const done = await Promise.allSettled(jobs);
    if (done.length && done.every(r => r.status === 'rejected')) throw done[0].reason;
    const seen = new Set();
    const all = done.flatMap(r => (r.status === 'fulfilled' ? r.value : [])).filter(r => !seen.has(r.kind + r.id) && seen.add(r.kind + r.id));
    // A lead that became a student shows once, as the student.
    const admittedLeads = new Set(all.filter(r => r.kind === 'student' && r.leadId).map(r => r.leadId));
    return all.filter(r => !(r.kind === 'lead' && (admittedLeads.has(r.id) || r.admissionId))).slice(0, 8);
};

const LOOK = { student: ['🎓', 'var(--t-lilac)'], lead: ['📥', 'var(--t-blue)'], tele: ['📞', 'var(--t-sage)'], teleAny: ['📞', 'var(--t-sage)'], other: ['👤', 'var(--t-butter)'] };
const lineOf = (r) => (r.kind === 'student' ? ['Student', r.rollNumber, String(r.program || '').replace(/_/g, ' ')]
    : r.kind === 'tele' ? ['My lead', r.phone, stageName(r.stage)]
        : r.kind === 'teleAny' ? ['Telecalling', r.phone, stageName(r.stage), r.assignedToName || 'not given']
            : r.kind === 'other' ? [r.phone, r.who] : ['Enquiry', r.phone, String(r.status || '').replace(/_/g, ' ')]).filter(Boolean).join(' · ');

const GlobalSearch = ({ role, centerId, uid, className = '' }) => {
    const navigate = useNavigate();
    const [q, setQ] = useState('');
    const [res, setRes] = useState(null);
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const input = useRef(null);

    useEffect(() => {
        const onKey = (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); input.current?.focus(); } };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    useEffect(() => {
        if (q.trim().length < 2) { setRes(null); setFailed(false); return undefined; }
        let live = true;
        setBusy(true);
        const t = setTimeout(() => runSearch(q, role, centerId, uid).then(r => { if (live) { setRes(r); setFailed(false); } }).catch(e => { console.error('search', e); if (live) { setRes(null); setFailed(true); } }).finally(() => { if (live) setBusy(false); }), 300);
        return () => { live = false; clearTimeout(t); };
    }, [q, role, centerId, uid]);

    const caller = role === 'TELECALLER';
    const hint = caller ? 'Search my leads: name or phone' : 'Search students, rolls, phones';
    const go = (r) => {
        if (r.kind === 'other') return; // another caller's lead: shown, not opened
        setOpen(false); setQ('');
        navigate(r.kind === 'student' ? `/staff/student/${r.id}` : r.kind === 'tele' ? `/staff/tele/queue?lead=${r.id}` : r.kind === 'teleAny' ? `/staff/tele?phone=${r.phone}` : `/staff/leads/${r.id}`);
    };

    return (
        <div className={`relative ${className}`}>
            <label className="flex items-center gap-2 rounded-full pl-4 pr-2 h-[42px] w-full xl:w-[280px]" style={{ background: 'var(--panel)', color: 'var(--ink)', boxShadow: '0 0 0 1px var(--line)' }}>
                <span className="sr-only">{hint}</span>
                <span aria-hidden="true"><Ico e="🔎" /></span>
                <input ref={input} value={q} onChange={e => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
                    onKeyDown={e => { if (e.key === 'Enter' && res?.[0]) go(res[0]); if (e.key === 'Escape') { setOpen(false); input.current?.blur(); } }}
                    placeholder={hint} className="flex-1 min-w-0 bg-transparent border-0 outline-none focus:outline-none focus:ring-0 text-[13.5px]" style={{ color: "var(--ink)", boxShadow: "none", border: 0 }} />
                <kbd className="hidden xl:inline text-[11.5px] px-2 py-0.5 rounded-full" style={{ background: 'var(--cream)', color: 'var(--muted)' }}>⌘K</kbd>
            </label>
            {open && q.trim().length >= 2 && (
                <div className="absolute right-0 left-0 xl:left-auto mt-2 xl:w-[340px] max-w-[calc(100vw-32px)] rounded-2xl p-2 shell-fade z-50" style={{ background: 'var(--panel)', color: 'var(--ink)', boxShadow: 'var(--card-sh, 0 18px 40px rgba(29,42,34,.14))' }} role="listbox">
                    {busy && !res && <p className="px-3 py-2 text-[13px]" style={{ color: 'var(--muted)' }}>Searching…</p>}
                    {failed && !busy && <p className="px-3 py-2 text-[13px]" style={{ color: 'var(--late)' }}>Could not search. Check the internet and try again.</p>}
                    {res && res.length === 0 && <p className="px-3 py-2 text-[13px]" style={{ color: 'var(--muted)' }}>{ic(caller ? 'Not in your leads. Type the full 10-digit number to see who has it.' : 'No student or enquiry found. Try the full roll number or 10-digit phone.')}</p>}
                    {res?.map(r => (
                        <button key={r.kind + r.id} type="button" role="option" aria-selected="false" onMouseDown={e => e.preventDefault()} onClick={() => go(r)}
                            className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left hover:bg-[var(--cream)]">
                            <span aria-hidden="true" className="w-8 h-8 rounded-full flex items-center justify-center text-[14px]" style={{ background: LOOK[r.kind][1] }}>{ic(LOOK[r.kind][0])}</span>
                            <span className="min-w-0 flex-1">
                                <b className="block text-[13.5px] truncate">{ic(r.studentName || 'No name')}</b>
                                <span className="block text-[11.5px] truncate" style={{ color: 'var(--muted)' }}>{ic(lineOf(r))}</span>
                            </span>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
};

export default GlobalSearch;
