// Telecalling reset (Aditya, 19 Dec 2026: clear the old TeleCRM leads, then
// upload a fresh TeleCRM export).
// Without CONFIRM it only reports what is there and what would be removed.
// With CONFIRM="RESET TELE" it deletes, from the live telecalling pool:
//   - tele_leads not yet sent to the Admissions board (promotedLeadId empty),
//   - lead_uploads and tele_campaigns that have no kept lead left.
// Leads already on Admissions, the `leads` collection and the `calls` log are
// never touched. Run the backup step first (the workflow checks).
//   GOOGLE_APPLICATION_CREDENTIALS=key.json FIREBASE_PROJECT=<project> [CONFIRM="RESET TELE"] node scripts/tele-reset.mjs
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const projectId = process.env.FIREBASE_PROJECT || 'unacademy-nashik-erp';
initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId } : { credential: applicationDefault(), projectId });
const db = getFirestore();
const GO = process.env.CONFIRM === 'RESET TELE';

const ms = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : 0);
const day = (m) => (m ? new Date(m + 5.5 * 3600e3).toISOString().slice(0, 16).replace('T', ' ') : '-');

const tele = (await db.collection('tele_leads').get()).docs;
const uploads = (await db.collection('lead_uploads').get()).docs;
const camps = (await db.collection('tele_campaigns').get()).docs;
const calls = (await db.collection('calls').where('teleLeadId', '!=', null).get()).docs;

