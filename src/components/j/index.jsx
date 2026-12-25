// Shared pieces for the board J screens (design canvas L1–L5, P1–P2).
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { Sun, Moon } from 'lucide-react';
import { ThemeCtx, ToastCtx, THEME_KEY, readTheme, useTheme } from './context';
import { cleanPhone, waLink, initials } from './util';
import { useCountUp } from '../../hooks/useCountUp';
import { noteCall } from '../../services/callTracker';
import { Ico, ic, hasIcon } from '../Ico';

/* ---------------- Theme (light / dark) ---------------- */

export const ThemeProvider = ({ children }) => {
    const [theme, setTheme] = useState(readTheme);
    const toggle = useCallback(() => setTheme(t => {
        const next = t === 'dark' ? 'light' : 'dark';
        try { localStorage.setItem(THEME_KEY, next); } catch { /* storage blocked */ }
        return next;
    }), []);
    return <ThemeCtx.Provider value={{ theme, toggle }}>{ic(children)}</ThemeCtx.Provider>;
};

export const ThemeSwitch = ({ className = '' }) => {
    const { theme, toggle } = useTheme();
    const dark = theme === 'dark';
    // The new theme grows as a circle from the switch (dark.css), where the
    // browser has View Transitions and motion is allowed.
    const flip = (ev) => {
        const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (!document.startViewTransition || calm) { toggle(); return; }
        const r = ev.currentTarget.getBoundingClientRect();
        const x = r.left + r.width / 2, y = r.top + r.height / 2;
        const root = document.documentElement.style;
        root.setProperty('--vt-x', `${x}px`); root.setProperty('--vt-y', `${y}px`);
        root.setProperty('--vt-r', `${Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))}px`);
        document.startViewTransition(() => flushSync(toggle));
    };
    return (
        <button type="button" onClick={flip} className={`jb-theme ${dark ? 'is-dark' : ''} ${className}`} role="switch" aria-checked={dark}
            aria-label="Dark theme" title={dark ? 'Switch to light' : 'Switch to dark'}>
            <i aria-hidden="true" />
            <span aria-hidden="true" className="jb-theme-sun"><Sun strokeWidth={2.2} /></span>
            <span aria-hidden="true" className="jb-theme-moon"><Moon strokeWidth={2.2} /></span>
        </button>
    );
};

/* ---------------- Layer ---------------- */
// Drawers and toasts render at the top of the themed shell, so page
// animations (transforms) do not trap position: fixed.
export const Layer = ({ children }) => createPortal(children, document.querySelector('.kap') || document.body);

/* ---------------- Toast ---------------- */
export const ToastProvider = ({ children }) => {
    const [toast, setToast] = useState(null);
    const timer = useRef(null);
    const show = useCallback((emoji, text) => {
        clearTimeout(timer.current);
        setToast({ emoji, text, key: Date.now() });
        timer.current = setTimeout(() => setToast(null), 2600);
    }, []);
    useEffect(() => () => clearTimeout(timer.current), []);
    return (
        <ToastCtx.Provider value={show}>
            {ic(children)}
            {toast && (
                <Layer>
                    <div key={toast.key} className="jb-toast" role="status" aria-live="polite">
                        <span aria-hidden="true">{ic(toast.emoji)}</span>{ic(toast.text)}
                    </div>
                </Layer>
            )}
        </ToastCtx.Provider>
    );
};

/* ---------------- Numbers ---------------- */
export const Count = ({ value, format = (v) => Math.round(v).toLocaleString('en-IN') }) => format(useCountUp(value));

