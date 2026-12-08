// Inventory desk (Aditya, 7 Dec 2026): a separate Inventory login looks after
// the stock (T-shirts, books, ID cards, bags…) of its centre and gives a
// student their kit once half the course fee is paid. The Director and the
// centre Manager see it too, and may give a kit early with a reason.
import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { onSnapshot } from 'firebase/firestore';
import { Seg, Card, Empty, Tile, Count } from '../../components/j';
import { useToast } from '../../components/j/context';
import { CENTRES, CENTRE_NAME, programLabel, dateLabel, ago } from '../j/data';
import { normaliseRole } from '../../utils/navItems';
import { inr, dayStart } from '../../components/j/util';
import { Ico, ic } from '../../components/Ico';
import {
    subscribeItems, subscribeMoves, subscribeKitMoves, fetchStudentMoves, addItem, updateItem, moveStock, giveToStudent, takeBack, admissionsQuery,
} from '../../services/inventoryService';
import { KINDS, KIND, isStudying, paidShare, canGetKit, toKit, givenTo, isLow } from './kit';

const pct = (x) => `${Math.floor(x * 100)}%`;
const itemName = (i) => `${i.name}${i.size ? ` (${i.size})` : ''}`;

/* ---------- One student's kit ---------- */
const StudentKit = ({ a, items, user, boss, centre, onClose }) => {
    const toast = useToast();
    const [moves, setMoves] = useState(null);
    const [busy, setBusy] = useState('');
    const [why, setWhy] = useState('');
    const [tick, setTick] = useState(0);
    useEffect(() => {
        let live = true;
        fetchStudentMoves(a.id, centre).then(m => live && setMoves(m)).catch(e => { console.error(e); if (live) setMoves([]); });
        return () => { live = false; };
    }, [a.id, centre, tick]);
    const got = useMemo(() => givenTo(moves || []), [moves]);
    const ok = canGetKit(a);
    const early = !ok && boss;

    const give = async (item) => {
        if (early && !why.trim()) { toast('✍️', 'Write why the kit is given before half the fee is paid'); return; }
        setBusy(item.id);
        try { await giveToStudent(item, a, user, early ? `Given early: ${why.trim()}` : ''); toast('✅', `${itemName(item)} given to ${a.studentName}`); setTick(t => t + 1); }
        catch (e) { console.error(e); toast('⚠️', e.message || 'Could not save'); }
        setBusy('');
    };
    const back = async (item) => {
        setBusy(item.id);
        try { await takeBack(item, a, user, 'Taken back'); toast('↩️', `${itemName(item)} taken back`); setTick(t => t + 1); }
        catch (e) { console.error(e); toast('⚠️', e.message || 'Could not save'); }
        setBusy('');
    };

    return (
        <Card title={a.studentName} sub={`Roll ${a.rollNumber || 'pending'} · ${programLabel(a.program || a.standard)}${a.batchAssigned ? ` · ${a.batchAssigned}` : ''}`}
            right={<button type="button" className="jb-act jb-act-line" onClick={onClose} aria-label="Close"><Ico e="✕" /></button>}>
            <div className="rounded-2xl px-4 py-3 mb-4" style={{ background: ok ? 'var(--okbg)' : 'var(--t-butter)' }}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <b className="text-[14px]">{ic(ok ? 'Half the fee is paid. The kit can be given.' : `Pay ${inr(toKit(a))} more to get the kit`)}</b>
                    <span className="text-[13px] tabular-nums">{ic(`${inr(a.totalPaid || 0)} of ${inr(a.amount || 0)} paid · ${pct(paidShare(a))}`)}</span>
                </div>
                <div className="h-[8px] rounded-full mt-2 overflow-hidden" style={{ background: 'var(--track)' }}>
                    <span className="block h-full rounded-full" style={{ width: `${Math.min(100, paidShare(a) * 100)}%`, background: ok ? 'var(--ok)' : '#E2BE4E' }} />
                </div>
            </div>
            {early && (
                <label className="block mb-3 text-[12px] font-bold" style={{ color: 'var(--muted)' }}>WHY GIVE IT EARLY? (DIRECTOR OR MANAGER ONLY)
                    <input className="jb-input mt-1" value={why} maxLength={120} onChange={e => setWhy(e.target.value)} placeholder="e.g. Fee promised on 15 Dec, Director's OK" />
                </label>
            )}
            {moves === null ? <div className="jb-sk h-[160px] rounded-2xl" /> : items.length === 0 ? <Empty emoji="📦">No items yet. Add them in the Stock tab.</Empty> : (
                <ul className="flex flex-col gap-2">
                    {items.map(i => {
                        const m = got[i.id];
                        return (
                            <li key={i.id} className="flex flex-wrap items-center gap-3 rounded-2xl px-3 py-2.5" style={{ background: 'var(--cream)' }}>
                                <span className="text-[18px]"><Ico e={KIND[i.kind]?.emoji || '📦'} /></span>
                                <span className="flex-1 min-w-[140px]"><b className="block text-[13.5px]">{ic(itemName(i))}</b>
                                    <span className="text-[12px]" style={{ color: m ? 'var(--ok)' : 'var(--muted)' }}>{ic(m ? `Given ${dateLabel(m.atMs)} by ${m.by}` : `${i.stock || 0} in stock`)}</span></span>
                                {i.kind === 'IDCARD' && <Link to={`/staff/id-card/${a.id}`} className="jb-act jb-act-line !py-1.5 text-[12.5px]"><Ico e="🖨️" /> Print ID card</Link>}
                                {m
                                    ? <button type="button" className="jb-act jb-act-line !py-1.5 text-[12.5px]" disabled={busy === i.id} onClick={() => back(i)}>{ic(busy === i.id ? 'Saving…' : 'Take back')}</button>
                                    : <button type="button" className="jb-act jb-act-ink !py-1.5 text-[12.5px]" disabled={busy === i.id || !(ok || boss) || !(i.stock > 0)} onClick={() => give(i)}>{ic(busy === i.id ? 'Saving…' : !(i.stock > 0) ? 'Out of stock' : early ? 'Give early' : 'Give')}</button>}
                            </li>
                        );
                    })}
                </ul>
            )}
        </Card>
    );
};

