// A centre Manager sees only their own centre (Aditya, 5 Dec 2026). The
// security rules enforce it; queries for a Manager must therefore ask for
// their centre only, or Firestore refuses the whole query.
let mine = null;
export const setScopeUser = (p) => {
    mine = String(p?.role || '').toUpperCase() === 'MANAGER' && p?.centerId ? String(p.centerId).trim().toUpperCase() : null;
};
// The Manager's centre, or null for everyone else.
export const managerCentre = () => mine;
// Old College Road records were saved with an empty centre.
export const centreIds = (c) => (c === 'UN_COLLEGE' ? ['UN_COLLEGE', ''] : [c]);
// The centre a list should use: a Manager is always held to their own.
export const scopedCentre = (c) => mine || c;