/* ---------------- Stretchy pill segmented control ---------------- */
// The leading edge moves first and the trailing edge catches up.
export const Seg = ({ options, value, onChange, pillBg = 'var(--sage2)', onInk = 'var(--ink)', label, className = '', size = 'md' }) => {
    const box = useRef(null);
    const [pill, setPill] = useState(null);
    const idx = Math.max(0, options.findIndex(o => o.value === value));
    useLayoutEffect(() => {
        const measure = () => {
            const btn = box.current?.children[idx + 1];
            if (!btn) return;
            const left = btn.offsetLeft, right = box.current.clientWidth - btn.offsetLeft - btn.offsetWidth;
            setPill(p => (p && p.left === left && p.right === right) ? p : { left, right, dir: p ? (left > p.left ? 1 : -1) : 0 });
        };
        measure();
        // Only while fonts are still loading: measuring again on every page made phones lay the page out twice.
        if (document.fonts?.status === 'loading') document.fonts.ready.then(measure);
        window.addEventListener('resize', measure);
        return () => window.removeEventListener('resize', measure);
    }, [idx, options.length]);
    const tr = !pill || pill.dir === 0 ? 'none'
        : pill.dir > 0 ? 'right var(--fast), left var(--slow)' : 'left var(--fast), right var(--slow)';
    const pad = size === 'sm' ? '6px 12px' : '8px 14px';
    // An ink pill flips to light in the dark theme, so its text must flip too.
    const fg = /var\(--ink\)/.test(pillBg) && /^(#fff(fff)?|white)$/i.test(onInk) ? 'var(--on-ink)' : onInk;
    return (
        <div ref={box} className={`jb-seg ${className}`} role="radiogroup" aria-label={label}>
            <span aria-hidden="true" className="jb-seg-pill" style={{ left: pill?.left ?? 4, right: pill?.right ?? 4, background: pillBg, transition: tr, opacity: pill ? 1 : 0 }} />
            {options.map(o => {
                const on = o.value === value;
                return (
                    <button key={o.value} type="button" role="radio" aria-checked={on} className="jb-seg-btn"
                        style={{ color: on ? fg : 'var(--ink)', padding: pad, fontSize: size === 'sm' ? 12.5 : 13.5 }}
                        onClick={() => onChange(o.value)}>
                        {ic(o.label)}
                    </button>
                );
            })}
        </div>
    );
};

/* ---------------- Sparkline ---------------- */
export const Spark = ({ points = [], color = 'var(--ink)', w = 84, h = 26 }) => {
    if (points.length < 2) return null;
    const max = Math.max(...points), min = Math.min(...points), span = max - min || 1;
    const d = points.map((p, i) => `${(i / (points.length - 1)) * w},${h - 3 - ((p - min) / span) * (h - 6)}`).join(' ');
    return (
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
            <polyline points={d} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="jb-draw" />
        </svg>
    );
};

/* ---------------- Semicircle gauge with a pace mark ---------------- */
export const Gauge = ({ value, target, pace, children, color = 'var(--ok)', size = 260 }) => {
    const L = Math.PI * 90;
    const frac = target > 0 ? Math.min(1, value / target) : 0;
    const shown = useCountUp(frac * 1000) / 1000;
    const pa = Math.PI * (1 - Math.min(1, Math.max(0, pace)));
    const mx = 110 + Math.cos(pa) * 90, my = 110 - Math.sin(pa) * 90;
    const ox = 110 + Math.cos(pa) * 108, oy = 110 - Math.sin(pa) * 108;
    return (
        <div style={{ position: 'relative', width: size, maxWidth: '100%', margin: '0 auto' }}>
            <svg viewBox="0 0 220 124" width="100%" aria-hidden="true">
                <path d="M20 110 A90 90 0 0 1 200 110" fill="none" style={{ stroke: 'var(--track)' }} strokeWidth="22" strokeLinecap="round" />
                <path d="M20 110 A90 90 0 0 1 200 110" fill="none" stroke={color} strokeWidth="22" strokeLinecap="round"
                    strokeDasharray={`${L * shown} ${L}`} />
                <line x1={mx} y1={my} x2={ox} y2={oy} style={{ stroke: 'var(--ink)' }} strokeWidth="3" strokeLinecap="round" />
            </svg>
            <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, textAlign: 'center' }}>{ic(children)}</div>
        </div>
    );
};

