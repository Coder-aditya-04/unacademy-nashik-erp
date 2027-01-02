// Telecalling data. Telecalling leads live in their own collection
// (`tele_leads`) so tens of thousands of cold leads never slow the counselling
// CRM. A lead moves into `leads` (the Admissions board) once it is Interested
// or a centre visit is booked. Every call is one doc in `calls`.
import { db } from '../firebase';
import { bumpPerf } from './perfService';
import { shareLive } from './cacheService';
import { rowReader } from './liveRows';
import { appBuild } from './phone';
import { countsTalk } from '../utils/targets';
import {
    collection, doc, getDoc, getDocs, query, where, writeBatch, addDoc, updateDoc, onSnapshot,
    serverTimestamp, Timestamp, increment, arrayUnion, arrayRemove, limit, getCountFromServer, deleteDoc, startAfter, getDocsFromServer,
} from 'firebase/firestore';
import { STAGE, VISITED } from '../modules/tele/constants';
import { fromTeleActivity } from '../utils/timeline';
import { centreIds, managerCentre } from './scope';
import { nameMatcher } from '../modules/tele/names';

// A Manager may read only their own centre's leads (rules), so every
// telecalling query that is not already by centre names it for them; without
// it Firestore refuses the whole query and the screen shows 0 (19 Dec 2026).
const mineOnly = () => (managerCentre() ? [where('centerId', 'in', centreIds(managerCentre()))] : []);

export const TELE = 'tele_leads';
export const UPLOADS = 'lead_uploads';
export const CALLS = 'calls';
const CHUNK = 400; // Firestore allows 500 writes per batch

const rows = (snap) => snap.docs.map(d => ({ id: d.id, ...d.data() }));

// Phones already in the ERP (telecalling pool + counselling leads), for duplicate checks.
export const fetchKnownPhones = async (centerId) => {
    const scope = (c) => (centerId && centerId !== 'ALL' ? query(collection(db, c), where('centerId', '==', centerId)) : collection(db, c));
    const [a, b] = await Promise.all([getDocs(scope(TELE)), getDocs(scope('leads'))]);
    const set = new Set();
    [...a.docs, ...b.docs].forEach(d => { const p = d.data().phone; if (p) set.add(String(p)); });
    return set;
};

// Saves one upload: an upload record, then the leads in batches.
// people: telecallers; a lead whose old owner matches one by name goes
// straight into that telecaller's queue (TeleCRM import).
export const ownerMatch = (owner, people = []) => {
    const o = String(owner || '').trim().toLowerCase();
    if (!o) return null;
    return people.find(p => String(p.name || '').trim().toLowerCase() === o)
        || people.find(p => String(p.name || '').trim().toLowerCase().split(/\s+/)[0] === o.split(/\s+/)[0]) || null;
};

export const importLeads = async ({ leads, fileName, uploadName, centerId, user, skipped, people = [], campaign = null, share = false }, onProgress = () => {}) => {
    // campaign = {id, name, team, total}. A lead whose old TeleCRM caller
    // matches a caller goes to that caller. The rest wait unassigned for the
    // Manager to give out in Allocate (Aditya, 19 Dec 2026: Managers want to
    // choose, e.g. skip a caller who is absent). share: true splits them
    // equally across the campaign's team straight away, as before.
    const team = share ? (campaign?.team || []) : [];
    let turn = Number(campaign?.total) || 0;
    const up = await addDoc(collection(db, UPLOADS), {
        fileName, name: uploadName || fileName, centerId, total: leads.length, saved: 0,
        duplicates: skipped?.dupes || 0, invalid: skipped?.bad || 0,
        by: user?.name || 'Team', byUid: user?.uid || null, createdAt: serverTimestamp(), status: 'SAVING',
    });
    let saved = 0; let matched = 0;
    for (let i = 0; i < leads.length; i += CHUNK) {
        const batch = writeBatch(db);
        leads.slice(i, i + CHUNK).forEach(l => {
            let who = ownerMatch(l.owner, people);
            if (who) matched += 1;
            else if (team.length) { who = team[turn % team.length]; turn += 1; }
            const { owner, ...rest } = l;
            batch.set(doc(collection(db, TELE)), {
                callCount: 0, lastCallAt: null, nextFollowUp: null,
                ...rest, centerId, uploadId: up.id, uploadName: uploadName || fileName,
                ...(campaign ? { campaignId: campaign.id, campaignName: campaign.name } : {}),
                ...(owner ? { oldOwner: owner } : {}),
                assignedTo: who ? who.uid : null, assignedToName: who ? who.name : '',
                ...(who ? { allocatedAt: serverTimestamp(), allocatedBy: user?.name || 'Team' } : {}),
                createdAt: serverTimestamp(), createdBy: user?.uid || null,
            });
        });
        await batch.commit();
        saved += Math.min(CHUNK, leads.length - i);
        onProgress(saved);
    }
    await updateDoc(up, { saved, matched, status: 'DONE', ...(campaign ? { campaignId: campaign.id } : {}) });
    if (campaign) await updateDoc(doc(db, CAMPAIGNS, campaign.id), { total: increment(saved), uploadIds: arrayUnion(up.id) });
    return { id: up.id, saved, matched, shared: team.length ? saved - matched : 0 };
};

export const subscribeUploads = (centerId, cb) => shareLive(`teleUploads:${centerId || 'ALL'}`, (emit, fail) => onSnapshot(
    centerId && centerId !== 'ALL' ? query(collection(db, UPLOADS), where('centerId', '==', centerId)) : collection(db, UPLOADS),
    (s) => emit(rows(s).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))),
    (e) => { console.error(e); emit([]); fail(); }), cb);

