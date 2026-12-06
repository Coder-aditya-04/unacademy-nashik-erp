// First screen of the Android app (Aditya, 24 Nov 2026): the app is only the
// staff ERP, so it never shows the public website. Signed in: straight to the
// dashboard. First launch: short intro slides, then the login.
// 5 Dec 2026: rebuilt like Instagram stories/reels: progress bars on top that
// fill and move on by themselves, tap right or left (or swipe) to go on or
// back, hold to pause. Each slide shows a small live piece of the real app
// (planned day, a call, the talk-time ring, the student timeline) that
// animates in, instead of stock photos. Light green reel look, line icons.
// Preview in a browser at /#/welcome.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import '@fontsource-variable/plus-jakarta-sans/wght.css';
import { CalendarCheck2, Phone, Trophy, GraduationCap, Check, Mic, ArrowRight, Wallet, Star, PhoneCall, Clock3 } from 'lucide-react';
import KapLogo from '../components/KapLogo';
import '../styles/intro.css';

const SEEN = 'kap.appIntro.v2'; // v2 (6 Dec): new story-style slides show once more to everyone
const seen = () => { try { return localStorage.getItem(SEEN) === '1'; } catch { return false; } };
const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const DWELL = 5200;

/* ---------- The four live mock-ups ---------- */
const DayMock = () => (
    <div className="ai-stage">
        <div className="ai-card ai-float" style={{ '--d': '0ms' }}>
            <div className="flex items-center justify-between mb-3">
                <b className="text-[15px]">Today · 5 Dec</b>
                <span className="ai-chip"><Clock3 size={13} /> 10:45</span>
            </div>
            {[['Call back Ananya Bhosale', '11:00', 'Call'], ['Fee quote for Reyansh Patil', '12:30', 'Quote'], ['Centre visit · Myra More', '4:00', 'Visit']].map(([t, at, tag], i) => (
                <div key={t} className="ai-row" style={{ '--d': `${300 + i * 260}ms` }}>
                    <span className="ai-tick" style={{ '--d': `${1300 + i * 380}ms` }}><Check size={13} strokeWidth={3} /></span>
                    <span className="flex-1 min-w-0"><b className="block text-[13.5px] truncate">{t}</b><span className="text-[12px] ai-muted">{tag}</span></span>
                    <span className="text-[12.5px] font-bold ai-muted">{at}</span>
                </div>
            ))}
        </div>
        <div className="ai-bubble ai-pop" style={{ '--d': '2600ms', right: 6, bottom: 6 }}><span className="ai-dot" /> Reminder rings at 11:00</div>
    </div>
);

const CallMock = () => {
    const [s, setS] = useState(0);
    useEffect(() => { if (calm()) { setS(83); return undefined; } const t = setInterval(() => setS(x => x + 1), 1000); return () => clearInterval(t); }, []);
    return (
        <div className="ai-stage">
            <div className="ai-card ai-float text-center" style={{ '--d': '0ms', paddingTop: 26 }}>
                <span className="ai-avatar">AB</span>
                <b className="block text-[18px] mt-3">Ananya Bhosale</b>
                <span className="text-[12.5px] ai-muted">Parent · NEET 2 year · College Road</span>
                <div className="ai-timer">{String(Math.floor(s / 60)).padStart(2, '0')}:{String(s % 60).padStart(2, '0')}</div>
                <div className="flex justify-center gap-5 mt-1">
                    <span className="ai-round ai-soft"><Mic size={18} /></span>
                    <span className="ai-round ai-call"><Phone size={20} /></span>
                    <span className="ai-round ai-soft"><Star size={18} /></span>
                </div>
            </div>
            <div className="ai-bubble ai-pop" style={{ '--d': '1800ms', left: 4, top: 4 }}><PhoneCall size={14} /> From your own SIM</div>
            <div className="ai-bubble ai-pop" style={{ '--d': '2800ms', right: 4, bottom: 8 }}><Mic size={14} /> Recording saved</div>
        </div>
    );
};

