// Daily talk-time targets, the leaderboard and the in-app nudges.
// Pure helpers, unit tested in tests/unit/targets.test.mjs.
//
// Director's rule (3 Dec 2026): every telecaller and counsellor has a daily
// talk-time target (3 hours). A counsellor who counsels parents in person
// needs less phone time: each parent counselled takes some minutes off the
// target (15 min each by default, so 4 sessions leave 2 hours). The Manager
// changes these numbers in the Leaderboard settings.
//
// Per person (Manager's ask, 20 Dec 2026): the Manager can give one
// telecaller or counsellor their own daily talk time. It is kept in
// settings/targets `people: { uid: minutes }` and replaces the team value
// for that person only; anyone without one keeps the team value. A
// counsellor's parents counselled still take minutes off their own value.

export const DEFAULT_TARGETS = { telecallerMin: 180, counsellorMin: 180, sessionMin: 15 };

const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);
export const cleanTargets = (t = {}) => ({
    telecallerMin: num(t.telecallerMin, DEFAULT_TARGETS.telecallerMin),
    counsellorMin: num(t.counsellorMin, DEFAULT_TARGETS.counsellorMin),
    sessionMin: num(t.sessionMin, DEFAULT_TARGETS.sessionMin),
    people: cleanPeople(t.people),
});

// Own daily minutes per person; anything that is not a number 0-900 is dropped.
function cleanPeople(p) {
    const out = {};
    if (!p || typeof p !== 'object') return out;
    for (const [uid, v] of Object.entries(p)) {
        if (v === null || v === '' || v === undefined) continue;
        const n = Number(v);
        if (uid && Number.isFinite(n) && n >= 0 && n <= 900) out[uid] = Math.round(n);
    }
    return out;
}

export const isCaller = (role) => ['TELECALLER', 'COUNSELLOR', 'COUNSELOR', 'STAFF'].includes(String(role || '').toUpperCase());
export const isCounsellor = (role) => ['COUNSELLOR', 'COUNSELOR', 'STAFF'].includes(String(role || '').toUpperCase());

// Team daily minutes for a role.
export const teamMin = (role, targets = DEFAULT_TARGETS) => {
    const t = cleanTargets(targets);
    return isCounsellor(role) ? t.counsellorMin : t.telecallerMin;
};

// The person's own daily minutes if the Manager set one, else the team value.
export const baseMin = (role, uid, targets = DEFAULT_TARGETS) => {
    const t = cleanTargets(targets);
    return uid && Object.prototype.hasOwnProperty.call(t.people, uid) ? t.people[uid] : teamMin(role, t);
};

// Today's target in seconds for one person (uid picks their own value).
export const talkTargetSec = (role, sessions = 0, targets = DEFAULT_TARGETS, uid = null) => {
    const t = cleanTargets(targets);
    const base = baseMin(role, uid, t);
    if (!isCounsellor(role)) return base * 60;
    return Math.max(0, base - Math.max(0, sessions) * t.sessionMin) * 60;
};

// Minutes a counsellor has already earned by counselling parents, in seconds.
// They fill the ring like talk time does (Aditya, 28 Dec 2026: 2 parents were
// counselled and the percent stayed at 6%, because the minutes only made the
// target smaller). Never more than the whole target.
export const creditSec = (role, sessions = 0, targets = DEFAULT_TARGETS, uid = null) =>
    baseMin(role, uid, targets) * 60 - talkTargetSec(role, sessions, targets, uid);

export const pctOf = (done, target) => (target > 0 ? Math.min(100, Math.round((done / target) * 100)) : 100);

export const dur = (sec) => {
    const s = Math.max(0, Math.round(sec || 0));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
};

// Exact talk time, to the second: 45s, 14m 05s, 2h 05m 10s (Aditya, 2 Jan 2027).
// dur() drops the seconds, so a 50-second call read as 0m.
export const hms = (sec) => {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(s % 60).padStart(2, '0');
    return h ? `${h}h ${String(m).padStart(2, '0')}m ${x}s` : m ? `${m}m ${x}s` : `${s}s`;
};

