// Turning an uploaded sheet (rows of cells) into clean lead rows.
// Pure functions, so they are unit tested without a browser.
import { stageFromText } from './constants.js';

// ERP field -> header words we recognise (lower case, punctuation removed).
export const FIELDS = [
    { key: 'studentName', label: 'Student name', need: true, words: ['student name', 'name', 'lead name', 'full name', 'student'] },
    { key: 'phone', label: 'Phone', need: true, words: ['phone', 'mobile', 'phone number', 'mobile number', 'contact', 'student phone', 'number'] },
    { key: 'parentPhone', label: 'Parent phone', words: ['parent phone', 'parent phone number', 'father phone', 'parent mobile', 'alternate number', 'alternate phone'] },
    { key: 'currentClass', label: 'Class', words: ['class', 'standard', 'std', 'current class'] },
    { key: 'courseInterest', label: 'Course', words: ['course', 'course interest', 'program', 'stream'] },
    { key: 'school', label: 'School', words: ['school', 'school name', 'college'] },
    { key: 'board', label: 'Board', words: ['board', 'boards'] },
    { key: 'rank', label: 'Rank', words: ['rank'] },
    { key: 'score', label: 'UNSAT score', words: ['unsat score', 'score', 'marks', 'unsat'] },
    { key: 'area', label: 'Area / city', words: ['area', 'city', 'location', 'address'] },
    { key: 'source', label: 'Lead source', words: ['source', 'lead source'] },
    { key: 'collectedBy', label: 'Collected by', words: ['lead collected by', 'collected by', 'bde', 'bde name'] },
    { key: 'stage', label: 'Stage (old)', words: ['status', 'stage', 'lead status', 'lead stage'] },
    // Extra columns a TeleCRM export carries, so old leads keep their history.
    { key: 'owner', label: 'Telecaller (old)', words: ['assigned to', 'lead owner', 'owner', 'assignee', 'telecaller', 'caller', 'agent'] },
    { key: 'nextFollowUp', label: 'Follow-up date', words: ['next follow up', 'follow up date', 'follow up', 'followup', 'callback', 'call back', 'next call', 'reminder'] },
    // TeleCRM v2 export: "Remarks" holds every remark (newest first), "Last remark" the latest.
    { key: 'oldRemarks', label: 'All remarks', words: ['remarks', 'all remarks'] },
    { key: 'lastNote', label: 'Last remark', words: ['last remark', 'remark', 'notes', 'note', 'comments', 'comment', 'description'] },
    { key: 'temperature', label: 'Hot / Warm / Cold', words: ['rating', 'temperature', 'priority', 'lead rating'] },
    { key: 'createdOn', label: 'Lead date', words: ['created on', 'created at', 'created date', 'lead date', 'date added', 'created'] },
    // TeleCRM export extras (6 Dec 2026): keep the lost reason and the call counts.
    { key: 'lostReason', label: 'Lost reason', words: ['lost reason', 'reason lost', 'lost reasons'] },
    { key: 'callCount', label: 'Calls made', words: ['calls made', 'call count', 'total calls', 'no of calls'] },
    { key: 'connectedCalls', label: 'Connected calls', words: ['connected calls'] },
    { key: 'talkSeconds', label: 'Talk time (sec)', words: ['talk time sec', 'talk time seconds', 'talk time'] },
    { key: 'lastCalledBy', label: 'Last called by', words: ['last called by'] },
    { key: 'lastCallAt', label: 'Last call at', words: ['last call at', 'last called at', 'last call date', 'last call'] },
    { key: 'visitDate', label: 'Centre visit date', words: ['centre visit date', 'center visit date', 'visit date'] },
    { key: 'telecrmId', label: 'TeleCRM lead id', words: ['telecrm lead id', 'lead id'] },
];

