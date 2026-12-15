// hot: a good lead (counts as "Interested" for the telecaller). promote: the
// visit is booked (the telecaller picks the counsellor) or done, so the lead
// moves to the Admissions board (Aditya, 6 Dec 2026). Until then it stays in
// telecalling. Its stage keeps following the Admissions board (syncTeleStage).
// Telecalling vocabulary, copied from the team's TeleCRM setup (21 Nov 2026)
// so telecallers see the same stages and call results they already know.

export const STAGES = [
    { id: 'NEW', label: 'New lead', tone: '#7E9BC0', open: true },
    { id: 'NATC', label: 'NATC', tone: '#9AA7B4', open: true },
    { id: 'DNP', label: 'DNP', tone: '#D8734F', open: true },
    { id: 'COLD', label: 'Cold', tone: '#C9A646', open: true },
    { id: 'WARM', label: 'Warm', tone: '#E2BE4E', open: true },
    { id: 'INTERESTED', label: 'Interested', tone: '#8FAE7B', open: true, hot: true },
    { id: 'VISIT_SCHEDULED', label: 'Centre visit scheduled', tone: '#6F9E86', open: true, hot: true, promote: true },
    { id: 'VISIT_RESCHEDULED', label: 'Centre visit rescheduled', tone: '#6F9E86', open: true, hot: true, promote: true },
    { id: 'VISIT_AGREED', label: 'Visit done: agree to pay', tone: '#4E8A6A', open: true, hot: true, promote: true },
    { id: 'VISIT_PENDING', label: 'Visit done: decision pending', tone: '#9C8FD0', open: true, hot: true, promote: true },
    { id: 'NOT_INTERESTED', label: 'Not interested', tone: '#B7A99A', open: false },
    { id: 'INVALID', label: 'Invalid lead', tone: '#B7A99A', open: false },
    { id: 'ENROLLED', label: 'Enrolled', tone: '#2F7A55', open: false, hot: true, promote: true },
    { id: 'LOST', label: 'Lost', tone: '#B7A99A', open: false },
    // More ways a lead ends (Aditya, 6 Dec 2026). Director/Manager can add their own in Stages & ratings.
    { id: 'DUPLICATE', label: 'Duplicate', tone: '#B7A99A', open: false },
    { id: 'WRONG_NUMBER', label: 'Wrong number', tone: '#B7A99A', open: false },
    { id: 'JOINED_ELSEWHERE', label: 'Joined elsewhere', tone: '#B7A99A', open: false },
    { id: 'NEXT_YEAR', label: 'Next year', tone: '#C9A646', open: false },
    { id: 'NOT_ELIGIBLE', label: 'Not eligible', tone: '#B7A99A', open: false },
];
export const VISITED = ['VISIT_AGREED', 'VISIT_PENDING', 'ENROLLED']; // visit done
// TeleCRM groups every stage into Fresh / Active / Won / Lost and reports on
// those four. Same here: Not interested and Invalid stay "Active" as in
// TeleCRM; Lost and the other ways a lead ends count as Lost.
export const GROUPS = [
    { id: 'FRESH', label: 'Fresh', tone: 'var(--t-blue)' },
    { id: 'ACTIVE', label: 'Active', tone: 'var(--t-butter)' },
    { id: 'WON', label: 'Won', tone: 'var(--t-sage)' },
    { id: 'LOST', label: 'Lost', tone: 'var(--t-coral)' },
];
export const groupOf = (stage) => {
    const s = stage || 'NEW';
    if (s === 'NEW') return 'FRESH';
    if (s === 'ENROLLED') return 'WON';
    if (s === 'NOT_INTERESTED' || s === 'INVALID') return 'ACTIVE';
    const st = STAGE[s];
    return st && st.open === false ? 'LOST' : 'ACTIVE';
};
// TeleCRM's lost reasons (the Director can change them in Stages & ratings).
export const LOST_REASONS = ['Admitted somewhere else', 'No Need', 'Unable to Connect', 'Budget Issues', 'Product does not fit need', 'Unknown Reason'];
export const STAGE = Object.fromEntries(STAGES.map(s => [s.id, s]));

// Call results. CONNECTED is filled in automatically when talk time > 0 s.
export const RESULTS = [
    { id: 'CONNECTED', label: 'Connected', e: '✅' },
    { id: 'NUMBER_BUSY', label: 'Number busy', e: '⛔' },
    { id: 'NO_ANSWER', label: 'No answer', e: '📵' },
    { id: 'SWITCHED_OFF', label: 'Switched off', e: '📴' },
    { id: 'WRONG_NUMBER', label: 'Wrong number', e: '❌' },
    { id: 'CALL_LATER', label: 'Call later', e: '⏰' },
    { id: 'REDIALED', label: 'Redialed', e: '🔁' },
];
export const RESULT = Object.fromEntries(RESULTS.map(r => [r.id, r]));
// Calls the parent made to us (saved from the phone's call log) read differently.
export const resultOf = (c) => (c?.direction === 'IN'
    ? (c.result === 'MISSED' ? { e: '📵', label: 'Missed call from them' } : { e: '📞', label: 'They called' })
    : RESULT[c?.result] || { e: '', label: '' });

// TeleCRM stage names as they appear in an export, for importing old leads.
const STAGE_ALIASES = {
    'new lead': 'NEW', new: 'NEW', fresh: 'NEW', natc: 'NATC', dnp: 'DNP', cold: 'COLD', warm: 'WARM',
    interested: 'INTERESTED', 'centre visit scheduled': 'VISIT_SCHEDULED', 'center visit scheduled': 'VISIT_SCHEDULED',
    'centre visit rescheduled': 'VISIT_RESCHEDULED', 'center visit rescheduled': 'VISIT_RESCHEDULED',
    'centre visit done - agree to pay': 'VISIT_AGREED', 'center visit done - agree to pay': 'VISIT_AGREED',
    'centre visit done - decision pending': 'VISIT_PENDING', 'center visit done - decision pending': 'VISIT_PENDING',
    'not interested': 'NOT_INTERESTED', 'invalid lead': 'INVALID', invalid: 'INVALID', enrolled: 'ENROLLED', lost: 'LOST',
    duplicate: 'DUPLICATE', 'wrong number': 'WRONG_NUMBER', 'joined elsewhere': 'JOINED_ELSEWHERE', 'joined other institute': 'JOINED_ELSEWHERE',
    'next year': 'NEXT_YEAR', 'not eligible': 'NOT_ELIGIBLE',
};
export const stageFromText = (t) => {
    const k = String(t || '').trim().toLowerCase();
    if (STAGE_ALIASES[k]) return STAGE_ALIASES[k];
    const own = STAGES.find(s => s.label.toLowerCase() === k); // a stage the Director added
    return own ? own.id : 'NEW';
};