/* ---------------- KPI tile ---------------- */
// One line of text that shrinks its font only when it would spill out of its
// box, e.g. a long amount like ₹2,41,30,729 in a small tile. Short values keep
// the normal size. Re-checks when the box resizes or the text changes
// (count-up numbers).
// All tiles are measured together just before the page is painted (first undo
// every old size, then read every width, then set the new sizes), so the phone
// lays the page out once, not once per tile (25 Dec 2026).
let fitQueue = null;
const queueFit = (el) => {
    if (fitQueue) { fitQueue.add(el); return; }
    fitQueue = new Set([el]);
    queueMicrotask(() => {
        const els = [...fitQueue].filter(e => e.isConnected);
        fitQueue = null;
        els.forEach(e => { if (e.style.fontSize) e.style.fontSize = ''; });
        const sizes = els.map(e => {
            const room = e.clientWidth, need = e.scrollWidth;
            return need > room + 1 ? Math.max(12, Math.floor(parseFloat(getComputedStyle(e).fontSize) * (room / need) * 0.97)) : 0;
        });
        els.forEach((e, k) => { if (sizes[k]) e.style.fontSize = `${sizes[k]}px`; });
    });
};
const FitLine = ({ className, children }) => {
    const ref = useRef(null);
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return undefined;
        // A number counting up changes the text on every frame. Digits are all
        // the same width (tabular-nums), so only a longer or shorter text, or a
        // new box width, needs measuring again.
        let len = el.textContent.length, width = null;
        queueFit(el);
        const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(([entry]) => {
            const w = Math.round(entry.contentRect.width);
            if (width !== null && w !== width) queueFit(el);
            width = w;
        }) : null;
        ro?.observe(el);
        const mo = new MutationObserver(() => {
            const n = el.textContent.length;
            if (n !== len) { len = n; queueFit(el); }
        });
        mo.observe(el, { childList: true, subtree: true, characterData: true });
        return () => { ro?.disconnect(); mo.disconnect(); };
    }, []);
    return <div ref={ref} className={className} style={{ overflow: 'hidden', minWidth: 0 }}>{children}</div>;
};

export const Tile = ({ tone = 'sage', title, emoji, value, sub, spark, delay = 0, onClick, size }) => {
    const Tag = onClick ? 'button' : 'div';
    return (
        <Tag type={onClick ? 'button' : undefined} onClick={onClick}
            className="jb-tile jb-rise jb-lift text-left"
            style={{ background: `var(--t-${tone})`, borderRadius: 24, padding: 20, border: 0, display: 'flex', flexDirection: 'column', gap: 10, minHeight: 150, animationDelay: `${delay}ms`, cursor: onClick ? 'pointer' : 'default', color: 'var(--ink)' }}>
            <div className="flex items-center justify-between gap-2">
                <span className="text-[14px] font-bold">{ic(title)}</span>
                <span aria-hidden="true" className="text-[18px]">{ic(emoji)}</span>
            </div>
            <FitLine className={`${size === 'sm' ? 'text-[clamp(20px,2vw,27px)]' : 'text-[30px]'} font-extrabold tracking-[-0.03em] leading-none whitespace-nowrap`}>{ic(value)}</FitLine>
            <div className="flex items-end justify-between gap-2 mt-auto">
                <span className="text-[12.5px] leading-snug" style={{ color: 'var(--sub)' }}>{ic(sub)}</span>
                {spark && <Spark points={spark} />}
            </div>
        </Tag>
    );
};

/* ---------------- Card ---------------- */
// A card title's leading emoji becomes a small soft icon chip.
const lead = (t) => (typeof t === 'string' ? (t.match(/^\s*((?:[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}\u{23F0}-\u{23FA}](?:\uFE0F)?(?:\u200D[\u{1F300}-\u{1FAFF}](?:\uFE0F)?)*))\s*/u) || null) : null);
const titleText = (t) => { const m = lead(t); return m ? t.slice(m[0].length) : t; };
const TitleIcon = ({ title }) => { const m = lead(title); return m && hasIcon(m[1]) ? <span className="jb-tico" aria-hidden="true"><Ico e={m[1]} size={16} /></span> : null; };

export const Card = ({ title, sub, right, children, className = '', delay = 0, pad = 20, as: Tag = 'section' }) => (
    <Tag className={`jb-card jb-rise ${className}`} style={{ padding: pad, animationDelay: `${delay}ms` }}>
        {(title || right) && (
            <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                <div className="min-w-0 flex-1 basis-[200px]">
                    {title && <h2 className="jb-h text-[18px] leading-tight flex items-center gap-2.5"><TitleIcon title={title} />{ic(titleText(title))}</h2>}
                    {sub && <p className="jb-sub text-[13px] mt-0.5">{ic(sub)}</p>}
                </div>
                {ic(right)}
            </div>
        )}
        {ic(children)}
    </Tag>
);

