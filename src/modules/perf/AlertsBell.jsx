// The bell in the header: today's nudges for this person (talk-time target,
// where they stand against the team, fees due today on their students, new
// enquiries given to them; for a Manager, who is behind). In the Android app a
// new nudge also rings the phone once.
import { subscribeVisibleCalls, missedWithCallBack } from '../../services/missedCalls';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Contact, Layer } from '../../components/j';
import { useToast } from '../../components/j/context';
import { useBoard } from './useBoard';
import { subscribeMyNewLeads } from '../../services/perfService';
import { fetchUpcomingInstallments } from '../../services/paymentService';
import { inApp } from '../../services/phone';
import { CALL_LOGGED, CALL_PERMISSION, REC_MISSING } from '../../services/callTracker';
import { CHAT_SEEN, chatRooms, chatSeenAt, dmOther, subscribeLatest, subscribeMyChats } from '../../services/chatService';
import { buildAlerts, hms, isCaller, isCounsellor } from '../../utils/targets';
import { Ico, ic } from '../../components/Ico';

// 98765 43210
const prettyPhone = (p) => (String(p).length === 10 ? `${String(p).slice(0, 5)} ${String(p).slice(5)}` : String(p));

const SEEN = {};

const readSet = (k) => { try { return new Set(JSON.parse(localStorage.getItem(k) || '[]')); } catch { return new Set(); } };
const writeSet = (k, set) => { try { localStorage.setItem(k, JSON.stringify([...set].slice(-200))); } catch { /* storage blocked */ } };
const idNum = (s) => { let h = 7; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h) % 2000000000; };

const ring = async (list) => {
    try {
        let p = await LocalNotifications.checkPermissions();
        if (p.display === 'prompt') p = await LocalNotifications.requestPermissions();
        if (p.display !== 'granted') return;
        await LocalNotifications.schedule({ notifications: list.map((a, i) => ({ id: idNum(a.id), title: `${a.emoji} ${a.title}`, body: a.body, schedule: { at: new Date(Date.now() + 1000 + i * 400) }, extra: { route: a.route } })) });
    } catch (e) { console.error('alerts ring', e); }
};