// Undo a wrong upload (Director only): deletes the upload's telecalling
// leads, the upload record and any campaign made only from it. Leads already
// sent to the Admissions board are kept, so no counselling work is lost.
export const deleteUpload = async (u, onProgress = () => {}) => {
    const all = rows(await getDocs(query(collection(db, TELE), where('centerId', '==', u.centerId), where('uploadId', '==', u.id))));
    const keep = all.filter(l => l.promotedLeadId);
    const gone = all.filter(l => !l.promotedLeadId);
    for (let i = 0; i < gone.length; i += 400) {
        const b = writeBatch(db);
        gone.slice(i, i + 400).forEach(l => b.delete(doc(db, TELE, l.id)));
        await b.commit();
        onProgress(Math.min(i + 400, gone.length), gone.length);
    }
    const camps = rows(await getDocs(query(collection(db, CAMPAIGNS), where('centerId', '==', u.centerId), where('uploadIds', 'array-contains', u.id))));
    let campaignsDeleted = 0;
    for (const c of camps) {
        const left = (c.uploadIds || []).filter(x => x !== u.id);
        if (!left.length && !keep.some(l => l.campaignId === c.id)) { await deleteDoc(doc(db, CAMPAIGNS, c.id)); campaignsDeleted += 1; }
        else await updateDoc(doc(db, CAMPAIGNS, c.id), { uploadIds: arrayRemove(u.id), total: increment(-gone.filter(l => l.campaignId === c.id).length) });
    }
    if (!keep.length) await deleteDoc(doc(db, UPLOADS, u.id));
    else await updateDoc(doc(db, UPLOADS, u.id), { saved: keep.length, status: 'UNDONE' });
    return { deleted: gone.length, kept: keep.length, campaignsDeleted };
};

// Leads waiting for a telecaller (optionally from one upload).
// Always asks the server (20 Dec 2026: Allocate showed "0 waiting" for a
// fresh upload of 150 that the server held, so a cached answer is not
// trusted here). If the narrow query is refused, one upload is read by its
// id and filtered here, so a Manager can still share it out; any other
// failure is thrown, and Allocate shows it instead of a silent 0.
export const fetchUnassigned = async (centerId, uploadId) => {
    const scope = [];
    if (centerId && centerId !== 'ALL') scope.push(where('centerId', '==', centerId));
    if (uploadId) scope.push(where('uploadId', '==', uploadId));
    const waiting = (list) => list.filter(l => !l.assignedTo && !l.archived);
    try {
        return waiting(rows(await getDocsFromServer(query(collection(db, TELE), where('assignedTo', '==', null), ...scope, limit(10000)))));
    } catch (e) {
        console.error('fetchUnassigned', e);
        if (!uploadId) throw e;
        return waiting(rows(await getDocsFromServer(query(collection(db, TELE), ...scope, limit(10000)))));
    }
};

// Ending stages (Lost, Not interested, Duplicate…), not Enrolled.
export const ARCHIVE_AFTER = 3;
export const isEnding = (s) => !!s && s !== 'ENROLLED' && STAGE[s]?.open === false;
// Distinct people who put the lead in an ending stage (old TeleCRM history too), plus `me`.
export const enders = (activity = [], me) => {
    // Count only marks after the last "Bring back", so a restored lead starts fresh.
    const list = activity || [];
    const from = list.map(a => !!a.restored).lastIndexOf(true) + 1;
    // Count people by name: old TeleCRM history has only a name, newer
    // entries have both, so keying by uid would count one person twice.
    const key = (a) => String(a.by || a.byUid || '').trim().toLowerCase();
    const who = new Set(list.slice(from).filter(a => ['CALL', 'STAGE', 'VISIT'].includes(a.type) && isEnding(a.stage)).map(key).filter(Boolean));
    if (me) who.add(String(me).trim().toLowerCase());
    return who;
};
export const restoreTeleLead = (id, user) => updateDoc(doc(db, TELE, id), {
    archived: false, archivedWhy: '', activity: arrayUnion({ type: 'NOTE', restored: true, note: 'Brought back from Archived', at: Timestamp.now(), by: user?.name || 'Manager' }),
});

// Callers for campaigns and allocation: telecallers, and counsellors too
// (Aditya, 6 Dec 2026: counsellors also call UNSAT leads). Telecallers first.
const callersQuery = () => query(collection(db, 'users'), where('role', 'in', ['TELECALLER', 'Telecaller', 'telecaller', 'COUNSELLOR', 'Counsellor', 'counsellor', 'COUNSELOR', 'Counselor', 'STAFF', 'Staff']));
const toCallers = (all, centerId) => {
    // Older counsellor logins were saved with role STAFF (College Road), so
    // they count as counsellors here, as on the leaderboard.
    const isC = (u) => !String(u.role || '').toUpperCase().startsWith('TELE');
    const c = String(centerId || '').trim().toUpperCase();
    return all.filter(u => u.verified !== false && u.isActive !== false && (!c || c === 'ALL' || String(u.centerId || '').trim().toUpperCase() === c))
        .map(u => ({ uid: u.uid || u.id, name: u.name || u.email || 'Telecaller', centerId: u.centerId, role: isC(u) ? 'COUNSELLOR' : 'TELECALLER' }))
        .sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === 'TELECALLER' ? -1 : 1));
};
export const fetchTelecallers = async (centerId) => toCallers(rows(await getDocs(callersQuery())), centerId);
// Live, so a login that is switched off (or added) changes the list at once,
// not after the page is opened again (Aditya, 22 Dec 2026).
// Also gives every login { uid: { name, role, active } }, so a call's team can
// come from who made it. (`rows` keeps the same role test as callersQuery.)
const CALLER_ROLES = ['TELECALLER', 'COUNSELLOR', 'COUNSELOR', 'STAFF'];
export const subscribeTelecallers = (centerId, cb) => shareLive(`telecallers:${centerId || 'ALL'}`, (emit, fail) => onSnapshot(collection(db, 'users'), (s) => {
    const all = rows(s);
    emit([toCallers(all.filter(u => CALLER_ROLES.includes(String(u.role || '').trim().toUpperCase())), centerId),
        Object.fromEntries(all.map(u => [u.uid || u.id, { name: u.name || u.email || '', role: u.role || '', active: u.isActive !== false }]))]);
}, (e) => { console.error('callers', e); emit([[], {}]); fail(); }), ([people, everyone]) => cb(people, everyone));

export const countAssigned = async (uid) => (await getCountFromServer(query(collection(db, TELE), where('assignedTo', '==', uid), ...mineOnly()))).data().count;

// A Manager's read must name their centre (rules), so pass it when known.
export const fetchAssignedTo = async (uid, centres = null) => rows(await getDocs(query(collection(db, TELE), where('assignedTo', '==', uid),
    ...(centres && centres.length ? [where('centerId', 'in', centres)] : mineOnly()))));

