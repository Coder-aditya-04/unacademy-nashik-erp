// Who may manage whose login. Pure functions, so they are unit tested
// (tests/unit/staffLoginPolicy.test.mjs) and shared by the server function.
//   Director: anyone except themselves (they use "forgot password").
//   Manager:  staff of their own centre, never a Director, Manager or Accounts,
//             and never switch a login off or on (Aditya, 15 Dec 2026:
//             Managers create IDs but do not remove them).
//   Everyone else: nobody.

const up = (s) => String(s || '').trim().toUpperCase();
const centreOf = (p) => up(p?.centerId || p?.CenterId || p?.CentreId);

export const isOn = (p) => !!p && p.verified !== false && p.isActive !== false;

export function canManageLogin(caller, callerUid, target, targetUid, action = '') {
  if (!isOn(caller)) return 'Your login is not active.';
  if (!target) return 'That staff member was not found.';
  if (callerUid === targetUid) return 'Use "Forgot password" for your own login.';
  const role = up(caller.role);
  const tRole = up(target.role);
  if (role === 'DIRECTOR') return null;
  if (role === 'MANAGER') {
    if (['DIRECTOR', 'MANAGER', 'ACCOUNTANT'].includes(tRole)) return 'Only the Director can change this login.';
    if (action === 'off' || action === 'on') return 'Only the Director can switch a login off or on.';
    if (!centreOf(caller) || centreOf(caller) !== centreOf(target)) return 'This person is not in your centre.';
    return null;
  }
  return 'Only the Director or a Manager can change logins.';
}

export function checkPassword(pw) {
  const s = String(pw || '');
  if (s.length < 8) return 'The password needs at least 8 characters.';
  if (s.length > 64) return 'The password is too long.';
  if (!/[A-Za-z]/.test(s) || !/[0-9]/.test(s)) return 'Use letters and numbers in the password.';
  return null;
}

export function checkEmail(email) {
  const s = String(email || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return 'That email does not look right.';
  return null;
}