const RankMock = () => (
    <div className="ai-stage">
        <div className="ai-card ai-float" style={{ '--d': '0ms' }}>
            <div className="flex items-center gap-4">
                <svg viewBox="0 0 100 100" className="ai-ring" aria-hidden="true">
                    <circle cx="50" cy="50" r="42" className="ai-ring-track" />
                    <circle cx="50" cy="50" r="42" className="ai-ring-bar" pathLength="100" />
                </svg>
                <div>
                    <span className="text-[12px] font-bold ai-muted uppercase tracking-wider">Talk time today</span>
                    <b className="block text-[26px] leading-tight">2h 10m</b>
                    <span className="text-[12.5px] ai-muted">of 3h target</span>
                </div>
            </div>
            <div className="mt-4 flex flex-col gap-2">
                {[['1', 'Sneha J.', '2h 40m'], ['2', 'You', '2h 10m'], ['3', 'Pooja K.', '1h 55m']].map(([n, who, t], i) => (
                    <div key={n} className={`ai-rank ${who === 'You' ? 'is-me' : ''}`} style={{ '--d': `${500 + i * 200}ms` }}>
                        <span className="ai-rank-n">{n}</span><b className="flex-1 text-[13.5px]">{who}</b><span className="text-[12.5px] font-bold">{t}</span>
                    </div>
                ))}
            </div>
        </div>
        <div className="ai-bubble ai-pop" style={{ '--d': '2200ms', right: 4, top: 0 }}><Trophy size={14} /> 50 min to rank 1</div>
    </div>
);

const StudentMock = () => (
    <div className="ai-stage">
        <div className="ai-card ai-float" style={{ '--d': '0ms' }}>
            <div className="flex items-center gap-3 mb-3">
                <span className="ai-avatar sm">SP</span>
                <span><b className="block text-[15px]">Sanika Pawar</b><span className="text-[12px] ai-muted">MHT CET 12 · Roll 1112604</span></span>
            </div>
            <ol className="ai-line">
                {[[Phone, 'Enquiry call', 'Telecaller · 25 Oct'], [Star, 'Rated hot, 4 stars', 'Counsellor · 31 Oct'], [GraduationCap, 'Admission booked', 'Counsellor · 8 Nov'], [Wallet, '₹36,000 paid', 'Accounts · 28 Nov']].map(([I, t, by], i) => (
                    <li key={t} style={{ '--d': `${350 + i * 300}ms` }}><span className="ai-node"><I size={13} /></span><b className="block text-[13.5px]">{t}</b><span className="text-[12px] ai-muted">{by}</span></li>
                ))}
            </ol>
        </div>
        <div className="ai-bubble ai-pop" style={{ '--d': '2300ms', right: 2, bottom: 2 }}><Check size={14} /> Everyone sees the same story</div>
    </div>
);

const SLIDES = [
    { Icon: CalendarCheck2, kicker: 'Plan my day', title: 'Your whole day, planned.', text: 'Calls, visits and follow-ups in one list. The phone rings at each task’s time.', Mock: DayMock },
    { Icon: Phone, kicker: 'Calling', title: 'Call leads from your own SIM.', text: 'Tap to call. Talk time and the call recording are saved to the lead for you.', Mock: CallMock },
    { Icon: Trophy, kicker: 'Targets', title: 'Know where you stand.', text: 'Your daily talk-time target, the team leaderboard and alerts for what needs you.', Mock: RankMock },
    { Icon: GraduationCap, kicker: 'Students', title: 'Every student, in one place.', text: 'Admissions, fees, receipts and the full timeline of who changed what.', Mock: StudentMock },
];

