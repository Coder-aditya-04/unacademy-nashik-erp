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
