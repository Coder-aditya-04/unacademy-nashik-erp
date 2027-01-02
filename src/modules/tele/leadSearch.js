// Search in a caller's own telecalling leads (pure, unit tested in
// tests/unit/leadSearch.test.mjs). Every typed word must be somewhere in the
// name or school, in any case; digits match any part of either phone number.
export const phoneHit = (l, text) => {
    let d = String(text || '').replace(/\D/g, '');
    if (d.length > 10) d = d.slice(-10); // +91…, 0…
    return d.length >= 3 && [l.phone, l.parentPhone].some(p => String(p || '').replace(/\D/g, '').includes(d));
};
export const leadHit = (l, text) => {
    const t = String(text || '').trim().toLowerCase();
    if (!t) return true;
    if (!/[^\d\s+()-]/.test(t)) return phoneHit(l, t);
    const hay = `${l.studentName || ''} ${l.school || ''}`.toLowerCase();
    return t.split(/\s+/).every(w => hay.includes(w));
};
// Names that start with the text come first, then the rest by name.
export const findLeads = (leads, text, max = 8) => {
    const t = String(text || '').trim().toLowerCase();
    if (t.length < 2) return [];
    const starts = (l) => String(l.studentName || '').toLowerCase().startsWith(t);
    return (leads || []).filter(l => leadHit(l, t))
        .sort((a, b) => starts(b) - starts(a) || String(a.studentName || '').localeCompare(String(b.studentName || ''))).slice(0, max);
};