// Talk time that counts to the target: read from the phone's call log, or
// timed by the app on the phone when the call log gave nothing.
export const countsTalk = (source) => source === 'calllog' || source === 'timer';

// The app's own timer runs from dialling to hanging up, so it includes the
// ringing. About 10 seconds come off for that. When nobody has said the call
// was answered, a minute or less could be ringing only and counts as no talk.
export const RING_SEC = 10;
export const timerTalk = (offHook, answered) => {
    const s = Math.max(0, Math.round(Number(offHook) || 0));
    return answered || s > 60 ? Math.max(0, s - RING_SEC) : 0;
};

export const ymdLocal = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// First and last day (YYYY-MM-DD) of a leaderboard period.
export const periodDays = (period, now = new Date()) => {
    const to = ymdLocal(now);
    if (period === 'WEEK') return { from: ymdLocal(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6)), to, days: 7 };
    if (period === 'MONTH') return { from: ymdLocal(new Date(now.getFullYear(), now.getMonth(), 1)), to, days: now.getDate() };
    return { from: to, to, days: 1 };
};

// Working-day share of the target that should be done by now (10 AM to 7 PM).
export const expectedShare = (now = new Date(), startH = 10, endH = 19) => {
    const h = now.getHours() + now.getMinutes() / 60;
    return Math.max(0, Math.min(1, (h - startH) / (endH - startH)));
};

/**
 * One leaderboard row per person.
 * people:     [{ uid, name, role, centerId }]
 * perf:       perf_days docs [{ uid, day, talkSeconds, calls, connected, warm, sessionsManual, reason, managerNote }]
 * walkIns:    leads with walkIn [{ walkInDay, walkIn: { status, counsellorUid } }]
 * money:      { [uid]: { collected, admissions } }  (from buildCounsellorReport)
 * days:       number of days in the period (target is per day)
 */