// plan = { uid: [leadIds] }, names = { uid: name }; uid null = take back.
export const allocate = async (plan, names, user) => {
    const jobs = Object.entries(plan).flatMap(([uid, ids]) => ids.map(id => [id, uid === 'null' ? null : uid]));
    for (let i = 0; i < jobs.length; i += CHUNK) {
        const batch = writeBatch(db);
        jobs.slice(i, i + CHUNK).forEach(([id, uid]) => batch.update(doc(db, TELE, id), {
            assignedTo: uid, assignedToName: uid ? (names[uid] || '') : '',
            allocatedAt: uid ? serverTimestamp() : null, allocatedBy: user?.name || 'Team',
        }));
        await batch.commit();
    }
    return jobs.length;
};

// A telecaller's queue and calls stay live while they look at other pages, so
// coming back to the queue shows it at once instead of loading 700 leads again
// (25 Dec 2026, "the app is slow"). An open listener only pays for changes.
const MINE_OPEN_MS = 15 * 60 * 1000;
export const subscribeMyQueue = (uid, cb) => shareLive(`teleQueue:${uid}`, (emit, fail) => {
    const readRows = rowReader();
    return onSnapshot(query(collection(db, TELE), where('assignedTo', '==', uid)),
        (s) => emit(readRows(s).filter(l => !l.archived)), (e) => { console.error(e); emit([]); fail(); });
}, cb, { keepOpenMs: MINE_OPEN_MS });

// Calls made from `since` (ms) on, for one centre or all.
export const subscribeCalls = (centerId, since, cb, byUid = null) => {
    const parts = [where('startedAt', '>=', Timestamp.fromMillis(since))];
    if (byUid) parts.push(where('byUid', '==', byUid));
    else if (centerId && centerId !== 'ALL') parts.push(where('centerId', '==', centerId));
    return shareLive(`teleCalls:${byUid ? `by:${byUid}` : centerId || 'ALL'}:${since}`, (emit, fail) => {
        const readRows = rowReader();
        return onSnapshot(query(collection(db, CALLS), ...parts), (s) => emit(readRows(s)), (e) => { console.error(e); emit([]); fail(); });
    }, cb, byUid ? { keepOpenMs: MINE_OPEN_MS } : undefined);
};