export const Empty = ({ emoji = '🎉', children }) => (
    <div className="flex flex-col items-center text-center gap-2.5 py-8 px-4">
        <span aria-hidden="true" className="jb-pop w-12 h-12 rounded-full grid place-items-center text-[20px]" style={{ background: 'var(--cream2, #F4EFE6)' }}>{ic(emoji)}</span>
        <p className="text-[14px] font-semibold max-w-[440px]" style={{ color: 'var(--muted)' }}>{ic(children)}</p>
    </div>
);

/* ---------------- Call and WhatsApp ---------------- */
const PhoneIcon = () => (
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z" />
    </svg>
);
export const WaIcon = () => (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3.5 20.5l1.3-3.9A8.5 8.5 0 1 1 8 19.6z" />
        <path d="M9.2 8.6c.2 2.4 2.2 4.6 4.6 5.2l.9-1 1.5.7-.3 1.4c-3.1.3-6.6-3-6.6-6.1l1.4-.4.7 1.6z" fill="currentColor" strokeWidth="1" />
    </svg>
);

// Call opens the phone dialler (tel:), WhatsApp opens a chat with a ready
// message. Nothing is sent by itself: the person presses send in WhatsApp.
export const Contact = ({ name, phone, message = '', size = '', who = 'parent', labelled = false }) => {
    const [on, setOn] = useState(false);
    const p = cleanPhone(phone);
    if (!p) return null;
    if (labelled) {
        // Hero version (design L4): "📞 Call parent" and "WhatsApp" pills with words.
        return (
            <span className="inline-flex items-center gap-2 shrink-0">
                <a href={`tel:+91${p}`} data-name={name || undefined} className="jb-act" style={{ background: 'var(--panel)', boxShadow: 'inset 0 0 0 1.5px var(--line)', color: 'var(--ink)' }}
                    aria-label={`Call ${name ? name + "'s " : ''}${who}, ${p}`} onClick={(e) => { e.stopPropagation(); noteCall({ phone: p, name }); setOn(true); setTimeout(() => setOn(false), 2400); }}>
                    <PhoneIcon /> {ic(on ? 'Calling…' : `Call ${who}`)}
                </a>
                <a href={waLink(p, message)} target="_blank" rel="noopener noreferrer" className="jb-act" style={{ background: 'var(--wa-bg, #E3F5EA)', color: 'var(--wa, #128C4A)' }}
                    aria-label={`WhatsApp ${name ? name + "'s " : ''}${who}`} onClick={(e) => e.stopPropagation()}>
                    <WaIcon /> WhatsApp
                </a>
            </span>
        );
    }
    const cls = size ? ` ${size}` : '';
    return (
        <span className="inline-flex items-center gap-1.5 shrink-0">
            <a href={`tel:+91${p}`} data-name={name || undefined} className={`jb-call${cls}${on ? ' on' : ''}`} title={`Call ${who}`}
                aria-label={`Call ${name ? name + "'s " : ''}${who}, ${p}`}
                onClick={(e) => { e.stopPropagation(); noteCall({ phone: p, name }); setOn(true); setTimeout(() => setOn(false), 2400); }}>
                <PhoneIcon />
            </a>
            <a href={waLink(p, message)} target="_blank" rel="noopener noreferrer" className={`jb-wa${cls}`} title="WhatsApp"
                aria-label={`WhatsApp ${name ? name + "'s " : ''}${who}`} onClick={(e) => e.stopPropagation()}>
                <WaIcon />
            </a>
        </span>
    );
};

/* ---------------- Little helpers ---------------- */
const AV = ['var(--t-sage)', 'var(--t-coral)', 'var(--t-butter)', 'var(--t-blue)', 'var(--t-lilac)'];
export const Avatar = ({ name, size = 38 }) => {
    let h = 0; for (const ch of name || '') h = (h * 31 + ch.charCodeAt(0)) % 997;
    return (
        <span aria-hidden="true" className="inline-flex items-center justify-center rounded-full font-bold shrink-0"
            style={{ width: size, height: size, background: AV[h % AV.length], fontSize: size * 0.34, color: 'var(--ink)' }}>
            {initials(name)}
        </span>
    );
};


