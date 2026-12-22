// The time, moving once a minute. Pages that add up every student used
// Date.now() on each draw, so every tap redid all the sums (22 Dec 2026).
import { useEffect, useState } from 'react';

export const useMinute = () => {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(t); }, []);
    return now;
};

// Start of today; changes at midnight while the page stays open.
export const useToday = () => new Date(useMinute()).setHours(0, 0, 0, 0);
