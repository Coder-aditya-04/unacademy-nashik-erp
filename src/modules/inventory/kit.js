// Student kit rules (Aditya, 7 Dec 2026): once half the course fee is paid,
// the inventory desk gives the T-shirt, books and ID card. Pure helpers, so
// they can be unit tested.
export const KIT_SHARE = 0.5;

export const KINDS = [
    { value: 'TSHIRT', label: 'T-shirt', emoji: '👕' },
    { value: 'BOOK', label: 'Books', emoji: '📚' },
    { value: 'IDCARD', label: 'ID card', emoji: '🪪' },
    { value: 'BAG', label: 'Bag', emoji: '🎒' },
    { value: 'OTHER', label: 'Other', emoji: '📦' },
];
export const KIND = Object.fromEntries(KINDS.map(k => [k.value, k]));

const NOT_STUDYING = ['REFUNDED', 'DROPPED', 'REJECTED', 'PENDING_APPROVAL', 'CANCELLED'];
export const isStudying = (a) => !!a && !NOT_STUDYING.includes(String(a.status || '').toUpperCase());

// Share of the course fee paid, 0..1 (0 when no fee is set).
export const paidShare = (a) => {
    const fee = Number(a?.amount) || 0;
    const paid = Number(a?.totalPaid) || 0;
    return fee > 0 ? Math.max(0, paid / fee) : 0;
};
export const canGetKit = (a) => isStudying(a) && paidShare(a) >= KIT_SHARE;
// Rupees still to pay before the kit can be given.
export const toKit = (a) => Math.max(0, Math.ceil((Number(a?.amount) || 0) * KIT_SHARE - (Number(a?.totalPaid) || 0)));

// Stock left after moves: [{ qty }] with + for stock in, - for given out.
export const stockAfter = (start, moves = []) => moves.reduce((s, m) => s + (Number(m.qty) || 0), Number(start) || 0);
export const isLow = (item) => (Number(item?.stock) || 0) <= (Number(item?.minStock) || 0);

// What a student already received: { itemId: move } (latest give, minus returns).
export const givenTo = (moves = []) => {
    const out = {};
    [...moves].sort((a, b) => (a.atMs || 0) - (b.atMs || 0)).forEach(m => {
        if (m.type === 'ISSUE') out[m.itemId] = m;
        else if (m.type === 'RETURN') delete out[m.itemId];
    });
    return out;
};
