import React, { createContext, useContext, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { formatINR } from '../utils/money';
import { useCountUp } from '../hooks/useCountUp';

// Money masking for the Director: only the headline totals on Home that are
// marked `hideable` show as ₹ •••••• until the eye button is pressed, and hide
// again on every page change. Every other amount always shows (Aditya, 15 Dec
// 2026). For other roles nothing is masked (maskable = false).
const MoneyCtx = createContext({ maskable: false, visible: true, toggle: () => {} });

export const MoneyVisibilityProvider = ({ maskable, children }) => {
    const [visible, setVisible] = useState(!maskable);
    const { pathname } = useLocation();

    // Hide again whenever the page changes (or the role changes).
    useEffect(() => { setVisible(!maskable); }, [pathname, maskable]);

    return (
        <MoneyCtx.Provider value={{ maskable, visible, toggle: () => setVisible(v => !v) }}>
            {children}
        </MoneyCtx.Provider>
    );
};

const CountingMoney = ({ value, format }) => format(Math.round(useCountUp(value)));

// <Money value={1234} /> → ₹1,234, or ₹ •••••• while hidden.
// `animate` counts the amount up when it appears (use on headline numbers only).
// `hideable` lets the Hide amounts button mask it (Home headline totals only).
export const Money = ({ value, format = formatINR, className, animate = false, hideable = false }) => {
    const { visible: shown } = useContext(MoneyCtx);
    const visible = shown || !hideable;
    return (
        <span className={className} aria-label={visible ? undefined : 'Amount hidden'}>
            {!visible ? '₹ ••••••' : animate ? <CountingMoney value={value} format={format} /> : format(value)}
        </span>
    );
};

// Eye button; renders nothing for roles that are not masked.
export const MoneyToggle = ({ className = '' }) => {
    const { maskable, visible, toggle } = useContext(MoneyCtx);
    if (!maskable) return null;
    return (
        <button
            type="button"
            onClick={toggle}
            title={visible ? 'Hide amounts' : 'Show amounts'}
            aria-pressed={visible}
            className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-600 text-xs font-bold hover:bg-slate-50 transition ${className}`}
        >
            {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            {visible ? 'Hide amounts' : 'Show amounts'}
        </button>
    );
};
