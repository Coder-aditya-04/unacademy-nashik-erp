// Scholarship by test score (Aditya, 7 Dec 2026): the counsellor types the
// student's UNSAT or IST score and the scale gives the discount on tuition.
// The topper band is 65% (the most a counsellor can give without the
// Director). Manager or Director edit the bands; stored in settings/score_scale.

export const TESTS = [{ id: 'UNSAT', label: 'UNSAT' }, { id: 'IST', label: 'IST' }];

// Starting bands until the Manager sets the real ones: score from `min` up gets `pct`.
export const DEFAULT_SCALE = {
    UNSAT: { outOf: 200, bands: [{ min: 180, pct: 65 }, { min: 160, pct: 50 }, { min: 140, pct: 40 }, { min: 120, pct: 30 }, { min: 100, pct: 20 }, { min: 80, pct: 10 }] },
    IST: { outOf: 200, bands: [{ min: 180, pct: 65 }, { min: 160, pct: 50 }, { min: 140, pct: 40 }, { min: 120, pct: 30 }, { min: 100, pct: 20 }, { min: 80, pct: 10 }] },
};

export const cleanScale = (s) => {
    const out = {};
    TESTS.forEach(({ id }) => {
        const t = s?.[id] || DEFAULT_SCALE[id];
        const bands = (Array.isArray(t.bands) ? t.bands : [])
            .map(b => ({ min: Math.max(0, Number(b.min) || 0), pct: Math.min(100, Math.max(0, Number(b.pct) || 0)) }))
            .filter(b => b.pct > 0).sort((a, b) => b.min - a.min);
        out[id] = { outOf: Math.max(1, Number(t.outOf) || 200), bands };
    });
    return out;
};

// The band a score falls in, or null when it is below every band.
export const bandFor = (scale, test, score) => {
    const n = Number(score);
    if (!Number.isFinite(n) || String(score).trim() === '') return null;
    return (scale?.[test]?.bands || []).find(b => n >= b.min) || null;
};