const AppStart = ({ user, preview = false }) => {
    const [i, setI] = useState(0);
    const [dir, setDir] = useState(1);
    const [paused, setPaused] = useState(false);
    const [tick, setTick] = useState(0); // restarts the bar fill on every change
    const touch = useRef(null);
    const navigate = useNavigate();
    const last = i === SLIDES.length - 1;

    const done = useCallback(() => { try { localStorage.setItem(SEEN, '1'); } catch { /* storage blocked */ } navigate('/login', { replace: true }); }, [navigate]);
    const go = useCallback((n) => {
        if (n < 0) return;
        if (n >= SLIDES.length) { done(); return; }
        setDir(n > i ? 1 : -1); setI(n); setTick(t => t + 1);
    }, [i, done]);

    // Move on by itself, like stories, unless held or on the last slide.
    useEffect(() => {
        if (paused || last || calm()) return undefined;
        const t = setTimeout(() => go(i + 1), DWELL);
        return () => clearTimeout(t);
    }, [i, paused, last, go, tick]);

    if (!preview && user) return <Navigate to="/staff/dashboard" replace />;
    if (!preview && seen()) return <Navigate to="/login" replace />;

    const down = (e) => { touch.current = { x: e.clientX, y: e.clientY, t: Date.now() }; setPaused(true); };
    const up = (e) => {
        setPaused(false);
        const s = touch.current; touch.current = null; if (!s) return;
        const dx = e.clientX - s.x;
        if (Math.abs(dx) > 50) { go(i + (dx < 0 ? 1 : -1)); return; }
        if (Date.now() - s.t > 350) return; // a hold only pauses
        const w = e.currentTarget.getBoundingClientRect();
        go(i + (e.clientX - w.left < w.width * 0.3 ? -1 : 1));
    };

    const s = SLIDES[i];
    const { Mock } = s;
    return (
        <div className={`kap ai-root ${paused ? 'is-paused' : ''}`}>
            <span className="ai-orb ai-orb-a" aria-hidden="true" /><span className="ai-orb ai-orb-b" aria-hidden="true" /><span className="ai-orb ai-orb-c" aria-hidden="true" />

            <div className="ai-top">
                <div className="ai-bars" aria-hidden="true">
                    {SLIDES.map((x, n) => (
                        <span key={x.title} className="ai-bar"><i key={n === i ? tick : 'x'} className={n < i ? 'is-full' : n === i ? (last || calm() ? 'is-full' : 'is-run') : ''} style={{ '--dwell': `${DWELL}ms` }} /></span>
                    ))}
                </div>
                <div className="flex items-center justify-between mt-3">
                    <KapLogo tone="dark" className="h-8 w-auto" />
                    {!last && <button type="button" onClick={done} className="ai-skip">Skip</button>}
                </div>
            </div>

            <div className="ai-body" onPointerDown={down} onPointerUp={up} onPointerCancel={() => { setPaused(false); touch.current = null; }}
                aria-roledescription="carousel" aria-label="About the KAP ERP app">
                <section key={i} className="ai-slide" style={{ '--dir': dir }} aria-roledescription="slide" aria-label={`${i + 1} of ${SLIDES.length}`}>
                    <Mock />
                    <div className="ai-copy">
                        <span className="ai-kicker"><s.Icon size={14} /> {s.kicker}</span>
                        <h1 className="ai-title">{s.title.split(' ').map((w, n) => <span key={n} style={{ '--w': n }}>{w}&nbsp;</span>)}</h1>
                        <p className="ai-text">{s.text}</p>
                    </div>
                </section>
            </div>

            <div className="ai-foot">
                <span className="ai-count" aria-live="polite"><b>{String(i + 1).padStart(2, '0')}</b> / {String(SLIDES.length).padStart(2, '0')}</span>
                <button type="button" onClick={() => (last ? done() : go(i + 1))} className={`ai-next ${last ? 'is-last' : ''}`}>
                    <span className="ai-next-label">{last ? 'Get started' : 'Next'}</span><ArrowRight size={18} strokeWidth={2.4} />
                </button>
            </div>
        </div>
    );
};

export default AppStart;