const AlertsBell = ({ userProfile, hero = false }) => {
    const navigate = useNavigate();
    const toast = useToast();
    const uid = userProfile?.uid;
    const role = String(userProfile?.role || '').toUpperCase();
    const caller = isCaller(role);
    const counsellor = isCounsellor(role);
    const boss = role === 'MANAGER' || role === 'DIRECTOR';
    const { rows } = useBoard({ period: 'TODAY', centre: userProfile?.centerId || 'ALL', money: counsellor, mine: caller ? uid : null });
    const [fees, setFees] = useState([]);
    const [newLeads, setNewLeads] = useState([]);
    const [now, setNow] = useState(() => new Date());
    const [open, setOpen] = useState(false);
    const seenKey = `kap_alerts_seen_${uid}`, rungKey = `kap_alerts_rung_${uid}`;
    const [seen, setSeen] = useState(() => readSet(seenKey));
    const [chat, setChat] = useState({}); // room -> latest message
    const [chatTick, setChatTick] = useState(0);
    const rooms = useMemo(() => chatRooms(userProfile), [userProfile]);
    // Automatic rule: a parent's missed call not rung back within 30 minutes.
    const [calls, setCalls] = useState([]);
    const watchesCalls = caller || boss;
    useEffect(() => (watchesCalls && uid ? subscribeVisibleCalls(userProfile, Date.now() - 2 * 864e5, setCalls) : undefined), [watchesCalls, uid, userProfile]);
    const missedAlerts = useMemo(() => missedWithCallBack(calls)
        .filter(c => !c.back && now.getTime() - c.ms > 30 * 60000 && (boss || c.byUid === uid))
        .slice(0, 8)
        // 21 Dec 2026 (Aditya): show the number that rang, and let whoever sees
        // the alert call it back straight from here. The call back is saved like
        // any other call, so the alert clears for everyone once it is made.
        .map(c => ({
            id: `missed-${c.id}`, emoji: '📵', tone: 'var(--t-coral)',
            title: `${c.studentName || 'A parent'} called${boss && c.byUid !== uid ? ` ${c.by || 'staff'}` : ''} and nobody has called back`,
            body: `${c.p ? `${prettyPhone(c.p)} · ` : ''}Missed at ${new Date(c.ms).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}. Tap Call to ring back.`,
            route: '/staff/missed-calls',
            call: c.p ? { phone: c.p, name: c.studentName || '' } : null,
        })),
    [calls, now, boss, uid]);

    useEffect(() => { const t = setInterval(() => setNow(new Date()), 120000); return () => clearInterval(t); }, []);
    useEffect(() => {
        if (!counsellor || !userProfile) return undefined;
        let live = true;
        const load = () => fetchUpcomingInstallments(userProfile).then(l => { if (live) setFees((l || []).filter(i => i.daysLeft === 0)); }).catch(() => {});
        load(); const t = setInterval(load, 10 * 60000);
        return () => { live = false; clearInterval(t); };
    }, [counsellor, userProfile]);
    useEffect(() => (counsellor && uid ? subscribeMyNewLeads(uid, setNewLeads) : undefined), [counsellor, uid]);
    // A counsellor's call from the app was counted: say so.
    useEffect(() => {
        // Two bells can be mounted (phone header and desk header): toast once.
        const once = (k) => { if (SEEN[k] && Date.now() - SEEN[k] < 2000) return false; SEEN[k] = Date.now(); return true; };
        const on = (e) => once('call') && toast?.('📞', `Call with ${e.detail?.name || 'parent'} saved${e.detail?.talkSeconds ? `: ${hms(e.detail.talkSeconds)}` : ''}`);
        const ask = () => once('perm') && toast?.('⚠️', 'Allow "Call logs" and "Music and audio" for KAP ERP in phone Settings › Apps › Permissions, so talk time and recordings are saved.');
        const rec = () => once('rec') && toast?.('🎙️', 'Recording not found. Check call recording is on in the Phone app, and the recordings folder is chosen (My profile › Call recordings).');
        window.addEventListener(CALL_LOGGED, on);
        window.addEventListener(CALL_PERMISSION, ask);
        window.addEventListener(REC_MISSING, rec);
        return () => { window.removeEventListener(CALL_LOGGED, on); window.removeEventListener(CALL_PERMISSION, ask); window.removeEventListener(REC_MISSING, rec); };
    }, [toast]);

    // Newest team-chat message in each of my rooms.
    useEffect(() => {
        if (!uid) return undefined;
        const stops = rooms.map(r => subscribeLatest(r.id, (m) => setChat(c => ({ ...c, [r.id]: m }))));
        stops.push(subscribeMyChats(uid, (list) => setChat(c => ({ ...c, __dms: list }))));
        const on = () => setChatTick(t => t + 1);
        window.addEventListener(CHAT_SEEN, on);
        return () => { stops.forEach(f => f()); window.removeEventListener(CHAT_SEEN, on); };
    }, [uid, rooms]);
    const chatAlerts = useMemo(() => {
        void chatTick;
        return rooms.flatMap(r => {
            const m = chat[r.id];
            const ms = m?.createdAt?.toMillis ? m.createdAt.toMillis() : 0;
            if (!m || m.byUid === uid || !ms || ms <= chatSeenAt(uid, r.id)) return [];
            return [{ id: `chat-${r.id}-${m.id}`, emoji: '💬', tone: 'var(--t-blue)', title: `${m.by} in ${r.label.replace(/^\S+\s/, '')}`, body: m.text.length > 90 ? `${m.text.slice(0, 90)}…` : m.text, route: '/staff/chat' }];
        }).concat((chat.__dms || []).flatMap(d => {
            const ms = d.lastAt?.toMillis ? d.lastAt.toMillis() : 0;
            if (d.lastBy === uid || !ms || ms <= chatSeenAt(uid, d.id)) return [];
            return [{ id: `dm-${d.id}-${ms}`, emoji: '💬', tone: 'var(--t-lilac)', title: `${d.names?.[dmOther(d.id, uid)] || 'A colleague'} sent you a message`, body: d.lastText || '', route: '/staff/chat' }];
        }));
    }, [chat, rooms, uid, chatTick]);

    const alerts = useMemo(() => {
        if (!rows) return [...missedAlerts, ...chatAlerts];
        const me = caller ? rows.find(r => r.uid === uid) || null : null;
        const team = me ? rows.filter(r => isCounsellor(r.role) === counsellor) : [];
        const behind = boss ? rows.filter(r => r.todayTarget > 0 && r.todayPct < 60) : [];
        return [...missedAlerts, ...chatAlerts, ...buildAlerts({ role, me, team, feesToday: fees, newLeads, behind, now })];
    }, [rows, caller, counsellor, boss, uid, role, fees, newLeads, now, chatAlerts, missedAlerts]);

    const unread = alerts.filter(a => !seen.has(a.id));

    // Ring the phone once for each new nudge (Android app only).
    useEffect(() => {
        if (!inApp() || !uid || !unread.length) return;
        const rung = readSet(rungKey);
        const fresh = unread.filter(a => !rung.has(a.id));
        if (!fresh.length) return;
        fresh.forEach(a => rung.add(a.id)); writeSet(rungKey, rung);
        ring(fresh);
    }, [unread, uid, rungKey]);

    const markAll = () => { const s = new Set([...seen, ...alerts.map(a => a.id)]); setSeen(s); writeSet(seenKey, s); };
    const go = (a) => { const s = new Set([...seen, a.id]); setSeen(s); writeSet(seenKey, s); setOpen(false); navigate(a.route); };

    const btn = hero
        ? <button type="button" className="app-hero-btn relative" aria-label={`Alerts, ${unread.length} new`} aria-expanded={open} onClick={() => setOpen(o => !o)}>
            <span aria-hidden="true" className="text-[18px]"><Ico e="🔔" /></span>{unread.length > 0 && <span className="app-hero-dot" aria-hidden="true" />}
        </button>
        : <button type="button" aria-label={`Alerts, ${unread.length} new`} aria-expanded={open} onClick={() => setOpen(o => !o)}
            className="relative w-[42px] h-[42px] rounded-full flex items-center justify-center shrink-0" style={{ background: 'var(--panel)', boxShadow: '0 0 0 1px var(--line)' }}>
            <span aria-hidden="true" className="text-[17px]"><Ico e="🔔" /></span>
            {unread.length > 0 && <span aria-hidden="true" className="jb-pop absolute -top-1 -right-1 min-w-[19px] h-[19px] px-1 rounded-full text-[11px] font-extrabold flex items-center justify-center" style={{ background: 'var(--late)', color: '#fff' }}>{ic(unread.length)}</span>}
        </button>;

    return (
        <>
            {ic(btn)}
            {open && (
                <Layer>
                    <div className="fixed inset-0 z-[90] shell-fade" style={{ background: 'rgba(17,25,21,.25)' }} onClick={() => setOpen(false)}>
                        <div role="dialog" aria-label="Alerts" className="jb-rise absolute left-3 right-3 top-3 sm:left-auto sm:right-6 sm:top-[72px] sm:w-[400px] max-h-[80vh] overflow-y-auto rounded-[24px] p-4"
                            style={{ background: 'var(--panel)', color: 'var(--ink)', boxShadow: '0 30px 70px rgba(29,42,34,.25)' }} onClick={e => e.stopPropagation()}>
                            <div className="flex items-center justify-between gap-2 mb-3">
                                <h2 className="jb-h text-[18px]"><Ico e="🔔" /> Alerts</h2>
                                <span className="flex gap-1.5">
                                    {unread.length > 0 && <button type="button" className="jb-act jb-act-line !py-1.5 text-[12.5px]" onClick={markAll}>Mark all read</button>}
                                    <button type="button" className="jb-act jb-act-line !py-1.5" aria-label="Close" onClick={() => setOpen(false)}><Ico e="✕" /></button>
                                </span>
                            </div>
                            {alerts.length === 0 ? (
                                <p className="text-center text-[14px] font-semibold py-6" style={{ color: 'var(--muted)' }}><span className="kap-emo" aria-hidden="true">🎉</span> Nothing new right now.</p>
                            ) : (
                                <ul className="space-y-2">
                                    {alerts.map(a => (
                                        <li key={a.id} className={a.call ? 'rounded-2xl' : undefined} style={a.call ? { background: a.tone } : undefined}>
                                            <button type="button" onClick={() => go(a)} className="w-full text-left flex items-start gap-3 rounded-2xl px-3 py-2.5 jb-lift" style={{ background: a.tone }}>
                                                <span aria-hidden="true" className="w-9 h-9 rounded-full flex items-center justify-center text-[17px] shrink-0" style={{ background: 'rgba(255,255,255,.75)' }}>{ic(a.emoji)}</span>
                                                <span className="flex-1 min-w-0">
                                                    <b className="block text-[14px]">{ic(a.title)}{!seen.has(a.id) && <span className="ml-1.5 inline-block w-2 h-2 rounded-full align-middle" style={{ background: 'var(--late)' }} aria-label="new" />}</b>
                                                    <span className="block text-[12.5px]" style={{ color: 'var(--sub, var(--muted))' }}>{ic(a.body)}</span>
                                                </span>
                                                <span aria-hidden="true">›</span>
                                            </button>
                                            {a.call && (
                                                <div className="flex flex-wrap items-center gap-2 px-3 pb-3 pl-[60px]" onClick={() => { const s = new Set([...seen, a.id]); setSeen(s); writeSet(seenKey, s); }}>
                                                    <Contact labelled name={a.call.name} phone={a.call.phone} message={`Namaste, this is Unacademy Nashik. We missed your call${a.call.name ? ` about ${a.call.name}` : ''}. When can we call you back?`} />
                                                </div>
                                            )}
                                        </li>
                                    ))}
                                </ul>
                            )}
                            <button type="button" className="jb-act jb-act-line w-full justify-center mt-3" onClick={() => { setOpen(false); navigate('/staff/my-day'); }}><Ico e="🗓️" /> Open My day</button>
                        </div>
                    </div>
                </Layer>
            )}
        </>
    );
};

export default AlertsBell;