// One finished call: the call record, the lead's history, and if the lead is
// now warm enough, a copy on the Admissions board.
// Automatic rules on every telecalling call (Aditya, 6 Dec 2026). They are
// listed for the Manager on Telecalling › Automatic rules (AUTO_RULES).
const UNANSWERED = ['NO_ANSWER', 'NUMBER_BUSY', 'SWITCHED_OFF'];
const tomorrowKey = (ms) => { const d = new Date(ms + 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const applyCallRules = (lead, c) => {
    const out = { ...c };
    const notes = [];
    if (UNANSWERED.includes(c.result)) {
        // 1. Not answered and no call-back date: call again tomorrow.
        if (!c.nextFollowUp) { out.nextFollowUp = tomorrowKey(c.startedAt || Date.now()); notes.push('Auto: call again tomorrow'); }
        // 2. Third unanswered call in a row on a new lead: mark it DNP (did not pick up).
        const past = (lead.activity || []).filter(a => a.type === 'CALL' && a.direction !== 'IN').slice(-2);
        if ((c.stage || 'NEW') === 'NEW' && past.length === 2 && past.every(a => UNANSWERED.includes(a.result))) { out.stage = 'DNP'; notes.push('Auto: 3 calls not answered, marked DNP'); }
    }
    if (notes.length) out.note = [c.note, ...notes].filter(Boolean).join(' · ');
    return out;
};
export const AUTO_RULES = [
    ['⏰', 'No answer, busy or switched off', 'If the telecaller sets no call-back date, the lead comes back in their queue tomorrow.'],
    ['📵', 'Three unanswered calls in a row', 'A new lead that did not pick up three times moves to DNP, so the queue shows fresh leads first.'],
    ['🏫', 'Visit booked', 'The lead moves to the Admissions board with the counsellor the telecaller picked, and that counsellor gets an alert.'],
    ['🔔', 'A parent\'s call was missed', 'The person whose phone it was gets an alert after 30 minutes if nobody has called back; the Manager sees it on Missed calls.'],
    ['🔁', 'Admissions stage changes', 'The telecalling stage follows it (visit done, agreed to pay, enrolled), so both pages always match.'],
];

// Many phones have no internet during or just after a call. The save is kept on
// the phone and sent when it is back, so the caller need not wait on "Saving…".
const savedOrQueued = (commit, ms = 8000) => {
    let late = false;
    commit.catch(e => { if (late) console.error('call sent later failed', e); });
    return Promise.race([commit.then(() => false), new Promise(r => setTimeout(() => { late = true; r(true); }, ms))]);
};

export const logCall = async (lead, c0, user) => {
    const c = c0.result === 'VISITED' ? c0 : applyCallRules(lead, c0);
    const startedAt = Timestamp.fromMillis(c.startedAt || Date.now());
    const call = {
        teleLeadId: lead.id, phone: lead.phone, studentName: lead.studentName || '', centerId: lead.centerId || '',
        by: user?.name || 'Team', byUid: user?.uid, startedAt, talkSeconds: Math.max(0, Math.round(c.talkSeconds || 0)),
        talkSource: c.talkSource || 'estimate', result: c.result, stageBefore: lead.stage || 'NEW', stage: c.stage,
        note: (c.note || '').slice(0, 500), nextFollowUp: c.nextFollowUp || null, recordingPath: null, app: appBuild(),
        ...(c.lostReason ? { lostReason: c.lostReason } : {}),
        ...(lead.campaignId ? { campaignId: lead.campaignId } : {}),
        createdAt: serverTimestamp(),
    };
    // A visit marked by the Manager is not a phone call: no call record.
    const visit = c.result === 'VISITED';
    // The call, the lead and the Admissions card are saved together, all or
    // nothing. Saved one after another, a failure half way left the lead at the
    // top of the queue, and every retry counted the same call again (22 Dec 2026).
    const ref = visit ? { id: null } : doc(collection(db, CALLS));
    const save = async (addBoard = () => {}) => {
        const batch = writeBatch(db);
        if (!visit) batch.set(ref, call);
        addBoard(batch);
        batch.update(doc(db, TELE, lead.id), update);
        const queued = await savedOrQueued(batch.commit());
        // Today's talk-time target and the leaderboard. Only talk time read from
        // the phone's call log, or timed on the phone, counts; a browser estimate does not.
        if (!c.noPerf) bumpPerf(user, { talkSeconds: countsTalk(call.talkSource) ? call.talkSeconds : 0, connected: c.result === 'CONNECTED', warm: !!STAGE[c.stage]?.hot && !STAGE[lead.stage || 'NEW']?.hot, at: c.startedAt || Date.now() })
            .catch(e => console.error('perf', e));
        return queued;
    };
    const update = {
        stage: c.stage, lastResult: c.result, lastCallAt: startedAt, callCount: increment(visit ? 0 : 1),
        nextFollowUp: c.nextFollowUp || null, lastNote: call.note,
        ...(c.lostReason ? { lostReason: c.lostReason } : {}),
        activity: arrayUnion({ type: visit ? 'VISIT' : 'CALL', role: visit ? 'Manager' : 'Telecaller', callId: ref.id, ...(call.byUid ? { byUid: call.byUid } : {}), result: c.result, stage: c.stage, note: call.note, ...(c.lostReason ? { lostReason: c.lostReason } : {}), ...(c.nextFollowUp ? { nextFollowUp: c.nextFollowUp } : {}), talkSeconds: call.talkSeconds, at: startedAt, by: call.by }),
    };
    const leadEntry = { type: visit ? 'VISIT' : 'CALL', ...(ref.id ? { callId: ref.id } : {}), result: `${STAGE[c.stage]?.label || c.stage}${c.lostReason ? ` (${c.lostReason})` : ''}`, note: call.note, date: startedAt, by: call.by, byId: call.byUid || 'unknown', role: visit ? 'Manager' : 'Telecaller', ...(call.talkSeconds ? { talkSeconds: call.talkSeconds } : {}) };
    // 3 different people put the lead in an ending stage: archive it so the
    // lists stay clean. Not deleted: Director/Manager can see and restore it.
    if (isEnding(c.stage) && !lead.archived && enders(lead.activity, call.by || call.byUid).size >= ARCHIVE_AFTER) {
        update.archived = true; update.archivedAt = startedAt;
        update.archivedWhy = `${STAGE[c.stage]?.label || c.stage} by ${ARCHIVE_AFTER} different people`;
    }
    const earlier = fromTeleActivity(lead.activity || [], (s) => STAGE[s]?.label || s);
    // Counsellor picked by the telecaller, who meets the parents on the visit.
    // Or the one picked earlier, when the visit was booked.
    const cn = c.counsellor && c.counsellor.uid ? c.counsellor
        : (STAGE[c.stage]?.promote && lead.counsellorUid ? { uid: lead.counsellorUid, name: lead.counsellorName || 'Counsellor' } : null);
    const assignEntry = cn ? { type: 'ASSIGN', result: `Counsellor: ${cn.name}`, note: 'Picked by the telecaller for the visit', date: startedAt, by: call.by, byId: call.byUid || 'unknown', role: 'Telecaller' } : null;
    const assign = cn ? { assignedTo: cn.uid, assignedByName: cn.name, assignedToName: cn.name } : {};
    if (cn) { update.counsellorUid = cn.uid; update.counsellorName = cn.name; }
    const newAssign = cn && cn.uid !== lead.counsellorUid;
    const rating = { ...(lead.temperature ? { temperature: lead.temperature } : {}), ...(lead.stars ? { stars: lead.stars } : {}) };
    if (lead.promotedLeadId) {
        // Already on the Admissions board: keep its timeline complete.
        // Not waited for: the call itself must not hang on it.
        updateDoc(doc(db, 'leads', lead.promotedLeadId), {
            teleStage: c.stage, lastUpdated: serverTimestamp(), ...(newAssign ? assign : {}),
            ...(c.nextFollowUp && STAGE[c.stage]?.promote ? { nextFollowUp: String(c.nextFollowUp).slice(0, 10), nextFollowUpTime: String(c.nextFollowUp).slice(11, 16) || null } : {}),
            timeline: arrayUnion(leadEntry, ...(newAssign ? [assignEntry] : [])),
        }).catch(e => console.error('timeline sync', e));
    } else if (c.selfPromote ? VISITED.includes(c.stage) : STAGE[c.stage]?.promote) {
        // A counsellor calling their own lead keeps it in telecalling until the
        // parents visit; then it goes to their own Admissions (Aditya, 6 Dec 2026).
        // Strict duplicates: if the number is already on the Admissions board, link to it.
        // Asked from the server: an offline copy could miss it and make a duplicate.
        const same = await getDocsFromServer(query(collection(db, 'leads'), where('phone', '==', lead.phone), limit(5)));
        const mine = same.docs.find(d => (d.data().centerId || 'UN_COLLEGE') === (lead.centerId || 'UN_COLLEGE')) || same.docs[0];
        if (mine) {
            const plain = { ...update };
            update.promotedLeadId = mine.id;
            try {
                const queued = await save((b) => b.update(mine.ref, {
                    teleLeadId: lead.id, teleStage: c.stage, lastUpdated: serverTimestamp(), ...assign,
                    timeline: arrayUnion(...earlier, leadEntry, ...(assignEntry ? [assignEntry] : [])),
                }));
                return { id: ref.id, promotedLeadId: mine.id, linked: true, queued };
            } catch (e) {
                // The number is an enquiry of the other centre, which this login
                // may not change: keep the call and say so, never lose the call.
                if (e?.code !== 'permission-denied') throw e;
                delete update.promotedLeadId; Object.assign(update, plain);
                const queued = await save();
                return { id: ref.id, promotedLeadId: null, otherCentre: true, queued };
            }
        }
        const l = doc(collection(db, 'leads'));
        update.promotedLeadId = l.id;
        const queued = await save((b) => b.set(l, {
            studentName: lead.studentName, phone: lead.phone, ...(lead.parentPhone ? { parentPhone: lead.parentPhone } : {}),
            centerId: lead.centerId || '', courseInterest: lead.courseInterest || '', currentClass: lead.currentClass || '',
            school: lead.school || '', ...(lead.score ? { unsatScore: String(lead.score) } : {}), source: 'Telecalling', sourceDetails: lead.campaignName || lead.uploadName || '',
            ...(lead.campaignId ? { campaignId: lead.campaignId, campaignName: lead.campaignName || '' } : {}),
            ...(lead.city ? { city: lead.city } : {}),
            status: 'NEW', nextFollowUp: c.nextFollowUp ? String(c.nextFollowUp).slice(0, 10) : null, nextFollowUpTime: c.nextFollowUp ? String(c.nextFollowUp).slice(11, 16) || null : null, teleLeadId: lead.id, teleStage: c.stage,
            telecaller: call.by, telecallerUid: call.byUid, ...rating, ...assign,
            timeline: [...earlier, leadEntry, ...(assignEntry ? [assignEntry] : [])],
            createdAt: serverTimestamp(), lastUpdated: serverTimestamp(),
        }));
        return { id: ref.id, promotedLeadId: l.id, archived: !!update.archived, queued };
    }
    const queued = await save();
    return { id: ref.id, promotedLeadId: null, archived: !!update.archived, queued };
};

// Hot / Warm / Cold + stars on a telecalling lead (copied to Admissions if promoted).
export const setTeleRating = async (lead, rating, user) => {
    const to = { temperature: rating.temperature || null, stars: Number(rating.stars) || 0 };
    const from = { temperature: lead.temperature || null, stars: Number(lead.stars) || 0 };
    const at = Timestamp.now();
    const entry = { type: 'RATING', to, from, at, date: at, by: user?.name || 'Team', byId: user?.uid || 'unknown', role: 'Telecaller' };
    await updateDoc(doc(db, TELE, lead.id), { temperature: to.temperature, stars: to.stars, activity: arrayUnion(entry) });
    if (lead.promotedLeadId) {
        await updateDoc(doc(db, 'leads', lead.promotedLeadId), { temperature: to.temperature, stars: to.stars, timeline: arrayUnion(entry), lastUpdated: serverTimestamp() })
            .catch(e => console.error('rating sync', e));
    }
};

// The Admissions board moves on (visited, admitted, not interested): the
// telecalling lead's stage follows, so the telecalling page stays true
// (Aditya, 6 Dec 2026). lead: the Admissions lead (needs teleLeadId).
const STAGE_FOR_STATUS = {
    VISITED: 'VISIT_PENDING', COUNSELLING_DONE: 'VISIT_PENDING', QUOTE_SENT: 'VISIT_PENDING', FOLLOW_UP: 'VISIT_PENDING',
    UNDER_VERIFICATION: 'VISIT_AGREED', TOKEN_PAID: 'VISIT_AGREED', PENDING_APPROVAL: 'VISIT_AGREED',
    CONVERTED: 'ENROLLED', ADMISSION_TAKEN: 'ENROLLED',
    NOT_INTERESTED: 'NOT_INTERESTED', LOST: 'LOST', REJECTED: 'NOT_INTERESTED',
    DUPLICATE: 'DUPLICATE', WRONG_NUMBER: 'WRONG_NUMBER', JOINED_ELSEWHERE: 'JOINED_ELSEWHERE', NEXT_YEAR: 'NEXT_YEAR', NOT_ELIGIBLE: 'NOT_ELIGIBLE',
};
const ORDER = ['NEW', 'NATC', 'DNP', 'COLD', 'WARM', 'INTERESTED', 'VISIT_SCHEDULED', 'VISIT_RESCHEDULED', 'VISIT_PENDING', 'VISIT_AGREED', 'ENROLLED'];
export const syncTeleStage = async (lead, status, user) => {
    const teleId = lead?.teleLeadId;
    const up = String(status || '').toUpperCase();
    const stage = STAGE_FOR_STATUS[up] || (STAGE[up] && !STAGE[up].open ? up : undefined); // custom closed stages too
    if (!teleId || !stage) return;
    try {
        const ref = doc(db, TELE, teleId);
        const snap = await getDoc(ref);
        if (!snap.exists()) return;
        const was = snap.data().stage || 'NEW';
        // Never move a lead backwards (e.g. Enrolled back to Visit pending).
        if (was === stage || (ORDER.indexOf(was) > ORDER.indexOf(stage) && ORDER.indexOf(stage) >= 0)) return;
        await updateDoc(ref, {
            stage,
            activity: arrayUnion({ type: 'STAGE', stage, note: `Admissions: ${STAGE[stage]?.label || stage}`, at: Timestamp.now(), by: user?.name || 'Team', role: user?.role || 'Counsellor' }),
        });
    } catch (e) { console.warn('tele stage sync', e); }
};

// ---------------- Campaigns (Aditya, 5 Dec 2026) ----------------
// A campaign is a named set of telecalling leads given to a team of callers,
// for one centre. Its numbers come from its leads' call history.
export const CAMPAIGNS = 'tele_campaigns';

export const subscribeCampaigns = (centerId, cb) => shareLive(`teleCampaigns:${centerId}`, (emit, fail) => onSnapshot(
    query(collection(db, CAMPAIGNS), where('centerId', '==', centerId)),
    (s) => emit(rows(s).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))),
    (e) => { console.error('campaigns', e); emit([]); fail(); }), cb);

