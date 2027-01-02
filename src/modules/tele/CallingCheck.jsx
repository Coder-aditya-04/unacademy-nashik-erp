// "Is calling working?" (Aditya, 2 Jan 2027): one line per caller for today,
// so the Manager sees at once whose phone saves its calls and talk time, who
// has gone quiet, and who is on an old app. Worked out from the saved calls.
import React, { useMemo } from 'react';
import { Card, Avatar } from '../../components/j';
import { useMinute } from '../../components/j/useMinute';
import { ic } from '../../components/Ico';
import { ago } from '../j/data';
import { hms } from '../../utils/targets';
import { OFF, callTotals, callingStatus, groupByCaller } from './callTeams.js';

const BG = { ok: 'var(--okbg)', warn: 'var(--t-butter)', bad: 'var(--latebg)', none: 'var(--cream2)' };

const CallingCheck = ({ calls, people, staff, team }) => {
    const now = useMinute();
    const rows = useMemo(() => groupByCaller(calls, { people, staff, team }).filter(g => g.uid !== OFF)
        .map(g => ({ ...g, ...callTotals(g.list), st: callingStatus(g.list, now) }))
        .sort((a, b) => a.st.order - b.st.order || (a.st.last || 0) - (b.st.last || 0)), [calls, people, staff, team, now]);
    if (!rows.length) return null;
    const need = rows.filter(r => r.st.level === 'bad').length;
    return (
        <Card title="Is calling working?" sub={need ? `${need} caller${need === 1 ? "'s phone needs" : "s' phones need"} a look` : 'Today, from every saved call'}>
            <ul className="space-y-1.5">
                {rows.map(r => (
                    <li key={r.uid} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl px-3 py-2" style={{ background: 'var(--cream)' }}>
                        <Avatar name={r.name} size={30} />
                        <span className="flex-1 min-w-[150px]"><b className="block text-[13.5px]">{ic(r.name)}</b>
                            <span className="block text-[12px]" style={{ color: 'var(--muted)' }}>{ic(r.st.help)}</span></span>
                        <span className="text-[12.5px] tabular-nums" style={{ color: 'var(--sub)' }}>{ic(r.n ? `${r.n} call${r.n === 1 ? '' : 's'} · ${hms(r.talk)} · last ${ago(r.st.last)}${r.st.app ? ` · ${r.st.app === 'web' ? 'website' : `app ${r.st.app}`}` : ''}` : '')}</span>
                        <span className="text-[12px] font-bold px-2.5 py-1 rounded-full" style={{ background: BG[r.st.level], color: 'var(--ink)' }}>{ic(r.st.label)}</span>
                    </li>
                ))}
            </ul>
        </Card>
    );
};

export default CallingCheck;