const clean = (h) => String(h ?? '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

// Best guess of which column holds which field; exact header matches win.
export const guessMapping = (headers) => {
    const map = {};
    const used = new Set();
    const hs = headers.map(clean);
    for (const pass of ['exact', 'contains']) {
        for (const f of FIELDS) {
            if (map[f.key] != null) continue;
            const i = hs.findIndex((h, idx) => !used.has(idx) && h && f.words.some(w => (pass === 'exact' ? h === w : h.includes(w))));
            if (i >= 0) { map[f.key] = i; used.add(i); }
        }
    }
    return map;
};

// Indian mobile numbers to 10 digits; anything else is rejected.
export const tenDigits = (v) => {
    let d = String(v ?? '').replace(/\.0+$/, '').replace(/\D/g, '');
    if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
    if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
    return /^[6-9]\d{9}$/.test(d) ? d : '';
};

// CSV text -> rows (handles quotes, commas and new lines inside quotes).
export const parseCsv = (text) => {
    const rows = []; let row = []; let cell = ''; let q = false;
    const s = String(text).replace(/^\uFEFF/, '');
    for (let i = 0; i < s.length; i += 1) {
        const c = s[i];
        if (q) {
            if (c === '"' && s[i + 1] === '"') { cell += '"'; i += 1; } else if (c === '"') q = false; else cell += c;
        } else if (c === '"') q = true;
        else if (c === ',') { row.push(cell); cell = ''; }
        else if (c === '\n' || c === '\r') {
            if (c === '\r' && s[i + 1] === '\n') i += 1;
            row.push(cell); rows.push(row); row = []; cell = '';
        } else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(x => String(x).trim() !== ''));
};

// Dates in exports: 2026-11-21, 21/11/2026, 21-11-26, 21 Nov 2026, Excel serials.
export const ymdFrom = (v) => {
    if (v == null || v === '') return '';
    if (typeof v === 'number' && v > 20000 && v < 80000) { const d = new Date(Date.UTC(1899, 11, 30) + v * 86400000); return d.toISOString().slice(0, 10); }
    const t = String(v).trim();
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
    if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(t); // Indian day first
    if (m) { const y = m[3].length === 2 ? `20${m[3]}` : m[3]; const mo = Number(m[2]); const d = Number(m[1]); if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`; }
    const d = new Date(t);
    return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
// "2026-12-01 14:30" (IST, as TeleCRM exports) or any date: a Date, or null.
export const whenFrom = (v) => {
    if (v == null || v === '') return null;
    const t = String(v).trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})/.exec(t);
    if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - 330 * 60000); // IST to UTC
    const d = ymdFrom(v);
    return d ? new Date(`${d}T00:00:00+05:30`) : null;
};
const TEMP_WORDS = { hot: 'HOT', warm: 'WARM', cold: 'COLD', high: 'HOT', medium: 'WARM', low: 'COLD' };

// Rows + mapping -> { good, bad, dupes } against phones already in the ERP.
export const buildLeads = (rows, map, existingPhones = new Set()) => {
    const good = []; const bad = []; const dupes = [];
    const seen = new Set();
    rows.forEach((r, idx) => {
        const get = (k) => (map[k] == null ? '' : String(r[map[k]] ?? '').trim());
        const phone = tenDigits(get('phone'));
        const name = get('studentName');
        if (!phone || !name) { bad.push({ line: idx + 2, why: !name ? 'No name' : 'Phone is not a 10-digit mobile', raw: r }); return; }
        // A number counts once: a repeat in the file is a file repeat even when it is also in the ERP.
        if (seen.has(phone)) { dupes.push({ line: idx + 2, phone, name, where: 'file' }); return; }
        seen.add(phone);
        if (existingPhones.has(phone)) { dupes.push({ line: idx + 2, phone, name, where: 'erp' }); return; }
        const lead = { studentName: name, phone, stage: map.stage == null ? 'NEW' : stageFromText(get('stage')) };
        const parent = tenDigits(get('parentPhone'));
        if (parent && parent !== phone) lead.parentPhone = parent;
        for (const k of ['currentClass', 'courseInterest', 'school', 'board', 'rank', 'score', 'area', 'source', 'collectedBy', 'owner']) {
            const v = get(k); if (v) lead[k] = v.slice(0, 120);
        }
        const raw = (k) => (map[k] == null ? '' : r[map[k]]);
        const allRemarks = get('oldRemarks'); if (allRemarks) lead.oldRemarks = allRemarks.slice(0, 3000);
        const note = get('lastNote') || allRemarks.split(' | ')[0] || ''; if (note) lead.lastNote = note.slice(0, 500);
        const fu = ymdFrom(raw('nextFollowUp')); if (fu) lead.nextFollowUp = fu;
        const made = ymdFrom(raw('createdOn')); if (made) lead.importedCreatedOn = made;
        const rate = get('temperature');
        const temp = TEMP_WORDS[rate.toLowerCase().split(/\s+/)[0]]; if (temp) lead.temperature = temp;
        else if (/^[0-5](\.0+)?$/.test(rate) && Number(rate) > 0) lead.stars = Number(rate); // TeleCRM rating is 0 to 5 stars
        const lr = get('lostReason'); if (lr) lead.lostReason = lr.slice(0, 60);
        const num = (k) => { const n = Number(String(get(k)).replace(/[^0-9.]/g, '')); return Number.isFinite(n) && n > 0 ? Math.round(n) : 0; };
        if (num('callCount')) lead.callCount = num('callCount');
        if (num('connectedCalls')) lead.connectedCalls = num('connectedCalls');
        if (num('talkSeconds')) lead.oldTalkSeconds = num('talkSeconds');
        const lcb = get('lastCalledBy'); if (lcb) lead.lastCalledBy = lcb.slice(0, 60);
        const lca = whenFrom(raw('lastCallAt')); if (lca) lead.lastCallAt = lca;
        const vd = ymdFrom(raw('visitDate')); if (vd) lead.visitDate = vd;
        const tid = get('telecrmId'); if (tid) lead.telecrmId = tid.slice(0, 60);
        good.push(lead);
    });
    return { good, bad, dupes };
};

// Split leads between telecallers: equal round robin, or fixed counts.
export const splitLeads = (ids, people, counts = null) => {
    const out = Object.fromEntries(people.map(p => [p, []]));
    if (!people.length) return out;
    if (counts) {
        let i = 0;
        for (const p of people) { const n = Math.max(0, Number(counts[p]) || 0); out[p] = ids.slice(i, i + n); i += n; }
        return out;
    }
    ids.forEach((id, i) => out[people[i % people.length]].push(id));
    return out;
};

// TeleCRM call history export (one row per event). Returns the events per
// lead, keyed by TeleCRM lead id and by phone, ready to add to the lead's
// activity: old calls (OUT/IN/missed), stage changes and follow-up tasks.
const HIST_COLS = {
    id: ['telecrm lead id', 'lead id'], phone: ['phone', 'mobile'], when: ['when ist', 'when', 'time', 'date'],
    type: ['type', 'event'], by: ['by', 'user'], result: ['call result', 'result'], talk: ['talk sec', 'talk time sec', 'duration'],
    from: ['from status'], to: ['to status'], lost: ['lost reason'], task: ['task'], due: ['task due ist', 'task due'], taskStatus: ['task status'],
    remark: ['remark', 'note'], kind: ['kind'],
};
const callResultFrom = (v) => {
    const s = String(v || '').toUpperCase();
    if (s === 'CONNECTED' || s === 'ANSWERED') return 'CONNECTED';
    if (s.includes('BUSY')) return 'NUMBER_BUSY';
    if (s.includes('SWITCH')) return 'SWITCHED_OFF';
    if (s.includes('WRONG') || s.includes('INVALID')) return 'WRONG_NUMBER';
    if (s.includes('LATER') || s.includes('CALLBACK') || s.includes('CALL_BACK')) return 'CALL_LATER';
    return 'NO_ANSWER';
};
export const parseCallHistory = (rows) => {
    const [head = [], ...body] = rows;
    const hs = head.map(clean);
    const col = Object.fromEntries(Object.entries(HIST_COLS).map(([k, words]) => {
        let i = hs.findIndex(h => words.includes(h));
        if (i < 0) i = hs.findIndex(h => words.some(w => h.startsWith(w)));
        return [k, i];
    }));
    const byLead = new Map();
    let skipped = 0;
    body.forEach(r => {
        const get = (k) => (col[k] >= 0 ? String(r[col[k]] ?? '').trim() : '');
        const type = get('type').toUpperCase();
        const at = whenFrom(get('when'));
        const key = get('id') || tenDigits(get('phone'));
        if (!at || !key) { skipped += 1; return; }
        const by = get('by') || 'TeleCRM';
        const talk = Math.max(0, Math.round(Number(get('talk')) || 0));
        let e = null;
        const remark = get('remark').slice(0, 1000);
        if ((!type || type === 'USER_NOTE' || type === 'SALES_FLOW_ACTION') && remark) {
            // A typed remark or a sales-form answer (remarks file, or history v2).
            const form = type === 'SALES_FLOW_ACTION' || /sales/i.test(get('kind'));
            e = { type: 'NOTE', old: true, note: form && !/^form/i.test(remark) ? `Form: ${remark}` : remark, by };
        } else if (type === 'OUTGOING_CALL') e = { type: 'CALL', old: true, direction: 'OUT', result: talk > 0 ? 'CONNECTED' : callResultFrom(get('result')), talkSeconds: talk, by };
        else if (type === 'INCOMING_CALL') e = { type: 'CALL', old: true, direction: 'IN', result: 'CONNECTED', talkSeconds: talk, by };
        else if (type === 'MISSED_CALL') e = { type: 'CALL', old: true, direction: 'IN', result: 'MISSED', talkSeconds: 0, by };
        else if (type === 'STATUS_CHANGE') {
            const to = get('to');
            if (!to) { skipped += 1; return; }
            e = { type: 'STAGE', old: true, stage: stageFromText(to), from: get('from') ? stageFromText(get('from')) : '', note: `TeleCRM: ${get('from') || '…'} → ${to}`, by };
            const lr = get('lost'); if (lr) e.lostReason = lr;
        } else if (type === 'TASK_CREATION_ACTION') {
            const due = whenFrom(get('due'));
            e = { type: 'TASK', old: true, note: get('task') || 'Follow-up', by, ...(due ? { due: due.getTime() } : {}), ...(get('taskStatus') ? { status: get('taskStatus') } : {}) };
        } else { skipped += 1; return; }
        if (remark && e.type !== 'NOTE' && e.type !== 'TASK') e.note = e.note ? `${e.note} · ${remark}` : remark;
        e.atMs = at.getTime();
        e.phone = tenDigits(get('phone'));
        e.id = get('id');
        if (!byLead.has(key)) byLead.set(key, []);
        byLead.get(key).push(e);
    });
    return { byLead, skipped, events: [...byLead.values()].reduce((s, l) => s + l.length, 0) };
};