// Leads waiting in the pool that a new campaign can take.
export const campaignPool = async (centerId, uploadIds = [], stages = ['NEW']) => {
    const all = uploadIds.length
        ? (await Promise.all(uploadIds.map(u => fetchUnassigned(centerId, u)))).flat()
        : await fetchUnassigned(centerId, null);
    return all.filter(l => !l.campaignId && stages.includes(l.stage || 'NEW'));
};

// team: [{uid, name}]; leads: pool leads (already filtered). share: true
// gives them out round robin; otherwise they join the campaign unassigned
// and the Manager gives them out in Allocate.
export const createCampaign = async ({ name, centerId, team, leads, uploadIds = [], stages = [], user, share = false }) => {
    const n = String(name || '').trim();
    if (!n) throw new Error('Give the campaign a name.');
    if (!team.length) throw new Error('Pick at least one caller for the team.');
    const ref = await addDoc(collection(db, CAMPAIGNS), {
        name: n.slice(0, 80), centerId, team: team.map(t => ({ uid: t.uid, name: t.name })), uploadIds, stages,
        total: leads.length, status: 'ACTIVE', by: user?.name || 'Team', byUid: user?.uid || null, createdAt: serverTimestamp(),
    });
    const at = Timestamp.now();
    for (let i = 0; i < leads.length; i += CHUNK) {
        const batch = writeBatch(db);
        leads.slice(i, i + CHUNK).forEach((l, j) => {
            const t = team[(i + j) % team.length];
            batch.update(doc(db, TELE, l.id), {
                campaignId: ref.id, campaignName: n.slice(0, 80),
                ...(share ? { assignedTo: t.uid, assignedToName: t.name, allocatedAt: at, allocatedBy: user?.name || 'Team' } : {}),
            });
        });
        await batch.commit();
    }
    return { id: ref.id, total: leads.length };
};

