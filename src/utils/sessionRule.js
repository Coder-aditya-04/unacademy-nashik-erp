// What to do with what Firestore says about this browser's sign-in record
// (users/{uid}/sessions/{id}). Staff were being signed out for no reason
// (Aditya, 23 Dec 2026) because ANY "record not found" counted as a remote
// logout: weak internet, a record that never got saved, or a tab still
// holding an older id. Only a record the server had, and no longer has,
// means someone pressed "Log out" for this device in My profile.
//
// exists / fromCache / pending: the snapshot and its metadata.
// confirmed: the server has shown us this record before.
// watchedId: the id being watched; currentId: the id this browser uses now.
export const sessionAction = ({ exists, fromCache, pending, confirmed, watchedId, currentId }) => {
    if (exists) return !fromCache && !pending ? 'confirm' : 'wait';
    if (fromCache) return 'wait'; // no answer from the server yet
    if (currentId && currentId !== watchedId) return 'rewatch'; // signed in again in another tab
    return confirmed ? 'logout' : 'register';
};
