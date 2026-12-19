// Director / Manager manage a staff member's login (password, email,
// switch off/on) through the staffLogin server function. The login keeps
// its id, so all of the person's admissions and leads stay with them.
import { getFunctions, httpsCallable, connectFunctionsEmulator } from 'firebase/functions';
import { doc, updateDoc } from 'firebase/firestore';
import { app, db, USE_EMULATOR } from '../firebase';

let fns;
const call = async (data) => {
  if (!fns) {
    fns = getFunctions(app, 'asia-south1');
    if (USE_EMULATOR) connectFunctionsEmulator(fns, '127.0.0.1', 5001);
  }
  const res = await httpsCallable(fns, 'staffLogin')(data);
  return res.data;
};

// Friendly text for a failed call.
export const loginError = (e) => {
  const code = String(e?.code || '');
  if (code.endsWith('not-found') || code.endsWith('unavailable') || code.endsWith('internal')) {
    return 'Login changes are not switched on yet. Ask the developer to set them up.';
  }
  return e?.message || 'That did not work. Try again.';
};

export const setStaffPassword = (uid, password) => call({ action: 'password', uid, password });
export const setStaffEmail = (uid, email) => call({ action: 'email', uid, email });

// Switch off keeps the profile (name stays on every record). If the server
// function is not there yet, at least mark the profile off so the person
// drops out of lists and the rules treat them as signed out.
export const setStaffActive = async (uid, active) => {
  try {
    return await call({ action: active ? 'on' : 'off', uid });
  } catch (e) {
    const code = String(e?.code || '');
    if (code.endsWith('permission-denied') || code.endsWith('invalid-argument')) throw e;
    // Server function not deployed yet: Director-only direct write (rules).
    await updateDoc(doc(db, 'users', uid), { isActive: !!active });
    return { ok: true, note: active
      ? 'Switched on in the ERP. If this login was blocked before, ask the developer to unblock it (sign-in stays blocked until then).'
      : 'Switched off (login still works until the developer sets up login changes)' };
  }
};

// A readable temporary password: Kap + 4 digits + 3 letters, e.g. Kap4821mzt
export const tempPassword = () => {
  const a = 'abcdefghjkmnpqrstuvwxyz';
  const d = String(Math.floor(1000 + Math.random() * 9000));
  let s = '';
  for (let i = 0; i < 3; i++) s += a[Math.floor(Math.random() * a.length)];
  return `Kap${d}${s}`;
};