export const setCampaignStatus = (id, status) => updateDoc(doc(db, CAMPAIGNS, id), { status });

// More leads for a running campaign: shared out to its team, carrying on the
// round robin where it stopped so everyone stays even.
export const addToCampaign = async (c, leads, user, share = false) => {
    const team = c.team || [];
    if (share && !team.length) throw new Error('This campaign has no callers. Edit it and pick the team first.');
    const at = Timestamp.now();
    let turn = Number(c.total) || 0;
    for (let i = 0; i < leads.length; i += CHUNK) {
        const batch = writeBatch(db);
        leads.slice(i, i + CHUNK).forEach(l => {
            const t = share ? team[turn % team.length] : null; turn += 1;
            batch.update(doc(db, TELE, l.id), {
                campaignId: c.id, campaignName: c.name,
                ...(t ? { assignedTo: t.uid, assignedToName: t.name, allocatedAt: at, allocatedBy: user?.name || 'Team' } : {}),
            });
        });
        await batch.commit();
    }
    await updateDoc(doc(db, CAMPAIGNS, c.id), { total: increment(leads.length) });
    return leads.length;
};

// Rename a campaign or change its team. With reshare, the leads nobody has
// called yet are shared out again among the new team.
export const updateCampaign = async (c, { name, team, reshare = false }, user) => {
    const n = String(name || '').trim().slice(0, 80);
    if (!n) throw new Error('Give the campaign a name.');
    if (!team.length) throw new Error('Pick at least one caller for the team.');
    await updateDoc(doc(db, CAMPAIGNS, c.id), { name: n, team: team.map(t => ({ uid: t.uid, name: t.name })), editedBy: user?.name || 'Team', editedAt: serverTimestamp() });
    const leads = (n !== c.name || reshare) ? await fetchCampaignLeads(c.id) : [];
    const at = Timestamp.now();
    let turn = 0; let moved = 0;
    for (let i = 0; i < leads.length; i += CHUNK) {
        const batch = writeBatch(db);
        leads.slice(i, i + CHUNK).forEach(l => {
            const up = n !== c.name ? { campaignName: n } : {};
            if (reshare && !(l.callCount > 0) && !l.promotedLeadId) {
                const t = team[turn % team.length]; turn += 1;
                if (t.uid !== l.assignedTo) { Object.assign(up, { assignedTo: t.uid, assignedToName: t.name, allocatedAt: at, allocatedBy: user?.name || 'Team' }); moved += 1; }
            }
            if (Object.keys(up).length) batch.update(doc(db, TELE, l.id), up);
        });
        await batch.commit();
    }
    return { moved };
};

// Record on the telecalling lead which counsellor meets the parents.
export const updateTeleCounsellor = (teleLeadId, cn) => updateDoc(doc(db, TELE, teleLeadId), { counsellorUid: cn.uid, counsellorName: cn.name });

// Every call made on one telecalling lead, oldest first (the lead's history).
// The centre is part of the query so a Manager's read passes the rules.
export const fetchLeadCalls = async (teleLeadId, centerId = '') => rows(await getDocs(query(collection(db, CALLS), where('teleLeadId', '==', teleLeadId), where('centerId', '==', centerId || ''))))
    .sort((a, b) => (a.startedAt?.seconds || 0) - (b.startedAt?.seconds || 0));

export const fetchCampaignLeads = async (campaignId) => rows(await getDocs(query(collection(db, TELE), where('campaignId', '==', campaignId), ...mineOnly())));

// The telecalling CRM list: one centre, narrowed by caller / stage / campaign.
// The same list asked for again within 2 minutes (switching filters back and
// forth, leaving and coming back) is served from memory: each fetch pays for
// up to 1,500 leads (Firebase bill, 18 Dec 2026). fresh: true after a change.
const TELE_LIST_TTL = 2 * 60 * 1000;
const teleListCache = new Map();
export const fetchTeleLeads = async (opts, { fresh = false } = {}) => {
    const key = JSON.stringify([opts.centerId, opts.assignedTo || '', opts.stage || '', opts.campaignId || '', opts.phone || '']);
    const hit = teleListCache.get(key);
    if (!fresh && hit && Date.now() - hit.at < TELE_LIST_TTL) return hit.rows.map(r => ({ ...r }));
    if (fresh) teleListCache.clear();
    const list = await fetchTeleLeadsNow(opts);
    teleListCache.set(key, { at: Date.now(), rows: list });
    return list.map(r => ({ ...r }));
};
const fetchTeleLeadsNow = async ({ centerId, assignedTo, stage, campaignId, phone }) => {
    const parts = [where('centerId', '==', centerId)];
    if (phone) parts.push(where('phone', '==', phone));
    if (assignedTo === 'NONE') parts.push(where('assignedTo', '==', null));
    else if (assignedTo) parts.push(where('assignedTo', '==', assignedTo));
    if (stage) parts.push(where('stage', '==', stage));
    if (campaignId) parts.push(where('campaignId', '==', campaignId));
    // Every lead, read in pages of 1,000 (Aditya, 19 Dec 2026: College Road's
    // UNSAT campaign has 2,300+ leads and the old 1,500 cap hid the rest).
    const out = [];
    let last = null;
    for (;;) {
        const snap = await getDocs(query(collection(db, TELE), ...parts, ...(last ? [startAfter(last)] : []), limit(TELE_PAGE)));
        snap.docs.forEach(d => out.push({ id: d.id, ...d.data() }));
        if (snap.docs.length < TELE_PAGE || out.length >= TELE_MAX) break;
        last = snap.docs[snap.docs.length - 1];
    }
    return out;
};
const TELE_PAGE = 1000;
export const TELE_MAX = 20000;

