// Team chat: the whole team, plus one room per centre. Everyone signed in can
// read and write in their rooms; only the Director can remove a message.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Seg, Avatar, Empty } from '../../components/j';
import { useToast } from '../../components/j/context';
import { chatRooms, markChatSeen, sendChat, subscribeRoom } from '../../services/chatService';
import { Ico, ic } from '../../components/Ico';

const ROLE = { DIRECTOR: 'Director', MANAGER: 'Manager', ACCOUNTANT: 'Accounts', COUNSELLOR: 'Counsellor', COUNSELOR: 'Counsellor', STAFF: 'Counsellor', TELECALLER: 'Telecaller', FRONT_DESK: 'Front desk', BDE: 'BDE', RECOVERY: 'Recovery' };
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
        try { await sendChat(room, userProfile, text); setText(''); }
        catch (err) { console.error(err); toast?.('⚠️', 'Could not send. Check the internet and try again.'); }
        setBusy(false);
    };

    let lastDay = '';
    return (
        <div className="max-w-[900px] flex flex-col gap-4" style={{ height: 'calc(100dvh - 150px)', minHeight: 460 }}>
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="jb-h text-[28px]"><Ico e="💬" /> Team chat</h1>
                    <p className="jb-sub text-[14px]">Talk to the whole team or your centre. Everyone in the room sees each message.</p>
                </div>
                {rooms.length > 1 && <Seg size="sm" label="Room" value={room} onChange={setRoom} options={rooms.map(r => ({ value: r.id, label: r.label }))} />}
            </div>
            <section className="jb-card flex-1 min-h-0 flex flex-col" style={{ padding: 0 }} aria-label="Messages">
                <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 space-y-2.5" aria-live="polite">
                    {list === null ? <div className="jb-sk h-[240px] rounded-2xl" />
                        : list.length === 0 ? <Empty emoji="💬">No messages yet. Say hello to the team.</Empty>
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
    );
};

export default TeamChat;
