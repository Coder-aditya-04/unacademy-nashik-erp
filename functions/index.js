// Server function: the Director or a Manager manages a staff member's login
// without touching their data. The login keeps its id (uid), so every
// admission, lead, call and receipt stays with the person.
//   action 'password': set a new password (the person is signed out everywhere)
//   action 'email':    change the email they sign in with (old inbox lost)
//   action 'off':      switch the person off (profile kept, login disabled)
//   action 'on':       switch them back on
// Every change is written to staff_login_audit.
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { canManageLogin, checkPassword, checkEmail } from './policy.js';

initializeApp();
const db = getFirestore();
const auth = getAuth();

export const staffLogin = onCall({ region: 'asia-south1', maxInstances: 2 }, async (req) => {
  const callerUid = req.auth?.uid;
  if (!callerUid) throw new HttpsError('unauthenticated', 'Please sign in again.');
  const { action, uid, password, email } = req.data || {};
  if (!['password', 'email', 'off', 'on'].includes(action) || typeof uid !== 'string' || !uid) {
    throw new HttpsError('invalid-argument', 'Unknown request.');
  }

  const [callerSnap, targetSnap] = await Promise.all([
    db.doc(`users/${callerUid}`).get(),
    db.doc(`users/${uid}`).get(),
  ]);
  const caller = callerSnap.data();
  const target = targetSnap.exists ? targetSnap.data() : null;
  const denied = canManageLogin(caller, callerUid, target, uid, action);
  if (denied) throw new HttpsError('permission-denied', denied);

  let note = '';
  if (action === 'password') {
    const bad = checkPassword(password);
    if (bad) throw new HttpsError('invalid-argument', bad);
    await auth.updateUser(uid, { password });
    await auth.revokeRefreshTokens(uid);
    note = 'New password set';
  } else if (action === 'email') {
    const bad = checkEmail(email);
    if (bad) throw new HttpsError('invalid-argument', bad);
    const next = String(email).trim().toLowerCase();
    const taken = await auth.getUserByEmail(next).then(u => u.uid !== uid, () => false);
    if (taken) throw new HttpsError('already-exists', 'Another login already uses this email.');
    await auth.updateUser(uid, { email: next, emailVerified: false });
    await db.doc(`users/${uid}`).update({ email: next, emailChangedAt: FieldValue.serverTimestamp() });
    note = `Login email changed to ${next}`;
  } else {
    const off = action === 'off';
    await auth.updateUser(uid, { disabled: off });
    if (off) await auth.revokeRefreshTokens(uid);
    await db.doc(`users/${uid}`).update({
      isActive: !off,
      [off ? 'deactivatedAt' : 'reactivatedAt']: FieldValue.serverTimestamp(),
      [off ? 'deactivatedBy' : 'reactivatedBy']: caller.name || callerUid,
    });
    note = off ? 'Switched off' : 'Switched on';
  }

  await db.collection('staff_login_audit').add({
    action, uid, targetName: target.name || '', note,
    by: callerUid, byName: caller.name || '', byRole: caller.role || '',
    at: FieldValue.serverTimestamp(),
  });
  return { ok: true, note };
});
