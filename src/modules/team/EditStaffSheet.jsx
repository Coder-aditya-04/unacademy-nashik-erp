// Team & logins > Edit (Aditya, 19 Dec 2026): fix a staff member's name,
// role or centre. The login (uid) stays the same, so their admissions,
// leads and receipts stay with them.
// Director: name, role (any but Director) and centre.
// Manager: name and role of their own centre's staff, among the centre
// roles only (the rules enforce the same).
import React, { useState } from 'react';
import { X } from 'lucide-react';
import { Layer } from '../../components/j';
import { ic } from '../../components/Ico';
import { updateStaffProfile } from '../../services/userService';

const label = 'block text-[12px] font-bold mb-1.5';

const CENTRE_ROLES = [
  ['COUNSELOR', 'Counsellor'],
  ['TELECALLER', 'Telecaller'],
  ['FRONT_DESK', 'Front desk'],
  ['BDE', 'BDE'],
  ['RECOVERY', 'Recovery'],
  ['INVENTORY', 'Inventory'],
  ['STAFF', 'Staff (old role)'],
];
const OWNER_ROLES = [['MANAGER', 'Manager'], ['ACCOUNTANT', 'Accountant']];
const CENTRES = [['UN_COLLEGE', 'College Road'], ['UN_NASHIK_RD', 'Nashik Road'], ['', 'No centre (all centres)']];

const norm = (r) => {
  const u = String(r || '').trim().toUpperCase();
  return u === 'COUNSELLOR' ? 'COUNSELOR' : u;
};

export default function EditStaffSheet({ member, isManager, editorUid, onClose }) {
  const startRole = norm(member.role);
  const startCentre = String(member.centerId || '').trim().toUpperCase();
  const [name, setName] = useState(member.name || '');
  const [role, setRole] = useState(startRole);
  const [centre, setCentre] = useState(startCentre);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const roles = isManager ? CENTRE_ROLES : [...CENTRE_ROLES, ...OWNER_ROLES];
  // Keep an unusual current role selectable, so opening Edit never changes it by itself.
  const roleList = roles.some(([v]) => v === role) ? roles : [[role, ic(role.replace(/_/g, ' ').toLowerCase())], ...roles];
  const centreList = CENTRES.some(([v]) => v === centre) ? CENTRES : [[centre, centre], ...CENTRES];

  const save = async (e) => {
    e.preventDefault();
    const changes = {};
    if (name.trim().replace(/\s+/g, ' ') !== String(member.name || '').trim()) changes.name = name;
    if (role !== startRole) changes.role = role;
    if (!isManager && centre !== startCentre) changes.centerId = centre;
    if (!Object.keys(changes).length) { onClose(); return; }
    if (changes.role && !window.confirm(`Change ${member.name}'s role to ${roleList.find(([v]) => v === role)?.[1] || role}? Their menus change the next time they open the ERP.`)) return;
    setBusy(true); setMsg(null);
    try {
      await updateStaffProfile(member.uid, changes, editorUid);
      onClose();
    } catch (err) {
      console.error('edit staff', err);
      setMsg(err?.code === 'permission-denied' ? 'You are not allowed to make this change.' : (err?.message || 'Could not save. Try again.'));
    }
    setBusy(false);
  };

  return (
    <Layer>
      <div className="fixed inset-0 flex items-center justify-center z-[80] p-4" style={{ background: 'rgba(20,28,22,.42)', backdropFilter: 'blur(4px)' }} onClick={e => { if (e.target === e.currentTarget) onClose(); }} role="dialog" aria-modal="true" aria-label={`Edit ${member.name}`}>
        <div className="w-full max-w-md overflow-hidden" style={{ background: 'var(--panel, #fff)', borderRadius: 24, boxShadow: '0 24px 60px rgba(29,42,34,.18)' }}>
          <div className="px-6 pt-6 pb-1 flex justify-between items-start gap-3">
            <div>
              <h3 className="font-extrabold text-[20px]" style={{ letterSpacing: '-.02em' }}>Edit {ic(member.name)}</h3>
              <p className="text-[13px] mt-0.5" style={{ color: 'var(--muted)' }}>Their login stays the same. Admissions, leads and old receipts stay with them.</p>
            </div>
            <button type="button" aria-label="Close" className="w-9 h-9 rounded-full grid place-items-center shrink-0" style={{ background: 'var(--cream)' }} onClick={onClose}><X className="w-4 h-4" /></button>
          </div>
          <form onSubmit={save} className="px-6 pt-4 pb-6 space-y-3.5">
            <div>
              <label className={label} style={{ color: 'var(--muted)' }} htmlFor="es-name">Name</label>
              <input id="es-name" required className="jb-input w-full" value={name} onChange={e => setName(e.target.value)} />
            </div>
            <div>
              <label className={label} style={{ color: 'var(--muted)' }} htmlFor="es-role">Role</label>
              <select id="es-role" className="jb-input w-full" value={role} onChange={e => setRole(e.target.value)}>
                {roleList.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            <div>
              <label className={label} style={{ color: 'var(--muted)' }} htmlFor="es-centre">Centre</label>
              <select id="es-centre" className="jb-input w-full" value={centre} onChange={e => setCentre(e.target.value)} disabled={isManager}>
                {centreList.map(([v, l]) => <option key={v || 'none'} value={v}>{l}</option>)}
              </select>
              {isManager && <p className="text-[12px] mt-1.5" style={{ color: 'var(--muted)' }}>Only the Director can move someone to another centre.</p>}
            </div>
            {msg && <p role="status" className="text-[13px] font-semibold px-3 py-2 rounded-xl" style={{ background: 'var(--t-coral)' }}>{msg}</p>}
            <button type="submit" disabled={busy} className="jb-act jb-act-ink w-full justify-center !py-3 mt-1 disabled:opacity-60">{busy ? 'Saving…' : 'Save changes'}</button>
          </form>
        </div>
      </div>
    </Layer>
  );
}