export const buildBoard = ({ people = [], perf = [], calls = null, walkIns = [], money = {}, targets = DEFAULT_TARGETS, days = 1, today = ymdLocal() }) => {
    const rows = new Map();
    const row = (uid, base = {}) => {
        if (!rows.has(uid)) rows.set(uid, { uid, name: base.name || 'Staff', role: base.role || '', centerId: base.centerId || '', talk: 0, estTalk: 0, calls: 0, connected: 0, warm: 0, sessions: 0, collected: 0, admissions: 0, reason: '', managerNote: '', todayTalk: 0, todaySessions: 0, todayCalls: 0, lastCallAt: 0 });
        return rows.get(uid);
    };
    for (const p of people) row(p.uid, p);
    // Per person per day: the counters each phone adds to, and the saved calls.
    // The leaderboard showed 0m for everyone (21 Dec 2026) while calls were
    // being saved, so the day takes the higher of the two: a counter write that
    // failed or an old app build no longer hides real calls.
    const day = new Map();
    const dayOf = (uid, d) => { const k = `${uid}|${d}`; if (!day.has(k)) day.set(k, { uid, day: d, talk: 0, calls: 0, connected: 0, cTalk: 0, cCalls: 0, cConnected: 0 }); return day.get(k); };
    for (const d of perf) {
        if (!d?.uid) continue;
        const r = row(d.uid, d);
        const x = dayOf(d.uid, d.day);
        x.talk += Number(d.talkSeconds) || 0; x.calls += Number(d.calls) || 0; x.connected += Number(d.connected) || 0;
        r.warm += Number(d.warm) || 0; r.sessions += Number(d.sessionsManual) || 0;
        if (d.day === today) { r.todaySessions += Number(d.sessionsManual) || 0; r.reason = d.reason || ''; r.managerNote = d.managerNote || ''; }
    }
    for (const c of calls || []) {
        if (!c?.byUid || !rows.has(c.byUid)) continue;
        const ms = Number(c.ms) || 0;
        if (!ms) continue;
        const missed = c.direction === 'IN' && c.result === 'MISSED';
        const secs = Math.max(0, Math.min(4 * 3600, Math.round(Number(c.talkSeconds) || 0)));
        const r = rows.get(c.byUid);
        const x = dayOf(c.byUid, ymdLocal(new Date(ms)));
        // Only time measured on the phone is real talk time; a laptop's timer is shown apart.
        if (countsTalk(c.talkSource)) x.cTalk += secs; else if (c.talkSource === 'estimate') r.estTalk += secs;
        if (!missed) { x.cCalls += 1; r.lastCallAt = Math.max(r.lastCallAt, ms); }
        if (secs > 0 && countsTalk(c.talkSource)) x.cConnected += 1;
    }
    for (const x of day.values()) {
        const r = rows.get(x.uid);
        const talk = Math.max(x.talk, x.cTalk), n = Math.max(x.calls, x.cCalls);
        r.talk += talk; r.calls += n; r.connected += Math.max(x.connected, x.cConnected);
        if (x.day === today) { r.todayTalk += talk; r.todayCalls += n; }
    }
    for (const l of walkIns) {
        const w = l?.walkIn;
        if (!w || w.status !== 'DONE' || !w.counsellorUid || !rows.has(w.counsellorUid)) continue;
        const r = rows.get(w.counsellorUid);
        r.sessions += 1; if (l.walkInDay === today) r.todaySessions += 1;
    }
    for (const [uid, m] of Object.entries(money)) {
        if (!rows.has(uid)) continue;
        rows.get(uid).collected += Number(m.collected) || 0; rows.get(uid).admissions += Number(m.admissions) || 0;
    }
    return [...rows.values()].map(r => {
        // A counsellor's sessions lower the target of the day they happened;
        // over a longer period the average session count is used.
        const perDaySessions = days > 1 ? r.sessions / days : r.sessions;
        const target = talkTargetSec(r.role, perDaySessions, targets, r.uid) * days;
        const todayTarget = talkTargetSec(r.role, r.todaySessions, targets, r.uid);
        const ownMin = Object.prototype.hasOwnProperty.call(cleanTargets(targets).people, r.uid);
        const base = baseMin(r.role, r.uid, targets);
        const credit = creditSec(r.role, perDaySessions, targets, r.uid) * days;
        const todayCredit = creditSec(r.role, r.todaySessions, targets, r.uid);
        return {
            ...r, baseMin: base, ownMin, target, credit, pct: pctOf(r.talk + credit, base * 60 * days),
            todayTarget, todayCredit, todayPct: pctOf(r.todayTalk + todayCredit, base * 60),
        };
    });
};

export const METRICS = {
    talk: (r) => r.talk, pct: (r) => r.pct, calls: (r) => r.calls, connected: (r) => r.connected,
    sessions: (r) => r.sessions, collected: (r) => r.collected, admissions: (r) => r.admissions, warm: (r) => r.warm,
};

// Sorted copy with rank (ties share a rank).
export const ranked = (rows, metric = 'pct') => {
    const f = METRICS[metric] || METRICS.pct;
    const list = [...rows].sort((a, b) => f(b) - f(a) || b.talk - a.talk || String(a.name).localeCompare(String(b.name)));
    let last = null, rank = 0;
    return list.map((r, i) => { const v = f(r); if (v !== last) { rank = i + 1; last = v; } return { ...r, rank }; });
};

export const average = (rows, metric) => (rows.length ? rows.reduce((s, r) => s + (METRICS[metric] || METRICS.pct)(r), 0) / rows.length : 0);

const inr = (n) => `₹${Math.round(n || 0).toLocaleString('en-IN')}`;

