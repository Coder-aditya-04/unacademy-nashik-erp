// Calling queue order (pure, unit tested in tests/unit/queueOrder.test.mjs).
//
// Aditya, 21 Dec 2026: counsellors said that after every call the next lead
// was a follow-up, so they never reached fresh leads. Cause: every call-back
// that was due (including the big overdue backlog that came over from
// TeleCRM) sat in front of every new lead, so new leads only showed once all
// call-backs were done.
//
// Order now:
// 1. Call-backs booked for a time today that has come (a promise to the parent).
// 2. Fresh (never-called) leads and other due call-backs, taken in turns:
//    one fresh, one call-back. The turn carries over between calls: after a
//    fresh lead the next one is a call-back, after a call-back a fresh lead.
// 3. Leads already called that have no call-back date, oldest call first.
// A lead called in the last hour with a call-back for "today" (no time)
// waits that hour, so it does not jump straight back to the top.
import { matches, scoreOf, EMPTY, activeCount } from './leadFilters.js';

const msOf = (v) => (v?.toMillis ? v.toMillis() : v?.seconds ? v.seconds * 1000 : typeof v === 'number' ? v : v ? new Date(v).getTime() || 0 : 0);
const ymd = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const startOfDay = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
const REST_MS = 60 * 60 * 1000;

// Take from a and b in turns, starting with `first` ('FRESH' or 'DUE').
const turns = (fresh, due, first) => {
    const out = []; let i = 0, j = 0, f = first !== 'DUE';
    while (i < fresh.length || j < due.length) {
        if (f ? i < fresh.length : j >= due.length) out.push(fresh[i++]); else out.push(due[j++]);
        f = !f;
    }
    return out;
};

// isOpen(stage) -> false for closed stages (Lost, Not interested, Enrolled...).
// lastKind: what the caller just called ('FRESH' | 'DUE' | null).
export const orderQueue = (leads, now, isOpen = () => true, lastKind = null) => {
    const today = ymd(now);
    const nowKey = `${today} ${new Date(now).toTimeString().slice(0, 5)}`;
    const open = (leads || []).filter(l => isOpen(l.stage || 'NEW'));
    const timed = (l) => String(l.nextFollowUp).length > 10;
    const due = (l) => {
        if (!l.nextFollowUp) return false;
        const f = String(l.nextFollowUp);
        if (timed(l)) return f <= nowKey;
        if (f > today) return false;
        // "Call back today" saved a moment ago: give it an hour.
        return !(f === today && now - msOf(l.lastCallAt) < REST_MS);
    };
    const calledToday = (l) => msOf(l.lastCallAt) >= startOfDay(now);
    const byFollow = (x, y) => String(x.nextFollowUp).localeCompare(String(y.nextFollowUp));
    const isDue = open.filter(due);
    const onTime = isDue.filter(l => timed(l) && String(l.nextFollowUp).slice(0, 10) === today).sort(byFollow);
    const onTimeIds = new Set(onTime.map(l => l.id));
    const otherDue = isDue.filter(l => !onTimeIds.has(l.id)).sort(byFollow);
    const fresh = open.filter(l => !due(l) && !Number(l.callCount || 0))
        .sort((x, y) => msOf(x.createdAt) - msOf(y.createdAt));
    const recall = open.filter(l => !due(l) && Number(l.callCount || 0) && !calledToday(l) && !l.nextFollowUp)
        .sort((x, y) => msOf(x.lastCallAt) - msOf(y.lastCallAt));
    const later = open.filter(l => !due(l) && Number(l.callCount || 0) && (calledToday(l) || l.nextFollowUp));
    const first = lastKind === 'FRESH' && otherDue.length ? 'DUE' : 'FRESH';
    const queue = [...onTime, ...turns(fresh, otherDue, first), ...recall];
    const kind = {};
    isDue.forEach(l => { kind[l.id] = 'DUE'; });
    fresh.forEach(l => { kind[l.id] = 'FRESH'; });
    recall.forEach(l => { kind[l.id] = 'RECALL'; });
    return { queue, due: isDue.length, fresh: fresh.length, later, kind, dueIds: new Set(isDue.map(l => l.id)) };
};

// The queue narrowed to what the caller chose (Aditya, 26 Dec 2026: with
// "Interested" chosen, the second call was a lead of another stage).
// A stage or a My leads filter lists EVERY open lead that fits, not only the
// ones due now: due leads first, then later call-backs (soonest first), and
// leads already called today last (doneIds). Without them the queue is as is.
export const narrowQueue = (q, { part = 'ALL', stage = '', fx = null, byScore = false } = {}, now = Date.now(), isOpen = () => true) => {
    const filters = fx && activeCount(fx) > 0 ? fx : null;
    const stageOf = (l) => l.stage || 'NEW';
    const openStage = (s) => isOpen(s || 'NEW');
    let list = q.queue;
    const doneIds = new Set();
    if (stage || filters) {
        const day = startOfDay(now);
        const done = q.later.filter(l => msOf(l.lastCallAt) >= day).sort((x, y) => msOf(x.lastCallAt) - msOf(y.lastCallAt));
        done.forEach(l => doneIds.add(l.id));
        const waiting = q.later.filter(l => !doneIds.has(l.id)).sort((x, y) => String(x.nextFollowUp).localeCompare(String(y.nextFollowUp)));
        list = [...list, ...waiting, ...done];
    }
    list = list.filter(l => (part === 'ALL'
        || (part === 'NEW' && !Number(l.callCount || 0))
        || (part === 'DUE' && q.dueIds.has(l.id))
        || (part === 'STALE' && matches(l, { ...EMPTY, lastCall: 'NOT3' }, now, openStage)))
        && (!stage || stageOf(l) === stage)
        && (!filters || matches(l, filters, now, openStage)));
    if (byScore) list = list.slice().sort((a, b) => (doneIds.has(a.id) - doneIds.has(b.id)) || (scoreOf(b) ?? -1) - (scoreOf(a) ?? -1));
    return { ...q, queue: list, doneIds };
};

// The lead to call after `id` in a narrowed list: the one below it, else back
// to the top for skipped ones. Never one already called today; null when done.
export const nextInList = (list, id, doneIds = new Set()) => {
    const i = list.findIndex(l => l.id === id);
    return [...list.slice(i + 1), ...list.slice(0, Math.max(0, i))].find(l => l.id !== id && !doneIds.has(l.id)) || null;
};
