// Pure helper, unit tested in tests/unit/workTime.test.mjs.
const msOf = (v) => (v?.toMillis ? v.toMillis() : v?.seconds ? v.seconds * 1000 : typeof v === 'number' ? v : v ? new Date(v).getTime() : 0);

// Work time from the calls themselves: gaps under 15 minutes between calls
// count as working, longer gaps as a break (same idea as TeleCRM's report).
export const workTime = (calls) => {
    const t = calls.map(c => ({ at: msOf(c.startedAt) || 0, talk: c.talkSeconds || 0 })).filter(c => c.at).sort((a, b) => a.at - b.at);
    if (!t.length) return { first: null, last: null, active: 0, breaks: 0 };
    let active = 0, breaks = 0;
    for (let i = 1; i < t.length; i++) {
        const gap = t[i].at - t[i - 1].at;
        if (gap <= 15 * 60000) active += gap; else { active += t[i - 1].talk * 1000; breaks += gap - t[i - 1].talk * 1000; }
    }
    active += t[t.length - 1].talk * 1000;
    return { first: t[0].at, last: t[t.length - 1].at, active: Math.round(active / 1000), breaks: Math.round(Math.max(0, breaks) / 1000) };
};

