// Team & logins: manage one person's login without touching their data.
// New password, new login email (when the old inbox is lost), switch off/on.
// The login keeps its id, so admissions, leads and receipts stay with them.
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { openLeadsOf } from '../../services/userService';
import { X } from 'lucide-react';
import { Layer } from '../../components/j';
import { Ico, ic } from '../../components/Ico';
import { setStaffPassword, setStaffEmail, setStaffActive, tempPassword, loginError } from '../../services/staffLoginService';

const label = 'block text-[12px] font-bold mb-1.5';

export default function LoginSheet({ member, onClose, canSwitch = true }) {
  const [pw, setPw] = useState(() => tempPassword());
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null); // { ok, text }
  const [held, setHeld] = useState(null); // open leads found when switching off
  const off = member.isActive === false;

  const navigate = useNavigate();
  // Open leads first (Aditya, 15 Dec 2026): send the boss to that person's
  // list to move them, so no parent sits in a queue nobody works.
  const switchOff = async () => {
    let open = { total: 0 };
    try { open = await openLeadsOf(member.uid); } catch (e) { console.error('open leads', e); }
    if (open.total > 0) {
      // Nothing is switched off yet: say so in the sheet. The old pop-up only
      // offered to open the leads, and people took "OK" as done (22 Dec 2026).
      setMsg(null);
      setHeld(open);
      return;
    }
    if (window.confirm(`Switch off ${member.name}? They will not be able to sign in.`)) run('act', () => setStaffActive(member.uid, false));
  };
  const openHeld = () => {
    onClose?.();
    navigate(held.admissions ? '/staff/leads' : '/staff/tele', { state: { filterCounsellorId: member.uid } });
  };
  const run = async (key, fn) => {
    setBusy(key); setMsg(null);
    try {
      const r = await fn();
      setMsg({ ok: true, text: r?.note || 'Done.' });
    } catch (e) {
      setMsg({ ok: false, text: loginError(e) });
    }
    setBusy('');
  };

  const copy = (t) => { try { navigator.clipboard?.writeText(t); } catch { /* not allowed here */ } };

  return (
    <Layer>
      <div className="fixed inset-0 flex items-center justify-center z-[80] p-4" style={{ background: 'rgba(20,28,22,.42)', backdropFilter: 'blur(4px)' }} onClick={e => { if (e.target === e.currentTarget) onClose(); }} role="dialog" aria-modal="true" aria-label={`Login of ${member.name}`}>
        <div className="w-full max-w-md overflow-hidden" style={{ background: 'var(--panel, #fff)', borderRadius: 24, boxShadow: '0 24px 60px rgba(29,42,34,.18)' }}>
          <div className="px-6 pt-6 pb-1 flex justify-between items-start gap-3">
            <div>
              <h3 className="font-extrabold text-[20px]" style={{ letterSpacing: '-.02em' }}>{ic(member.name)}</h3>
              <p className="text-[13px] mt-0.5" style={{ color: 'var(--muted)' }}>Signs in with {ic(member.email || 'no email')}. Their admissions and leads stay the same whatever you change here.</p>
            </div>
            <button type="button" aria-label="Close" className="w-9 h-9 rounded-full grid place-items-center shrink-0" style={{ background: 'var(--cream)' }} onClick={onClose}><X className="w-4 h-4" /></button>
          </div>

          <div className="px-6 pt-4 pb-6 space-y-5">
            <section>
              <label className={label} style={{ color: 'var(--muted)' }} htmlFor="ls-pw">New password</label>
              <div className="flex gap-2">
                <input id="ls-pw" className="jb-input flex-1" value={pw} onChange={e => setPw(e.target.value)} autoComplete="new-password" />
                <button type="button" className="jb-act !py-1.5" onClick={() => setPw(tempPassword())} aria-label="Make another password"><Ico e="🔄" /></button>
              </div>
              <p className="text-[12px] mt-1.5" style={{ color: 'var(--muted)' }}>Give it to them in person or on WhatsApp. They are signed out on every phone and sign in again with it.</p>
              <button type="button" disabled={!!busy} className="jb-act jb-act-ink mt-2" onClick={() => run('pw', async () => { const r = await setStaffPassword(member.uid, pw); copy(pw); return { note: `${r.note}. Password copied: ${pw}` }; })}>
                {busy === 'pw' ? 'Saving…' : 'Set this password'}
              </button>
            </section>

            <section>
              <label className={label} style={{ color: 'var(--muted)' }} htmlFor="ls-email">New login email (only if they lost the old one)</label>
              <input id="ls-email" type="email" className="jb-input w-full" placeholder="name@gmail.com" value={email} onChange={e => setEmail(e.target.value)} />
              <button type="button" disabled={!!busy || !email} className="jb-act mt-2" onClick={() => run('email', () => setStaffEmail(member.uid, email))}>
                {busy === 'email' ? 'Saving…' : 'Change login email'}
              </button>
            </section>

            {!canSwitch ? (
            <section className="pt-4" style={{ borderTop: '1px solid var(--track)' }}>
              <p className="text-[12.5px]" style={{ color: 'var(--muted)' }}>
                {off ? 'This person is switched off and cannot sign in.' : 'Has this person left? Ask the Director to switch the login off.'}
              </p>
            </section>
            ) : (
            <section className="pt-4" style={{ borderTop: '1px solid var(--track)' }}>
              <p className="text-[12.5px] mb-2" style={{ color: 'var(--muted)' }}>
                {off ? 'This person is switched off and cannot sign in.' : 'Left the institute? Switch them off. Their name stays on every admission and receipt.'}
              </p>
              <button type="button" disabled={!!busy} className="jb-act" style={{ background: off ? 'var(--t-sage)' : 'var(--t-coral)' }}
                onClick={() => (off ? run('act', () => setStaffActive(member.uid, true)) : switchOff())}>
                {busy === 'act' ? 'Saving…' : off ? 'Switch back on' : 'Switch off'}
              </button>
              {held && !off && (
                <div role="alert" className="mt-3 rounded-2xl p-3.5" style={{ background: 'var(--t-butter)' }}>
                  <b className="block text-[13.5px]">Not switched off yet</b>
                  <p className="text-[13px] mt-1">{member.name} still has {[held.admissions && `${held.admissions} open enquiries in Admissions`, held.telecalling && `${held.telecalling} telecalling leads`].filter(Boolean).join(' and ')}. Move them to another person first, so no parent is missed.</p>
                  <div className="flex flex-wrap gap-2 mt-2.5">
                    <button type="button" className="jb-act jb-act-ink !py-1.5" onClick={openHeld}>Move the leads</button>
                    <button type="button" disabled={!!busy} className="jb-act jb-act-line !py-1.5" onClick={() => { setHeld(null); run('act', () => setStaffActive(member.uid, false)); }}>Switch off anyway</button>
                  </div>
                </div>
              )}
            </section>
            )}

            {msg && <p role="status" className="text-[13px] font-semibold px-3 py-2 rounded-xl" style={{ background: msg.ok ? 'var(--t-sage)' : 'var(--t-coral)' }}>{msg.text}</p>}
          </div>
        </div>
      </div>
    </Layer>
  );
}