const byCentre = {};
const keep = []; const gone = [];
let calledInErp = 0;
const callsByLead = new Map();
calls.forEach(c => { const id = c.get('teleLeadId'); if (id) callsByLead.set(id, (callsByLead.get(id) || 0) + 1); });
let lastCall = 0;
calls.forEach(c => { lastCall = Math.max(lastCall, ms(c.get('startedAt'))); });
for (const d of tele) {
  const l = d.data();
  const c = l.centerId || '(none)';
  byCentre[c] ??= { total: 0, promoted: 0, erpCalled: 0, assigned: 0, archived: 0 };
  const b = byCentre[c];
  b.total += 1;
  if (l.assignedTo) b.assigned += 1;
  if (l.archived) b.archived += 1;
  if (callsByLead.has(d.id)) { b.erpCalled += 1; calledInErp += 1; }
  if (l.promotedLeadId) { b.promoted += 1; keep.push(d); } else gone.push(d);
}
console.log(`Project ${projectId}  mode: ${GO ? 'DELETE' : 'report only'}`);
console.log(`tele_leads ${tele.length}, lead_uploads ${uploads.length}, tele_campaigns ${camps.length}, calls on tele leads ${calls.length} (last ${day(lastCall)} IST)`);
console.log('\nBy centre: total | on Admissions (kept) | called from the ERP | with a caller | archived');
for (const [c, b] of Object.entries(byCentre)) console.log(`  ${c.padEnd(8)} ${b.total} | ${b.promoted} | ${b.erpCalled} | ${b.assigned} | ${b.archived}`);
console.log('\nUploads:');
for (const u of uploads.sort((a, b) => ms(a.get('createdAt')) - ms(b.get('createdAt')))) {
  const n = tele.filter(t => t.get('uploadId') === u.id).length;
  console.log(`  ${u.id}  ${day(ms(u.get('createdAt')))}  ${u.get('centerId')}  "${u.get('name')}"  by ${u.get('by')}  leads now ${n}`);
}
console.log('\nCampaigns:');
for (const c of camps) console.log(`  ${c.id}  ${c.get('centerId')}  "${c.get('name')}"  team ${(c.get('team') || []).map(t => t.name).join(', ')}  total ${c.get('total')}`);
// Recent uploads in detail: who holds the leads now (read only).
const RECENT = Date.now() - 3 * 86400e3;
for (const u of uploads.filter(x => ms(x.get('createdAt')) > RECENT)) {
  const ls = tele.filter(t => t.get('uploadId') === u.id).map(t => t.data());
  const tally = (f) => Object.entries(ls.reduce((m, l) => { const k = f(l); m[k] = (m[k] || 0) + 1; return m; }, {})).map(([k, v]) => `${k}: ${v}`).join(', ');
  console.log(`\nUpload "${u.get('name')}" (${u.get('centerId')}, ${day(ms(u.get('createdAt')))}, saved ${u.get('saved')}, matched ${u.get('matched')}, status ${u.get('status')})`);
  console.log(`  with caller: ${tally(l => l.assignedToName || (l.assignedTo ? l.assignedTo : 'WAITING (no caller)'))}`);
  console.log(`  old TeleCRM caller column: ${tally(l => l.oldOwner || '(none)')}`);
  console.log(`  campaign: ${tally(l => l.campaignName || '(no campaign)')}`);
  console.log(`  stage: ${tally(l => l.stage || 'NEW')}  archived: ${ls.filter(l => l.archived).length}  called: ${ls.filter(l => l.callCount).length}`);
}
// The Allocate screen's own query, run as the app runs it (read only).
for (const u of uploads.filter(x => ms(x.get('createdAt')) > RECENT)) {
  try {
    const q = await db.collection('tele_leads').where('assignedTo', '==', null).where('centerId', '==', u.get('centerId')).where('uploadId', '==', u.id).limit(20000).get();
    console.log(`Allocate query for "${u.get('name')}": ${q.size} waiting`);
  } catch (e) { console.log(`Allocate query for "${u.get('name')}" FAILED: ${e.message}`); }
}
try {
  const q = await db.collection('tele_leads').where('assignedTo', '==', null).where('centerId', '==', 'UN_COLLEGE').limit(20000).get();
  console.log(`Allocate query, all College Road unallocated: ${q.size}`);
} catch (e) { console.log(`All-unallocated query FAILED: ${e.message}`); }
const bosses = (await db.collection('users').where('role', 'in', ['DIRECTOR', 'Director', 'MANAGER', 'Manager']).get()).docs;
bosses.forEach(b => console.log(`  boss: ${b.get('name')} | ${b.get('role')} | ${b.get('centerId')} | verified ${b.get('verified')}`));
// Compare the live Firestore rules with the repo copy (read only).
try {
  const { readFileSync } = await import('node:fs');
  const tok = (await applicationDefault().getAccessToken()).access_token;
  const H = { Authorization: `Bearer ${tok}` };
  const rel = await (await fetch(`https://firebaserules.googleapis.com/v1/projects/${projectId}/releases/cloud.firestore`, { headers: H })).json();
  const rs = await (await fetch(`https://firebaserules.googleapis.com/v1/${rel.rulesetName}`, { headers: H })).json();
  const live = rs.source.files.map(f => f.content).join('\n');
  const repo = readFileSync('firestore.rules', 'utf8');
  console.log(`Live rules: ${rel.rulesetName} updated ${rel.updateTime}; same as repo: ${live.trim() === repo.trim()}`);
  if (live.trim() !== repo.trim()) {
    const a = live.split('\n'); const b = new Set(repo.split('\n'));
    a.forEach((l, i) => { if (!b.has(l)) console.log(`  live-only line ${i + 1}: ${l}`); });
    const la = new Set(a); repo.split('\n').forEach((l, i) => { if (!la.has(l)) console.log(`  repo-only line ${i + 1}: ${l}`); });
  }
} catch (e) { console.log(`Rules check FAILED: ${e.message}`); }
const noUpload = tele.filter(t => !t.get('uploadId')).length;
console.log(`\nLeads with no upload (added one by one): ${noUpload}`);
console.log(`\nWould delete ${gone.length} telecalling leads; keep ${keep.length} already on Admissions. ${calledInErp} leads had calls logged from the ERP (their call log stays in "calls").`);

if (!GO) { console.log('\nNothing changed. Set CONFIRM="RESET TELE" to delete.'); process.exit(0); }

for (let i = 0; i < gone.length; i += 400) {
  const b = db.batch();
  gone.slice(i, i + 400).forEach(d => b.delete(d.ref));
  await b.commit();
  console.log(`deleted ${Math.min(i + 400, gone.length)} / ${gone.length}`);
}
const keptUploads = new Set(keep.map(d => d.get('uploadId')).filter(Boolean));
const keptCamps = new Set(keep.map(d => d.get('campaignId')).filter(Boolean));
let du = 0; let dc = 0;
for (const u of uploads) {
  if (keptUploads.has(u.id)) await u.ref.update({ status: 'UNDONE', saved: keep.filter(d => d.get('uploadId') === u.id).length });
  else { await u.ref.delete(); du += 1; }
}
for (const c of camps) {
  if (keptCamps.has(c.id)) await c.ref.update({ status: 'DONE', total: keep.filter(d => d.get('campaignId') === c.id).length });
  else { await c.ref.delete(); dc += 1; }
}
console.log(`Done. Deleted ${gone.length} leads, ${du} uploads, ${dc} campaigns. Kept ${keep.length} leads on Admissions.`);
