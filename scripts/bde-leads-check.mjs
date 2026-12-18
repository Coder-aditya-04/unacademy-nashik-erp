// Read-only: would the BDE screen's narrower lists (bdeId, bdeName, source
// BDE) still show every lead the old whole-list filter showed? Writes nothing.
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
const projectId = process.env.FIREBASE_PROJECT || 'unacademy-nashik-erp';
initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId } : { credential: applicationDefault(), projectId });
const db = getFirestore();
const users = (await db.collection('users').get()).docs.map(d => ({ uid: d.id, ...d.data() })).filter(u => String(u.role || '').toUpperCase() === 'BDE');
const leads = (await db.collection('leads').get()).docs.map(d => ({ id: d.id, ...d.data() }));
for (const u of users) {
  const name = String(u.name || '').trim();
  const sd = (l) => l.sourceDetails;
  const old = leads.filter(l => l.bdeId === u.uid || l.bdeName === name || (typeof sd(l) === 'string' && sd(l).includes(name)) || (typeof sd(l) === 'object' && sd(l)?.enteredBy?.includes(name)));
  const missed = old.filter(l => !(l.bdeId === u.uid || l.bdeName === name || sd(l) === name || sd(l)?.enteredBy === name));
  const byPart = { bdeId: leads.filter(l => l.bdeId === u.uid).length, bdeName: leads.filter(l => l.bdeName === name).length, sourceDetails: leads.filter(l => sd(l) === name).length, enteredBy: leads.filter(l => sd(l)?.enteredBy === name).length };
  console.log('  per list', JSON.stringify(byPart));
  console.log(`BDE ${name || u.uid}: ${old.length} leads shown; missed by the new lists (bdeId, bdeName, sourceDetails, sourceDetails.enteredBy): ${missed.length}${missed.length ? ' (' + missed.slice(0, 5).map(l => l.id + ' source=' + l.source).join(', ') + ')' : ''}`);
}
console.log(`All leads: ${leads.length}; source BDE: ${leads.filter(l => l.source === 'BDE').length}`);