/* ---------- Give to students ---------- */
const NO_BATCH = '__none';
const batchOf = (a) => String(a.batchAssigned || '').trim();

const GiveTab = ({ centre, items, user, boss }) => {
    const [list, setList] = useState(null);
    const [kit, setKit] = useState([]);
    const [q, setQ] = useState('');
    const [only, setOnly] = useState('READY');
    const [batch, setBatch] = useState('');
    const [pick, setPick] = useState(null);
    useEffect(() => onSnapshot(admissionsQuery(centre), (s) => setList(s.docs.map(d => ({ id: d.id, ...d.data() })).filter(isStudying)),
        (e) => { console.error(e); setList([]); }), [centre]);
    useEffect(() => subscribeKitMoves(centre, setKit), [centre]);
    // What each student holds now: admissionId -> { itemId: move }.
    const holds = useMemo(() => {
        const by = {};
        kit.forEach(m => { if (m.admissionId) (by[m.admissionId] = by[m.admissionId] || []).push(m); });
        const out = {};
        Object.entries(by).forEach(([id, ms]) => { out[id] = Object.values(givenTo(ms)); });
        return out;
    }, [kit]);
    const got = (a) => holds[a.id] || [];
    const batches = useMemo(() => {
        const n = {};
        (list || []).forEach(a => { const b = batchOf(a) || NO_BATCH; n[b] = n[b] || { all: 0, ready: 0 }; n[b].all++; if (canGetKit(a)) n[b].ready++; });
        return Object.entries(n).sort(([x], [y]) => (x === NO_BATCH) - (y === NO_BATCH) || x.localeCompare(y, 'en', { numeric: true }));
    }, [list]);
    const inBatch = (a) => !batch || (batch === NO_BATCH ? !batchOf(a) : batchOf(a) === batch);
    const fits = (a) => only === 'ALL' || (only === 'READY' ? canGetKit(a) : only === 'TODO' ? canGetKit(a) && got(a).length === 0 : !canGetKit(a));
    const shown = useMemo(() => {
        const t = q.trim().toLowerCase();
        return (list || []).filter(a => inBatch(a) && fits(a)
            && (!t || [a.studentName, a.rollNumber, a.phone, a.parentPhone, a.fatherPhone].some(x => String(x || '').toLowerCase().includes(t))))
            .sort((a, b) => (batchOf(a) || '~').localeCompare(batchOf(b) || '~', 'en', { numeric: true }) || String(a.studentName || '').localeCompare(String(b.studentName || '')));
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [list, q, only, batch, holds]);
    const scope = (list || []).filter(inBatch);
    const ready = scope.filter(canGetKit).length;
    const todo = scope.filter(a => canGetKit(a) && got(a).length === 0).length;
    if (pick) return <StudentKit a={pick} items={items} user={user} boss={boss} centre={centre} onClose={() => setPick(null)} />;
    const rows = shown.slice(0, 150);
    return (
        <Card title="Give the kit" sub="Students who have paid half the course fee can get their T-shirt, books and ID card.">
            <div className="flex flex-wrap gap-2 mb-3">
                <input className="jb-input flex-1 min-w-[200px]" value={q} onChange={e => setQ(e.target.value)} placeholder="Name, roll no or phone" aria-label="Find a student" />
                <select className="jb-input !w-auto min-w-[180px]" value={batch} onChange={e => setBatch(e.target.value)} aria-label="Batch">
                    <option value="">All batches</option>
                    {batches.map(([b, n]) => <option key={b} value={b}>{`${b === NO_BATCH ? 'No batch yet' : b} · ${n.ready} of ${n.all} can get kit`}</option>)}
                </select>
            </div>
            <div className="mb-3">
                <Seg size="sm" label="Show" value={only} onChange={setOnly} options={[{ value: 'READY', label: `Can get kit · ${ready}` }, { value: 'TODO', label: `Not given yet · ${todo}` }, { value: 'WAIT', label: 'Paid less than half' }, { value: 'ALL', label: 'Everyone' }]} />
            </div>
            {list === null ? <div className="jb-sk h-[240px] rounded-2xl" /> : shown.length === 0 ? <Empty emoji="🔎">No students match.</Empty> : (
                <ul className="flex flex-col gap-1.5">
                    {rows.map((a, i) => {
                        const b = batchOf(a), head = i === 0 || batchOf(rows[i - 1]) !== b;
                        const n = rows.filter(x => batchOf(x) === b).length;
                        const has = got(a);
                        return (
                            <li key={a.id}>
                                {head && <div className="flex items-center justify-between px-1 pt-3 pb-1.5"><b className="text-[13px]">{ic(b || 'No batch yet')}</b><span className="text-[12px]" style={{ color: 'var(--muted)' }}>{ic(`${n} student${n === 1 ? '' : 's'}`)}</span></div>}
                                <button type="button" onClick={() => setPick(a)} className="w-full flex flex-wrap items-center gap-3 rounded-2xl px-3 py-2.5 text-left jb-lift" style={{ background: 'var(--cream)' }}>
                                    <span className="flex-1 min-w-[160px]"><b className="block text-[13.5px]">{ic(a.studentName || 'No name')}</b>
                                        <span className="text-[12px]" style={{ color: 'var(--muted)' }}>{ic(`Roll ${a.rollNumber || 'pending'} · ${programLabel(a.program || a.standard)}`)}</span>
                                        <span className="block text-[12px]" style={{ color: has.length ? 'var(--ok)' : 'var(--muted)' }}>{ic(has.length ? `Got: ${has.map(m => m.itemName).join(', ')}` : 'Nothing given yet')}</span></span>
                                    <span className="text-[12.5px] tabular-nums" style={{ color: 'var(--muted)' }}>{ic(`${pct(paidShare(a))} paid`)}</span>
                                    <span className={`jb-tag ${canGetKit(a) ? 'jb-tag-ok' : 'jb-tag-soft'}`}>{ic(canGetKit(a) ? 'Can get kit' : `${inr(toKit(a))} to go`)}</span>
                                </button>
                            </li>
                        );
                    })}
                </ul>
            )}
            {shown.length > rows.length && <p className="text-[12.5px] mt-2" style={{ color: 'var(--muted)' }}>{ic(`Showing ${rows.length} of ${shown.length}. Pick a batch or search to find the rest.`)}</p>}
        </Card>
    );
};

/* ---------- Stock ---------- */
const StockTab = ({ centre, items, user }) => {
    const toast = useToast();
    const [f, setF] = useState({ name: '', kind: 'TSHIRT', size: '', stock: '', minStock: '10' });
    const [busy, setBusy] = useState('');
    const [qty, setQty] = useState({});
    const [note, setNote] = useState({});
    const add = async () => {
        setBusy('add');
        try { await addItem({ ...f, centerId: centre }, user); toast('📦', `${f.name} added`); setF(x => ({ ...x, name: '', size: '', stock: '' })); }
        catch (e) { console.error(e); toast('⚠️', e.message || 'Could not add'); }
        setBusy('');
    };
    const move = async (i, sign) => {
        const n = Math.abs(Math.round(Number(qty[i.id]) || 0));
        if (!n) { toast('🔢', 'Enter how many'); return; }
        if (sign < 0 && !String(note[i.id] || '').trim()) { toast('✍️', 'Write why stock is removed (damaged, lost…)'); return; }
        setBusy(i.id);
        try { await moveStock({ item: i, qty: sign * n, type: sign > 0 ? 'IN' : 'ADJUST', note: note[i.id] || (sign > 0 ? 'New stock' : '') }, user); toast(sign > 0 ? '📥' : '📤', `${itemName(i)}: ${sign > 0 ? '+' : '-'}${n}`); setQty(x => ({ ...x, [i.id]: '' })); setNote(x => ({ ...x, [i.id]: '' })); }
        catch (e) { console.error(e); toast('⚠️', e.message || 'Could not save'); }
        setBusy('');
    };
    return (
        <div className="space-y-4">
            <Card title="Stock" sub="Add new stock when it arrives. Remove stock only for damaged or lost items, with a reason.">
                {items.length === 0 ? <Empty emoji="📦">No items yet. Add the first one below.</Empty> : (
                    <ul className="flex flex-col gap-2">
                        {items.map(i => (
                            <li key={i.id} className="flex flex-wrap items-center gap-2 rounded-2xl px-3 py-2.5" style={{ background: 'var(--cream)' }}>
                                <span className="text-[18px]"><Ico e={KIND[i.kind]?.emoji || '📦'} /></span>
                                <span className="flex-1 min-w-[150px]"><b className="block text-[13.5px]">{ic(itemName(i))}</b>
                                    <span className="text-[12px]" style={{ color: 'var(--muted)' }}>{ic(`${KIND[i.kind]?.label || 'Other'} · warn below ${i.minStock || 0}`)}</span></span>
                                <b className="text-[18px] tabular-nums min-w-[48px] text-right" style={{ color: isLow(i) ? 'var(--late)' : 'var(--ink)' }}>{ic(i.stock || 0)}</b>
                                {isLow(i) && <span className="jb-tag jb-tag-late">Low</span>}
                                <input className="jb-input !w-[76px]" type="number" min="1" inputMode="numeric" placeholder="Qty" aria-label={`Quantity for ${itemName(i)}`} value={qty[i.id] || ''} onChange={e => setQty(x => ({ ...x, [i.id]: e.target.value }))} />
                                <input className="jb-input !w-[160px]" placeholder="Note (bill no, reason)" aria-label={`Note for ${itemName(i)}`} value={note[i.id] || ''} maxLength={120} onChange={e => setNote(x => ({ ...x, [i.id]: e.target.value }))} />
                                <button type="button" className="jb-act jb-act-ink !py-1.5 text-[12.5px]" disabled={busy === i.id} onClick={() => move(i, 1)}><Ico e="➕" /> Add</button>
                                <button type="button" className="jb-act jb-act-line !py-1.5 text-[12.5px]" disabled={busy === i.id} onClick={() => move(i, -1)}>Remove</button>
                                <button type="button" className="jb-act jb-act-line !py-1.5 text-[12.5px]" aria-label={`Hide ${itemName(i)}`} title="Hide this item (its history stays)" onClick={() => updateItem(i.id, { active: false }).catch(e => toast('⚠️', e.message))}><Ico e="🗑️" /></button>
                            </li>
                        ))}
                    </ul>
                )}
            </Card>
            <Card title="New item" sub="For T-shirts, add one item per size.">
                <div className="flex flex-wrap gap-2 items-end">
                    <label className="text-[12px] font-bold flex-1 min-w-[160px]" style={{ color: 'var(--muted)' }}>NAME<input className="jb-input mt-1" value={f.name} maxLength={60} onChange={e => setF(x => ({ ...x, name: e.target.value }))} placeholder="e.g. Physics book Part 1" /></label>
                    <label className="text-[12px] font-bold" style={{ color: 'var(--muted)' }}>KIND
                        <select className="jb-input mt-1 !w-auto" value={f.kind} onChange={e => setF(x => ({ ...x, kind: e.target.value }))}>{KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}</select></label>
                    <label className="text-[12px] font-bold" style={{ color: 'var(--muted)' }}>SIZE<input className="jb-input mt-1 !w-[80px]" value={f.size} maxLength={12} onChange={e => setF(x => ({ ...x, size: e.target.value }))} placeholder="M" /></label>
                    <label className="text-[12px] font-bold" style={{ color: 'var(--muted)' }}>IN STOCK<input className="jb-input mt-1 !w-[90px]" type="number" min="0" value={f.stock} onChange={e => setF(x => ({ ...x, stock: e.target.value }))} placeholder="0" /></label>
                    <label className="text-[12px] font-bold" style={{ color: 'var(--muted)' }}>WARN BELOW<input className="jb-input mt-1 !w-[90px]" type="number" min="0" value={f.minStock} onChange={e => setF(x => ({ ...x, minStock: e.target.value }))} /></label>
                    <button type="button" className="jb-act jb-act-ink" disabled={busy === 'add' || !f.name.trim()} onClick={add}><Ico e="➕" /> Add item</button>
                </div>
            </Card>
        </div>
    );
};

/* ---------- History ---------- */
const TYPE = { IN: 'Stock in', ISSUE: 'Given', RETURN: 'Taken back', ADJUST: 'Removed' };
const HistoryTab = ({ moves }) => (
    <Card title="History" sub="Every stock change and every item given, newest first.">
        {moves.length === 0 ? <Empty emoji="🧾">Nothing yet.</Empty> : (
            <div className="overflow-x-auto -mx-2">
                <table className="w-full text-[13px]" style={{ minWidth: 640 }}>
                    <thead><tr className="text-left text-[12px]" style={{ color: 'var(--muted)' }}>{['When', 'Item', 'What', 'Qty', 'Student', 'By', 'Note'].map(h => <th key={h} className="px-2 py-2 font-semibold">{h}</th>)}</tr></thead>
                    <tbody>{moves.map(m => (
                        <tr key={m.id} style={{ borderTop: '1px solid var(--line)' }}>
                            <td className="px-2 py-2 whitespace-nowrap" style={{ color: 'var(--muted)' }}>{ic(ago(m.atMs))}</td>
                            <td className="px-2 py-2 font-semibold">{ic(m.itemName)}</td>
                            <td className="px-2 py-2">{ic(TYPE[m.type] || m.type)}</td>
                            <td className="px-2 py-2 tabular-nums font-bold" style={{ color: m.qty > 0 ? 'var(--ok)' : 'var(--late)' }}>{ic(m.qty > 0 ? `+${m.qty}` : m.qty)}</td>
                            <td className="px-2 py-2">{ic(m.studentName ? `${m.studentName}${m.rollNumber ? ` (${m.rollNumber})` : ''}` : '—')}</td>
                            <td className="px-2 py-2">{ic(m.by)}</td>
                            <td className="px-2 py-2" style={{ color: 'var(--muted)' }}>{ic(m.note || '')}</td>
                        </tr>))}</tbody>
                </table>
            </div>
        )}
    </Card>
);

const InventoryHome = ({ userProfile }) => {
    const role = normaliseRole(userProfile?.role);
    const isDir = role === 'DIRECTOR';
    const boss = isDir || role === 'MANAGER';
    const [centre, setCentre] = useState(isDir ? 'UN_COLLEGE' : (userProfile?.centerId || 'UN_COLLEGE'));
    const [tab, setTab] = useState('GIVE');
    const [items, setItems] = useState([]);
    const [moves, setMoves] = useState([]);
    useEffect(() => subscribeItems(centre, setItems), [centre]);
    useEffect(() => subscribeMoves(centre, setMoves), [centre]);
    const today = dayStart(Date.now());
    const givenToday = moves.filter(m => m.type === 'ISSUE' && m.atMs >= today).length;
    const low = items.filter(isLow);
    return (
        <div className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="jb-h text-[26px]">Inventory</h1>
                    <p className="jb-sub text-[14px]">{ic(`Kits and stock · ${CENTRE_NAME[centre] || centre}`)}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                    {isDir && <Seg size="sm" label="Centre" options={CENTRES.filter(c => c.value !== 'ALL')} value={centre} onChange={setCentre} />}
                    <Seg size="sm" label="View" value={tab} onChange={setTab} pillBg="var(--ink)" onInk="var(--on-ink)"
                        options={[{ value: 'GIVE', label: '🎒 Give kit' }, { value: 'STOCK', label: '📦 Stock' }, { value: 'HISTORY', label: '🧾 History' }]} />
                </div>
            </div>
            <div className="jb-grid4">
                <Tile tone="sage" emoji="📦" title="Items" value={<Count value={items.length} />} sub={`${items.reduce((s, i) => s + (Number(i.stock) || 0), 0).toLocaleString('en-IN')} pieces in stock`} />
                <Tile tone="coral" emoji="⚠️" title="Running low" value={<Count value={low.length} />} sub={low.length ? low.slice(0, 2).map(itemName).join(', ') : 'All fine'} delay={60} />
                <Tile tone="blue" emoji="🎒" title="Given today" value={<Count value={givenToday} />} sub="Items handed to students" delay={120} />
                <Tile tone="butter" emoji="🧾" title="Last change" value={moves[0] ? ago(moves[0].atMs) : '—'} sub={moves[0] ? `${TYPE[moves[0].type] || ''}: ${moves[0].itemName}` : 'No changes yet'} delay={180} />
            </div>
            {tab === 'GIVE' && <GiveTab centre={centre} items={items} user={userProfile} boss={boss} />}
            {tab === 'STOCK' && <StockTab centre={centre} items={items} user={userProfile} />}
            {tab === 'HISTORY' && <HistoryTab moves={moves} />}
        </div>
    );
};

export default InventoryHome;
