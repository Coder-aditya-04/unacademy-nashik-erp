// How an enquiry's status and "date filled" read in a list. Shared by the
// Admissions list and the BDE's own list, so both always say the same thing.
const STATUS_BG = { REJECTED: 'var(--t-coral)', REFUNDED: 'var(--t-coral)', NEW: 'var(--t-lilac)', UNDER_VERIFICATION: 'var(--t-butter)', FOLLOW_UP: 'var(--t-butter)', ASSIGNED: 'var(--t-blue)' };
export const statusBg = (st) => STATUS_BG[st || 'NEW'] || 'var(--t-sage)';
export const statusText = (st) => String(st || 'NEW').replace(/_/g, ' ').toLowerCase().replace(/^\w/, c => c.toUpperCase());

// { day: '22 Dec 2026', short: '22 Dec', time: '3:01 pm' }; null when there is no date.
export const filledOn = (ms) => {
    if (!ms) return null;
    const d = new Date(ms);
    return {
        day: d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }),
        short: d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
        time: d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }),
    };
};

// The counsellor an enquiry is with. An enquiry nobody was picked for is
// saved under the BDE who filled it, which means no counsellor has it yet.
export const counsellorOf = (l, bde) => {
    const name = String(l?.assignedByName || l?.assignedToName || '').trim();
    if (!name || (bde?.uid && l?.assignedTo === bde.uid)) return '';
    if (!l?.assignedTo && name.toLowerCase() === String(bde?.name || '').trim().toLowerCase()) return '';
    return name;
};