// Give leads to another caller for a fresh call. to = {uid, name}, or
// rotate = team: each lead goes to the next team member after its caller.
export const handOver = async (leads, { to = null, rotate = null }, user) => {
    const at = Timestamp.now();
    let n = 0;
    for (let i = 0; i < leads.length; i += CHUNK) {
        const batch = writeBatch(db);
        leads.slice(i, i + CHUNK).forEach(l => {
            let next = to;
            if (rotate && rotate.length > 1) {
                const k = rotate.findIndex(t => t.uid === l.assignedTo);
                next = rotate[(k + 1) % rotate.length];
            }
            if (!next || next.uid === l.assignedTo) return;
            n += 1;
            batch.update(doc(db, TELE, l.id), {
                assignedTo: next.uid, assignedToName: next.name, allocatedAt: at, allocatedBy: user?.name || 'Team',
                ...(l.assignedTo ? { prevCallers: arrayUnion({ uid: l.assignedTo, name: l.assignedToName || '', until: at }) } : {}),
                activity: arrayUnion({ type: 'HANDOVER', from: l.assignedToName || 'Nobody', to: next.name, at, by: user?.name || 'Team', role: 'Manager' }),
            });
        });
        await batch.commit();
    }
    return n;
};

// The Manager marks that the parents came to the centre: the lead moves to
// the Admissions board (same path as a telecaller's "Visit done").
// A counsellor of the lead's centre must be picked (Aditya, 6 Dec 2026):
// no lead reaches the Admissions board without one.
export const markVisited = (lead, user, counsellor) => {
    if (!counsellor?.uid && !lead.counsellorUid) throw new Error('Pick the counsellor who met the parents.');
    return logCall(lead, {
        result: 'VISITED', stage: lead.stage === 'VISIT_AGREED' ? 'VISIT_AGREED' : 'VISIT_PENDING', talkSeconds: 0, talkSource: 'none',
        note: 'Parents visited the centre (marked by the Manager)', noPerf: true, counsellor: counsellor?.uid ? counsellor : null,
    }, user);
};

// Numbers for one campaign, overall and per caller, from its leads.
// team: the campaign's callers, so someone with no leads or calls yet still
// gets a row (Aditya, 18 Dec 2026). Calls made in TeleCRM before the move go
// on their own "Before ERP (TeleCRM)" row instead of nobody's.
export const OLD_ROW = 'Before ERP (TeleCRM)';
export const campaignStats = (leads, team = []) => {
    const tot = { leads: leads.length, called: 0, calls: 0, connected: 0, talk: 0, hot: 0, visited: 0, admitted: 0, closed: 0 };
    const by = {};
    // One row per person (Aditya, 19 Dec 2026): TeleCRM history carries the
    // TeleCRM spelling ("Namierah Shah", "Harun Shaikh", "Chetan Mista"), the
    // ERP has the login name ("Namierah  Shah", "Harun shaikh", "Chetan
    // Mishra(UN)"). Match on the cleaned name, then on a first name only one
    // ERP person in this campaign has. Anyone with no ERP match keeps a row.
    const erp = [...new Set([...team.map(t => t?.name), ...leads.map(l => l.assignedToName)].filter(Boolean))];
    const resolve = nameMatcher(erp);
    const person = (raw) => { const name = raw === OLD_ROW ? raw : resolve(raw); return (by[name] = by[name] || { name, leads: 0, calls: 0, connected: 0, talk: 0, hot: 0, visited: 0 }); };
    team.forEach(t => t?.name && person(t.name));
    leads.forEach(l => {
        const st = STAGE[l.stage || 'NEW'] || {};
        if (l.callCount > 0) tot.called += 1;
        if (st.hot) tot.hot += 1;
        if (VISITED.includes(l.stage)) tot.visited += 1;
        if (l.stage === 'ENROLLED' || l.admitted) tot.admitted += 1;
        if (st.open === false && l.stage !== 'ENROLLED') tot.closed += 1;
        if (l.assignedToName) person(l.assignedToName).leads += 1;
        (l.activity || []).filter(a => a.type === 'CALL' && a.direction !== 'IN').forEach(a => {
            const p = person(a.by || 'Team');
            tot.calls += 1; p.calls += 1;
            if (a.result === 'CONNECTED') { tot.connected += 1; p.connected += 1; }
            tot.talk += a.talkSeconds || 0; p.talk += a.talkSeconds || 0;
        });
        // Calls made in TeleCRM before the move (imported counts, no call records).
        const here = (l.activity || []).filter(a => a.type === 'CALL' && a.direction !== 'IN').length;
        const old = Math.max(0, (Number(l.callCount) || 0) - here);
        if (old) {
            const o = person(OLD_ROW), conn = Math.min(old, Number(l.connectedCalls) || 0), talk = Number(l.oldTalkSeconds) || 0;
            tot.calls += old; tot.connected += conn; tot.talk += talk;
            o.calls += old; o.connected += conn; o.talk += talk;
        }
        // Interested / visited go to whoever called last in the ERP, else to
        // the lead's caller now.
        const last = [...(l.activity || [])].reverse().find(a => a.type === 'CALL' && !a.old);
        const who = last?.by || l.assignedToName;
        if (who && st.hot) person(who).hot += 1;
        if (who && VISITED.includes(l.stage)) person(who).visited += 1;
    });
    return { tot, people: Object.values(by).sort((a, b) => Number(a.name === OLD_ROW) - Number(b.name === OLD_ROW) || b.calls - a.calls || b.leads - a.leads) };
};

