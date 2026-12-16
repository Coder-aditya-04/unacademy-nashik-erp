// Team chat: the whole team, one room per centre, and one-to-one chats with
// any colleague (Aditya, 6 Dec 2026). Only the Director can remove a message.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Avatar, Empty } from '../../components/j';
import { useToast } from '../../components/j/context';
import { chatRooms, chatSeenAt, dmOther, dmRoom, fetchPeople, isDm, markChatSeen, sendChat, sendDm, subscribeMyChats, subscribeRoom } from '../../services/chatService';
import { Ico, ic } from '../../components/Ico';

const ROLE = { DIRECTOR: 'Director', MANAGER: 'Manager', ACCOUNTANT: 'Accounts', COUNSELLOR: 'Counsellor', COUNSELOR: 'Counsellor', STAFF: 'Counsellor', TELECALLER: 'Telecaller', FRONT_DESK: 'Front desk', BDE: 'BDE', RECOVERY: 'Recovery', INVENTORY: 'Inventory' };
const msOf = (v) => (v?.toMillis ? v.toMillis() : v?.seconds ? v.seconds * 1000 : Number(v) || 0);
const timeOf = (ms) => new Date(ms).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const dayOf = (ms) => {
    const d = new Date(ms), t = new Date();
    const y = new Date(t.getFullYear(), t.getMonth(), t.getDate() - 1);
    if (d.toDateString() === t.toDateString()) return 'Today';
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

const TeamChat = ({ userProfile }) => {
    const toast = useToast();
    const rooms = useMemo(() => chatRooms(userProfile), [userProfile]);
    const [room, setRoom] = useState('ALL');
    const [list, setList] = useState(null);
    const [text, setText] = useState('');
    const [busy, setBusy] = useState(false);
    const end = useRef(null);
    const uid = userProfile?.uid;
    const [dms, setDms] = useState([]);
    const [people, setPeople] = useState(null);
    const [picking, setPicking] = useState(false);
    const [find, setFind] = useState('');
    const [open, setOpen] = useState(false); // phone: the list or one chat
    useEffect(() => (uid ? subscribeMyChats(uid, setDms) : undefined), [uid]);
    useEffect(() => { if (picking && people === null) fetchPeople(userProfile).then(setPeople).catch(() => setPeople([])); }, [picking, people, userProfile]);
    const other = isDm(room) ? (() => { const id = dmOther(room, uid); const t = dms.find(d => d.id === room); return { uid: id, name: t?.names?.[id] || (people || []).find(p => p.uid === id)?.name || 'Colleague' }; })() : null;
    const title = other ? other.name : rooms.find(r => r.id === room)?.label || 'Team';
    const go = (r) => { setRoom(r); setOpen(true); setPicking(false); };
    const shown = (people || []).filter(p => !find.trim() || p.name.toLowerCase().includes(find.trim().toLowerCase()));

    useEffect(() => { setList(null); return subscribeRoom(room, setList); }, [room]);
    useEffect(() => {
        if (!list) return;
        end.current?.scrollIntoView({ block: 'end' });
        if (uid) markChatSeen(uid, room, Math.max(Date.now(), ...list.map(m => msOf(m.createdAt))));
    }, [list, room, uid]);

    const send = async (e) => {
        e?.preventDefault();
        if (!text.trim() || busy) return;
        setBusy(true);
        try { if (other) await sendDm(room, userProfile, other, text); else await sendChat(room, userProfile, text); setText(''); }
        catch (err) { console.error(err); toast?.('⚠️', 'Could not send. Check the internet and try again.'); }
        setBusy(false);
    };

    let lastDay = '';
    return (
        <div className="max-w-[1100px] flex flex-col gap-4" style={{ height: 'calc(100dvh - 150px)', minHeight: 460 }}>
            <div>
                <h1 className="jb-h text-[28px]"><Ico e="💬" /> Team chat</h1>
                <p className="jb-sub text-[14px]">Talk to the whole team, your centre, or one person.</p>
            </div>
            <div className="flex-1 min-h-0 grid md:grid-cols-[280px_1fr] gap-4">
            <aside className={`jb-card min-h-0 flex-col ${open ? 'hidden md:flex' : 'flex'}`} style={{ padding: 12 }} aria-label="Chats">
                <button type="button" className="jb-act jb-act-ink justify-center" onClick={() => setPicking(p => !p)}>{ic(picking ? 'Close' : '+ New chat with a person')}</button>
                {picking && (
                    <div className="mt-2 flex flex-col min-h-0" style={{ maxHeight: '50%' }}>
                        <input value={find} onChange={e => setFind(e.target.value)} placeholder="Search a name" aria-label="Search a name" className="jb-input" autoFocus />
                        <div className="overflow-y-auto mt-1.5 space-y-1">
                            {people === null ? <div className="jb-sk h-[80px] rounded-xl" /> : shown.map(p => (
                                <button key={p.uid} type="button" onClick={() => go(dmRoom(uid, p.uid))} className="w-full flex items-center gap-2 rounded-xl px-2 py-1.5 text-left jb-lift" style={{ background: 'var(--cream)' }}>
                                    <Avatar name={p.name} size={28} /><span className="min-w-0"><b className="block text-[13px] truncate">{ic(p.name)}</b><span className="text-[11.5px]" style={{ color: 'var(--muted)' }}>{ic(ROLE[p.role] || p.role)}{p.centreLabel ? ` · ${p.centreLabel}` : ''}</span></span>
                                </button>
                            ))}
                        </div>
                    </div>
                )}
                <div className="overflow-y-auto mt-3 space-y-1 flex-1 min-h-0">
                    <p className="text-[11.5px] font-bold px-1" style={{ color: 'var(--muted)' }}>GROUPS</p>
                    {rooms.map(r => (
                        <button key={r.id} type="button" aria-current={room === r.id} onClick={() => go(r.id)} className="w-full text-left rounded-xl px-3 py-2 text-[13.5px] font-semibold" style={{ background: room === r.id ? 'var(--t-sage)' : 'transparent' }}>{ic(r.label)}</button>
                    ))}
                    <p className="text-[11.5px] font-bold px-1 pt-2" style={{ color: 'var(--muted)' }}>ONE-TO-ONE</p>
                    {dms.length === 0 && <p className="text-[12.5px] px-1" style={{ color: 'var(--muted)' }}>No chats yet. Press New chat to message a person.</p>}
                    {dms.map(d => {
                        const id = dmOther(d.id, uid); const unread = d.lastBy !== uid && (d.lastAt?.toMillis?.() || 0) > chatSeenAt(uid, d.id);
                        return (
                            <button key={d.id} type="button" aria-current={room === d.id} onClick={() => go(d.id)} className="w-full flex items-center gap-2 rounded-xl px-2 py-1.5 text-left" style={{ background: room === d.id ? 'var(--t-sage)' : 'transparent' }}>
                                <Avatar name={d.names?.[id] || '?'} size={30} />
                                <span className="min-w-0 flex-1"><b className="block text-[13.5px] truncate">{ic(d.names?.[id] || 'Colleague')}</b><span className="block text-[12px] truncate" style={{ color: 'var(--muted)' }}>{ic(d.lastBy === uid ? 'You: ' : '')}{ic(d.lastText)}</span></span>
                                {unread && <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: 'var(--ok)' }} aria-label="New message" />}
                            </button>
                        );
                    })}
                </div>
            </aside>
            <section className={`jb-card min-h-0 flex-col ${open ? 'flex' : 'hidden md:flex'}`} style={{ padding: 0 }} aria-label="Messages">
                <div className="flex items-center gap-2 px-4 py-3" style={{ borderBottom: '1px solid var(--line)' }}>
                    <button type="button" className="md:hidden jb-act jb-act-line !py-1 !px-2.5" onClick={() => setOpen(false)} aria-label="Back to chats">‹</button>
                    {other && <Avatar name={other.name} size={30} />}
                    <b className="text-[15px] truncate">{ic(title)}</b>
                    {other && <span className="text-[12px]" style={{ color: 'var(--muted)' }}>only you two see this</span>}
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 space-y-2.5" aria-live="polite">
                    {list === null ? <div className="jb-sk h-[240px] rounded-2xl" />
                        : list.length === 0 ? <Empty emoji="💬">{ic(other ? `Say hello to ${other.name}.` : 'No messages yet. Say hello to the team.')}</Empty>
                        : list.map(m => {
                            const ms = msOf(m.createdAt), mine = m.byUid === uid, day = dayOf(ms);
                            const head = day !== lastDay; lastDay = day;
                            return (
                                <React.Fragment key={m.id}>
                                    {head && <p className="text-center text-[11.5px] font-bold py-1" style={{ color: 'var(--muted)' }}>{ic(day)}</p>}
                                    <div className={`flex items-end gap-2 ${mine ? 'justify-end' : ''}`}>
                                        {!mine && <Avatar name={m.by} size={30} />}
                                        <div className="max-w-[78%] rounded-[18px] px-3.5 py-2 jb-rise" style={{ background: mine ? 'var(--t-sage)' : 'var(--cream)', borderBottomRightRadius: mine ? 6 : 18, borderBottomLeftRadius: mine ? 18 : 6 }}>
                                            {!mine && <p className="text-[11.5px] font-bold" style={{ color: 'var(--muted)' }}>{ic(m.by)}{ic(ROLE[m.role] ? ` · ${ROLE[m.role]}` : '')}</p>}
                                            <p className="text-[14px] whitespace-pre-wrap break-words">{ic(m.text)}</p>
                                            <p className="text-[10.5px] text-right mt-0.5 tabular-nums" style={{ color: 'var(--muted)' }}>{timeOf(ms)}</p>
                                        </div>
                                    </div>
                                </React.Fragment>
                            );
                        })}
                    <div ref={end} />
                </div>
                <form onSubmit={send} className="flex items-end gap-2 p-3" style={{ borderTop: '1px solid var(--line)' }}>
                    <textarea value={text} onChange={e => setText(e.target.value)} rows={1} maxLength={1000} placeholder="Write a message…" aria-label="Message"
                        className="jb-input flex-1 resize-none" style={{ minHeight: 44, maxHeight: 120 }}
                        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
                    <button type="submit" disabled={busy || !text.trim()} className="jb-act jb-act-ink">Send</button>
                </form>
            </section>
            </div>
        </div>
    );
};

export default TeamChat;
