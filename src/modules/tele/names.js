// Telecalling caller names: TeleCRM spellings vs ERP login names.
// Cleaned name: lower case, single spaces, no "(UN)" style tags.
export const nameKey = (n) => String(n || '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
// Maps any spelling to the matching ERP name, or keeps it as given.
export const nameMatcher = (erpNames = []) => {
    const byKey = new Map(); const byFirst = new Map();
    erpNames.forEach(n => {
        const k = nameKey(n); if (!k) return;
        if (!byKey.has(k)) byKey.set(k, n);
        const canon = byKey.get(k), f = k.split(' ')[0];
        byFirst.set(f, byFirst.has(f) && byFirst.get(f) !== canon ? null : canon);
    });
    return (raw) => {
        const k = nameKey(raw);
        if (!k) return raw;
        if (byKey.has(k)) return byKey.get(k);
        const f = byFirst.get(k.split(' ')[0]);
        return f || raw;
    };
};