// Old TeleCRM call history (6 Dec 2026): add each lead's past calls, stage
// changes and follow-up tasks to its activity. byLead comes from
// parseCallHistory (keyed by TeleCRM lead id or phone). Running it twice adds
// nothing new: arrayUnion skips entries that are already there.
export const importCallHistory = async (byLead, centerId, onProgress = () => {}) => {
    const all = rows(await getDocs(query(collection(db, TELE), where('centerId', '==', centerId))));
    const byId = new Map(); const byPhone = new Map();
    all.forEach(l => { if (l.telecrmId) byId.set(String(l.telecrmId), l); if (l.phone) byPhone.set(l.phone, l); });
    const jobs = []; let missing = 0;
    byLead.forEach((events, key) => {
        const lead = byId.get(key) || byPhone.get(key) || byPhone.get(events[0]?.phone);
        if (!lead) { missing += events.length; return; }
        const entries = events.map(({ atMs, phone, id, ...e }) => ({ ...e, at: Timestamp.fromMillis(atMs) }));
        jobs.push([lead.id, entries]);
    });
    let done = 0; let events = 0;
    for (let i = 0; i < jobs.length; i += 200) {
        const batch = writeBatch(db);
        jobs.slice(i, i + 200).forEach(([id, entries]) => { batch.update(doc(db, TELE, id), { activity: arrayUnion(...entries) }); events += entries.length; });
        await batch.commit();
        done += Math.min(200, jobs.length - i);
        onProgress(done, jobs.length);
    }
    return { leads: jobs.length, events, missing };
};

// Walk-in on a telecalling number (Aditya, 7 Dec 2026): the parents come to
// the centre (or meet a BDE / counsellor) before the visit was booked. The
// front desk, counsellor or BDE moves the telecalling lead straight to
// Admissions as visited, with one counsellor. All calls and remarks go along,
// and the telecaller keeps the credit (telecaller = the lead's caller).
// extra: fields for the Admissions lead, e.g. the front desk's walk-in queue
// or what a BDE wrote in the New enquiry form.
// A BDE meets students outside the centre, so their move is not written as a
// centre visit on the enquiry (Aditya, 27 Dec 2026).
export const walkInFromTele = async (tele, counsellor, user, extra = {}) => {
    if (!counsellor?.uid) throw new Error('Pick the counsellor who will meet the parents.');
    if (tele.promotedLeadId) return { id: tele.promotedLeadId, linked: true };
    const at = Timestamp.now();
    const who = user?.name || 'Team';
    const isBde = String(user?.role || '').toUpperCase() === 'BDE';
    const entry = { ...(isBde
        ? { type: 'ASSIGN', result: `Counsellor: ${counsellor.name}`, note: `BDE ${who} met them outside and moved the lead from telecalling.` }
        : { type: 'VISIT', result: 'Came to the centre (walk-in)', note: `Parents came without a booked visit. Sent to ${counsellor.name} by ${who}.` }), date: at, by: who, byId: user?.uid || 'unknown', role: user?.role || 'Staff' };
    const earlier = fromTeleActivity(tele.activity || [], (s) => STAGE[s]?.label || s);
    const stage = tele.stage === 'VISIT_AGREED' ? 'VISIT_AGREED' : 'VISIT_PENDING';
    const assign = { assignedTo: counsellor.uid, assignedByName: counsellor.name, assignedToName: counsellor.name };
    const same = await getDocs(query(collection(db, 'leads'), where('phone', '==', tele.phone), limit(1)));
    // One batch, so the enquiry and the telecalling lead change together or not at all.
    const batch = writeBatch(db);
    let leadId;
    if (!same.empty) {
        leadId = same.docs[0].id;
        batch.update(same.docs[0].ref, { teleLeadId: tele.id, teleStage: stage, lastUpdated: serverTimestamp(), ...assign, ...extra, timeline: arrayUnion(...earlier, entry) });
    } else {
        const ref = doc(collection(db, 'leads'));
        leadId = ref.id;
        batch.set(ref, {
            studentName: tele.studentName || '', phone: String(tele.phone || '').replace(/\D/g, '').slice(-10), ...(tele.parentPhone ? { parentPhone: tele.parentPhone } : {}),
            centerId: tele.centerId || '', courseInterest: tele.courseInterest || '', currentClass: tele.currentClass || '',
            school: tele.school || '', ...(tele.score ? { unsatScore: String(tele.score) } : {}), source: 'Telecalling', sourceDetails: tele.campaignName || tele.uploadName || '',
            ...(tele.campaignId ? { campaignId: tele.campaignId, campaignName: tele.campaignName || '' } : {}),
            ...(tele.city ? { city: tele.city } : {}),
            status: 'NEW', teleLeadId: tele.id, teleStage: stage,
            telecaller: tele.assignedToName || '', telecallerUid: tele.assignedTo || '',
            ...(tele.temperature ? { temperature: tele.temperature } : {}), ...(tele.stars ? { stars: tele.stars } : {}),
            ...assign, ...extra,
            timeline: [...earlier, entry],
            createdAt: serverTimestamp(), lastUpdated: serverTimestamp(),
        });
    }
    batch.update(doc(db, TELE, tele.id), {
        stage, promotedLeadId: leadId, counsellorUid: counsellor.uid, counsellorName: counsellor.name,
        activity: arrayUnion({ type: 'VISIT', role: user?.role || 'Staff', result: 'VISITED', stage, note: entry.note, at, by: who }),
    });
    await batch.commit();
    return { id: leadId };
};

// Lead status counts for the Telecalling overview, like TeleCRM's dashboard
// (Aditya, 21 Dec 2026). One count query per stage: each costs about one
// read per 1,000 leads, instead of reading every lead. Kept for 2 minutes.
const stageCountCache = new Map();
export const countLeadsByStage = async (centerId, stages, { fresh = false } = {}) => {
    const hit = stageCountCache.get(centerId);
    if (!fresh && hit && Date.now() - hit.at < TELE_LIST_TTL) return { ...hit.counts };
    const base = centerId && centerId !== 'ALL' ? [where('centerId', '==', centerId)] : mineOnly();
    const pairs = await Promise.all(stages.map(async (s) => {
        try { return [s, (await getCountFromServer(query(collection(db, TELE), ...base, where('stage', '==', s)))).data().count]; }
        catch (e) { console.warn('countLeadsByStage', s, e?.code || e); return [s, 0]; }
    }));
    const counts = Object.fromEntries(pairs);
    stageCountCache.set(centerId, { at: Date.now(), counts });
    return { ...counts };
};