/**
 * In-app alerts for one person. Each has a stable id per day, so the app
 * rings the phone only once for it.
 * me:      the person's board row for today (or null)
 * team:    today's board rows of people with the same role
 * feesToday:   [{ id, studentName, balance }] my students with a fee due today
 * newLeads:    [{ id, studentName }] enquiries given to me today, not yet contacted
 * behind:      for a Manager, today's rows under target (any role)
 */
export const buildAlerts = ({ role, me = null, team = [], feesToday = [], newLeads = [], behind = [], now = new Date() }) => {
    const day = ymdLocal(now);
    const out = [];
    const h = now.getHours();
    if (me && isCaller(role) && me.todayTarget > 0) {
        const share = expectedShare(now);
        if (me.todayTalk >= me.todayTarget) {
            out.push({ id: `target-done-${day}`, emoji: '🎉', tone: 'var(--t-sage)', title: 'Talk-time target done', body: `${dur(me.todayTalk)} today. Well done!`, route: '/staff/leaderboard' });
        } else if (h >= 11 && me.todayPct < share * 80) {
            // One reminder per time slot: late morning, afternoon, evening.
            const slot = h < 14 ? 'am' : h < 17 ? 'pm' : 'eve';
            const left = me.todayTarget - me.todayTalk;
            out.push({ id: `target-behind-${day}-${slot}`, emoji: '⏱️', tone: 'var(--t-butter)', title: `${dur(left)} of talk time still to go`, body: `You are at ${me.todayPct}% of today's ${dur(me.todayTarget + (me.todayCredit || 0))}${isCounsellor(role) && me.todaySessions ? ` (${me.todaySessions} parent${me.todaySessions > 1 ? 's' : ''} counselled counted)` : ''}.`, route: role === 'TELECALLER' ? '/staff/tele/queue' : '/staff/leaderboard' });
        }
    }
    if (me && team.length > 1) {
        const metric = isCounsellor(role) ? 'collected' : 'talk';
        const list = ranked(team, metric);
        const mine = list.find(r => r.uid === me.uid);
        const top = list[0];
        if (mine && top && top.uid !== me.uid && METRICS[metric](top) > 0) {
            const what = metric === 'collected' ? `collected ${inr(top.collected)} today. You: ${inr(mine.collected)}` : `has ${dur(top.talk)} talk time today. You: ${dur(mine.talk)}`;
            out.push({ id: `rank-${day}-${top.uid}-${h < 13 ? 'am' : 'pm'}`, emoji: '🏆', tone: 'var(--t-blue)', title: `You are #${mine.rank} of ${list.length}`, body: `${top.name.split(' ')[0]} ${what}.`, route: '/staff/leaderboard' });
        }
    }
    if (feesToday.length) {
        const total = feesToday.reduce((s, f) => s + (Number(f.balance) || 0), 0);
        out.push({ id: `fees-${day}-${feesToday.length}`, emoji: '🧾', tone: 'var(--t-coral)', title: `${feesToday.length} fee${feesToday.length > 1 ? 's' : ''} due today`, body: `${inr(total)} from ${feesToday.slice(0, 2).map(f => f.studentName).join(', ')}${feesToday.length > 2 ? ` and ${feesToday.length - 2} more` : ''}. Remind the parents.`, route: '/staff/dashboard?plan=1' });
    }
    for (const l of newLeads.slice(0, 5)) {
        out.push({ id: `lead-${l.id}`, emoji: '🆕', tone: 'var(--t-lilac)', title: 'New enquiry for you', body: `${l.studentName || 'A new student'}${l.source ? ` · ${l.source}` : ''}. Call them soon.`, route: `/staff/leads/${l.id}` });
    }
    if (behind.length && h >= 16) {
        out.push({ id: `behind-${day}`, emoji: '📉', tone: 'var(--t-coral)', title: `${behind.length} behind today's target`, body: behind.slice(0, 3).map(r => `${r.name.split(' ')[0]} ${r.todayPct}%`).join(', ') + (behind.length > 3 ? '…' : ''), route: '/staff/leaderboard' });
    }
    return out;
};
