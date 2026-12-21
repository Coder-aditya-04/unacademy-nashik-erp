import { centreIds } from './scope';
import { syncTeleStage } from './teleService';
import { db } from '../firebase';
import { collection, addDoc, serverTimestamp, query, where, getDocs, doc, updateDoc, arrayUnion, Timestamp, getDoc, deleteDoc, limit } from 'firebase/firestore';
import { diffChanges } from '../utils/timeline';
import { isCounsellor, ymdLocal } from '../utils/targets';
import { addSession } from './perfService';
import { phoneVariants, describeMatches } from '../utils/dupInfo';
import { isClosedStatus, closeLabel } from '../utils/leadOptions';
import { STAGE as TELE_STAGE } from '../modules/tele/constants';


const LEADS_COLLECTION = "leads";

// 1. ADD NEW LEAD (Manual Entry)
import { getCachedAdmissions, subscribeLeads, shareLive } from './cacheService';

export const createLead = async (leadData, createdBy) => {
    forgetStaffLeads();
    try {
        // Standardize phone before creating
        const cleanPhone = String(leadData.phone || "").replace(/\D/g, '').slice(-10);
        
        // Strict duplicate check to ensure leads are unique/unicorn
        const phoneCheck = await checkLeadExists(cleanPhone, 'PHONE');
        if (phoneCheck.exists) {
            return { success: false, error: `Phone number already exists under student ${phoneCheck.lead.studentName || 'Unknown'} (assigned to ${phoneCheck.lead.assignedByName || 'Unassigned'}).` };
        }
        
        const docRef = await addDoc(collection(db, LEADS_COLLECTION), {
            // Basic Info
            studentName: String(leadData.studentName || "").trim(),
            aadhar: leadData.aadhar || "", // NEW: Save Aadhar Number
            phone: cleanPhone,
            parentPhone: leadData.parentPhone || "",
            courseInterest: leadData.course,

            // New Fields (Added for completeness)
            board: leadData.board || "",
            currentStandard: leadData.currentStandard || "",
            address: leadData.address || "",
            city: (leadData.city || "").trim(),
            remarks: leadData.remarks || "",

            // System Data
            status: "NEW", // Default status
            source: leadData.source || "MANUAL_ENTRY", // Use passed source or default
            sourceDetails: leadData.sourceDetails || leadData.location || "", // Save location/details
            centerId: createdBy.centerId || "UN_COLLEGE", // Assigned to the creator's center

            // BDE Attribution (Optional)
            bdeId: leadData.bdeId || "",
            bdeName: leadData.bdeName || "",

            // Assignment
            // AUTO-ASSIGN Logic: If "assignedTo" is not provided, assign it to the CREATOR (Self-Assign)
            // This ensures Directors/Managers see their own leads in "My Dashboard"
            assignedTo: leadData.assignedTo || createdBy.uid,
            assignedByName: leadData.assignedByName || createdBy.name || "",
            assignedToName: leadData.assignedByName || createdBy.name || "",

            // Timeline (The History Log)
            timeline: [
                {
                    type: "CREATED",
                    message: `Lead created by ${createdBy?.name || "System"}`,
                    date: new Date(),
                    by: createdBy?.name || "System"
                }
            ],

            // Extra fields some screens add (front desk: walk-in queue, parent name, hostel).
            ...(leadData.extra || {}),

            createdAt: serverTimestamp(),
            lastUpdated: serverTimestamp()
        });


        return { success: true, id: docRef.id };
    } catch (error) {
        console.error("Error creating lead:", error);
        return { success: false, error: error.message };
    }
};

// 1.5 CHECK DUPLICATE LEAD
// Strict duplicate check (Aditya, 21 Nov 2026): a number may already be an
// enquiry (student or parent phone), an admission, or a telecalling lead
// that has not visited yet. Small lookups (limit 5) are allowed across
// centres by the rules. Each part fails quietly, so one refusal never hides
// the others. Returns { lead, adm, tele } (each null when not found).
const DEAD_ADMISSION = ['REFUNDED', 'CANCELLED', 'REJECTED'];
// Searches every year (the duplicate check is not limited by the header
// year). Numbers saved as +91…, 91… or 0… are found too. Returns
// { lead, adm, tele } (first hit, null when none) and every hit in
// { leads, adms, teles } for the "already in the system" card.
export const findPhoneEverywhere = async (value) => {
    const vs = phoneVariants(value);
    if (!vs.length) return { lead: null, adm: null, tele: null, leads: [], adms: [], teles: [] };
    const rows = (q) => getDocs(q).then(s => s.docs.map(d => ({ id: d.id, ...d.data() }))).catch(() => []);
    const leads = collection(db, LEADS_COLLECTION);
    const tele = collection(db, 'tele_leads');
    const adm = collection(db, 'admissions');
    const [a, b, c, c2, d, e] = await Promise.all([
        rows(query(leads, where('phone', 'in', vs), limit(5))),
        rows(query(leads, where('parentPhone', 'in', vs), limit(5))),
        rows(query(adm, where('phone', 'in', vs), limit(5))),
        rows(query(adm, where('parentPhone', 'in', vs), limit(5))),
        rows(query(tele, where('phone', 'in', vs), limit(5))),
        rows(query(tele, where('parentPhone', 'in', vs), limit(5))),
    ]);
    const uniq = (list) => [...new Map(list.map(x => [x.id, x])).values()];
    const allLeads = uniq([...a, ...b]);
    const adms = uniq([...c, ...c2]).filter(x => !DEAD_ADMISSION.includes(String(x.status || '').toUpperCase()));
    const teles = uniq([...d, ...e]);
    return {
        lead: allLeads[0] || null,
        adm: adms[0] || null,
        // A telecalling lead that already moved to Admissions shows up as its enquiry.
        tele: teles.find(x => !x.promotedLeadId) || null,
        leads: allLeads, adms, teles,
    };
};

// Every earlier record of a number, ready to show (see utils/dupInfo.js).
export const describePhone = async (value) => {
    const hit = await findPhoneEverywhere(value);
    return { ...hit, list: describeMatches(hit, { isClosed: isClosedStatus, closeLabel, teleStageLabel: (s) => TELE_STAGE[s]?.label }) };
};

export const checkLeadExists = async (value, type = 'PHONE') => {
    try {
        if (!value) return { exists: false };

        let field = 'studentName';
        let queryValue = value;

        if (type === 'PHONE') {
            const strVal = String(value).replace(/\D/g, '');
            if (strVal.length < 10) return { exists: false };
            queryValue = strVal.slice(-10);
            field = 'phone';
        } else {
            queryValue = String(value).trim();
        }

        if (type === 'PHONE') {
            const hit = await findPhoneEverywhere(queryValue);
            const t = hit.tele;
            const found = hit.lead
                || (hit.adm && { ...hit.adm, id: hit.adm.leadId || hit.adm.id, assignedByName: hit.adm.counsellorName, source: 'Admission' })
                || (t && { ...t, assignedByName: t.assignedToName ? `${t.assignedToName} (telecalling)` : 'Telecalling', source: t.campaignName || t.uploadName || 'Telecalling', tele: true });
            return found ? { exists: true, lead: found } : { exists: false };
        }

        const q = query(collection(db, LEADS_COLLECTION), where(field, "==", queryValue), limit(5));

        const snapshot = await getDocs(q);
        if (!snapshot.empty) {
            const data = snapshot.docs[0].data();
            return { exists: true, lead: { id: snapshot.docs[0].id, ...data } };
        }
        return { exists: false };
    } catch (error) {
        console.error("Error checking duplicate:", error);
        return { exists: false, error };
    }
};

// 2. GET LEADS (Filtered by Role) - OPTIMIZED WITH LIMITS
export const fetchLeads = async (userProfile) => {
    try {
        if (!userProfile) return []; // Safety check

        const leadsRef = collection(db, LEADS_COLLECTION);
        let docs = [];

        // LIMIT FETCH TO LATEST 5000 to prevent performance issues (Increased from 500 due to Director Missing Data)
        // In a real app, we would use pagination (startAfter)
        const FETCH_LIMIT = 5000;

        if (userProfile.role?.toUpperCase() === 'DIRECTOR') {
            // Director sees ALL leads (Limited to latest)
            const q = query(leadsRef, limit(FETCH_LIMIT));
            const snapshot = await getDocs(q);
            docs = snapshot.docs;

        } else if (userProfile.role?.toUpperCase() === 'MANAGER') {
            // Manager: Can see ALL leads for their center
            const managerCenterId = (userProfile.centerId || "").trim().toUpperCase();
            if (managerCenterId) {
                const q = query(leadsRef, where("centerId", "in", centreIds(String(managerCenterId).toUpperCase())));
                const snapshot = await getDocs(q);
                docs = snapshot.docs;
            } else {
                console.error("Manager has no center assigned.");
                return [];
            }

        } else {
            // Staff sees ONLY leads assigned to them
            const queries = [];


            // Helper to safely execute queries without breaking Promise.all
            const safeGetDocs = (q, label) => {
                return getDocs(q).catch(err => {
                    console.warn(`⚠️ Query failed [${label}]:`, err.message);
                    return { empty: true, docs: [] }; // Return empty result on failure
                });
            };

            // 1. Standard UID Match (Current Login)
            if (userProfile.uid) {
                queries.push(safeGetDocs(query(leadsRef, where("assignedTo", "==", userProfile.uid)), "UID Match"));
            }

            // 2. Name Match (Handle Case Sensitivity)
            // Firebase bill (16 Dec 2026): every query below pays for every lead
            // it returns, even when another query already returned it. Two
            // kinds were pure repeats and are gone:
            // - the "centre variant" copies (name + centerId): rules let any
            //   non-Manager list leads without a centre, so the plain query
            //   already returns all of them;
            // - exact / title-case name, when the first-name prefix search
            //   (step 4) runs: it returns those leads too.
            if (userProfile.name && typeof userProfile.name === 'string' && userProfile.name.trim() !== '') {
                const originalName = userProfile.name.trim(); // e.g. "Harun shaikh"
                const first = originalName.split(' ')[0] || '';
                const prefixRuns = first.length >= 3;
                // The prefix search asks for "Harun…" and "harun…", so it holds the
                // exact name only when the name starts that way (not "HARUN …").
                const exactCovered = prefixRuns && (first === first.toLowerCase() || first === first.charAt(0).toUpperCase() + first.slice(1).toLowerCase());

                // Query 2a: Exact Name Match
                if (!exactCovered) queries.push(safeGetDocs(query(leadsRef, where("assignedByName", "==", originalName)), "Exact Name"));

                // Query 2c: Title Case Match
                const titleCaseName = originalName.toLowerCase().split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');

                if (titleCaseName !== originalName && !prefixRuns) {
                    queries.push(safeGetDocs(query(leadsRef, where("assignedByName", "==", titleCaseName)), "Title Case Name"));
                }

                // --- 3. DUPLICATE ACCOUNT LINKING (Self-Healing) ---
                // If the user has duplicate accounts (e.g. Old UID vs New UID), we find the OLD UID by Name and fetch those leads too.
                try {
                    const usersRef = collection(db, "users");
                    const nameQueries = [
                        getDocs(query(usersRef, where("name", "==", originalName)))
                    ];
                    if (titleCaseName !== originalName) {
                        nameQueries.push(getDocs(query(usersRef, where("name", "==", titleCaseName))));
                    }

                    const userSnapsArray = await Promise.all(nameQueries);

                    userSnapsArray.forEach(userSnaps => {
                        userSnaps.forEach(uDoc => {
                            // If we find ANOTHER account with the same name but different UID
                            if (uDoc.id !== userProfile.uid) {
                                const linkedEmail = uDoc.data().email;
                                console.log(`🔗 Found Linked Account for ${originalName}: ${uDoc.id} (${linkedEmail})`);

                                // SAFE Linked Account Search
                                // 1. Naked Query (If rules allow)
                                queries.push(safeGetDocs(query(leadsRef, where("assignedTo", "==", uDoc.id)), `Linked Account (${uDoc.id})`));

                            }
                        });
                    });
                } catch (err) {
                    console.warn("Error linking duplicate accounts:", err);
                }

                // --- 4. PREFIX SEARCH (Fallback for Partial Matches) ---
                const parts = originalName.split(' ');
                if (parts.length > 0 && parts[0].length >= 3) {
                    const firstName = parts[0];
                    const titlePrefix = firstName.charAt(0).toUpperCase() + firstName.slice(1).toLowerCase();
                    const lowerPrefix = firstName.toLowerCase();

                    // Search "Harun..." (Standard)
                    queries.push(safeGetDocs(query(leadsRef, where("assignedByName", ">=", titlePrefix), where("assignedByName", "<=", titlePrefix + '\uf8ff')), "Prefix Title"));

                    // Search "harun..." (if different)
                    if (lowerPrefix !== titlePrefix) {
                        queries.push(safeGetDocs(query(leadsRef, where("assignedByName", ">=", lowerPrefix), where("assignedByName", "<=", lowerPrefix + '\uf8ff')), "Prefix Lower"));
                    }
                }

                // --- 5. BDE SOURCE MATCH (Leads sourced by this BDE) ---
                // "BDE CAN SEE THE PREVIOUS LEAD" - Even if assigned to counselor
                if (userProfile.role === 'BDE') {
                    const bdeName = originalName || userProfile.name;
                    // 1. New Robust ID Match
                    queries.push(safeGetDocs(query(leadsRef, where("bdeId", "==", userProfile.uid)), "BDE ID Match"));

                    // 2. Name Match (Fallback if ID missing)
                    queries.push(safeGetDocs(query(leadsRef, where("bdeName", "==", bdeName)), "BDE Name Match"));

                    // 3. Legacy String Source Details Match
                    queries.push(safeGetDocs(query(leadsRef, where("source", "==", "BDE"), where("sourceDetails", "==", bdeName)), "BDE String Match"));

                    // 4. Legacy Object Match
                    queries.push(safeGetDocs(query(leadsRef, where("source", "==", "BDE"), where("sourceDetails.enteredBy", "==", bdeName)), "BDE Object Match"));
                }
            }

            if (queries.length === 0) {
                return [];
            }

            // Execute parallel queries
            const snapshots = await Promise.all(queries);

            // Merge and Deduplicate
            const uniqueLeads = new Map();
            snapshots.forEach(snap => {
                if (snap && snap.docs) {
                    snap.docs.forEach(doc => {
                        uniqueLeads.set(doc.id, doc);
                    });
                }
            });

            docs = Array.from(uniqueLeads.values());
        }

        const results = docs.map(doc => {
            const data = doc.data();
            return {
                id: doc.id,
                ...data,
                // Normalize studentName
                studentName: data.studentName || data.name || "Unknown"
            };
        });

        // Client-side Sort (Newest First) to avoid missing Index errors in Firestore
        return results.sort((a, b) => {
            const dateA = a.createdAt?.seconds || 0;
            const dateB = b.createdAt?.seconds || 0;
            return dateB - dateA;
        });

    } catch (error) {
        console.error("Error fetching leads:", error);
        return [];
    }
};

// Small live lists for home-screen numbers (Firebase bill, 16 Dec 2026):
// a whole-collection listener costs one read per lead each time it opens.
// One person's leads (rules let anyone read leads assigned to them).
export const subscribeMyLeads = (uid, cb) => onSnapshot(
    query(collection(db, LEADS_COLLECTION), where('assignedTo', '==', uid)),
    (s) => cb(s.docs.map(d => ({ id: d.id, ...d.data() }))),
    (e) => { console.error('my leads', e); cb([]); });
// Leads created since `ms` (new leads carry a server timestamp). Not for a
// Manager: their queries must name their centre.
export const subscribeLeadsSince = (ms, cb) => onSnapshot(
    query(collection(db, LEADS_COLLECTION), where('createdAt', '>=', Timestamp.fromMillis(ms))),
    (s) => cb(s.docs.map(d => ({ id: d.id, ...d.data() }))),
    (e) => { console.error('new leads', e); cb([]); });

// 2.5 SUBSCRIBE TO LEADS (Real-time for Directors/Managers/BDEs)
import { onSnapshot } from 'firebase/firestore';

const withName = (doc) => ({ ...doc, studentName: doc.studentName || doc.name || "Unknown" });
const newestFirst = (leads) => leads.sort((a, b) => {
    const dateA = a.createdAt?.seconds || (a.createdAt ? new Date(a.createdAt).getTime() / 1000 : 0);
    const dateB = b.createdAt?.seconds || (b.createdAt ? new Date(b.createdAt).getTime() / 1000 : 0);
    return dateB - dateA;
});

// A counsellor's (or front desk's) leads come from several one-off queries
// (fetchLeads). Every page that showed them (Admissions board, Calendar,
// Campaigns, Leads) ran all of them again on each visit. Keep the answer for
// STAFF_TTL; any change saved through this file starts over (21 Dec 2026).
const STAFF_TTL = 2 * 60 * 1000;
const staffLeads = new Map(); // uid -> { at, rows } or { at, wait }
const forgetStaffLeads = () => staffLeads.clear();
const staffLeadsFor = (userProfile) => {
    const key = userProfile.uid || userProfile.name || '';
    const hit = staffLeads.get(key);
    if (hit && Date.now() - hit.at < STAFF_TTL) return hit.wait || Promise.resolve(hit.rows);
    const entry = { at: Date.now(), wait: null, rows: null };
    entry.wait = fetchLeads(userProfile).then(rows => {
        if (staffLeads.get(key) === entry) { entry.rows = rows; entry.wait = null; }
        return rows;
    });
    staffLeads.set(key, entry);
    return entry.wait;
};

// Firebase bill (21 Dec 2026): every page used to open its own listener on
// the whole list (Director: every lead), so moving between Admissions board,
// Calendar, Campaigns and Leads downloaded it again each time. Now they all
// share one listener per list (cacheService), kept open a little after the
// last page closes.
export const subscribeToLeads = (userProfile, onUpdate) => {
    const role = userProfile?.role?.toUpperCase();
    const deliver = (data) => onUpdate(newestFirst((data || []).map(withName)));

    // 1. DIRECTOR: every lead.
    if (role === 'DIRECTOR') return subscribeLeads('ALL', deliver);

    // 2. MANAGER: their centre's leads.
    if (role === 'MANAGER' && userProfile.centerId) return subscribeLeads(String(userProfile.centerId).toUpperCase(), deliver);

    // 3. BDE: See Own Leads (Real-time Update - ROBUST)
    if (role === 'BDE') {
        const bdeName = userProfile.name.trim();

        // Only the leads that can be this BDE's (Firebase bill, 18 Dec 2026):
        // the old listener kept every lead open (up to 5000) to show a few.
        // Small live lists - by BDE id, by BDE name, and by the name in
        // sourceDetails (older leads) - then the same filter as before. On live
        // (18 Dec) these cover every lead the old filter showed.
        const isMine = (l) => {
            // Check 1: ID Match
            if (l.bdeId === userProfile.uid) return true;
            // Check 2: Name Match (Exact or Includes)
            if (l.bdeName === bdeName) return true;
            // Check 3: Source Details (Legacy) -> "Mukunda" or { enteredBy: "Mukunda" }
            const sd = l.sourceDetails;
            if (typeof sd === 'string' && sd.includes(bdeName)) return true;
            if (typeof sd === 'object' && sd?.enteredBy?.includes(bdeName)) return true;
            return false;
        };
        const open = (emit) => {
            const ref = collection(db, LEADS_COLLECTION);
            const parts = [
                query(ref, where("bdeId", "==", userProfile.uid)),
                query(ref, where("bdeName", "==", bdeName)),
                query(ref, where("sourceDetails", "==", bdeName)),
                query(ref, where("sourceDetails.enteredBy", "==", bdeName)),
            ];
            const lists = parts.map(() => new Map());
            const answered = parts.map(() => false);
            const send = () => {
                // Wait for all four before the first answer, so the page does
                // not flash a short list and then grow.
                if (answered.some(a => !a)) return;
                const all = new Map();
                lists.forEach(m => m.forEach((v, k) => all.set(k, v)));
                emit(newestFirst([...all.values()].filter(isMine)));
            };
            const stops = parts.map((q, i) => onSnapshot(q, (snapshot) => {
                lists[i] = new Map(snapshot.docs.map(d => [d.id, withName({ id: d.id, ...d.data() })]));
                answered[i] = true;
                send();
            }, (error) => { console.error("BDE Real-time Error:", error); answered[i] = true; send(); }));
            return () => stops.forEach(stop => stop());
        };
        return shareLive(`bde:${userProfile.uid}:${bdeName}`, open, onUpdate);
    }

    // Everyone else: their leads, fetched once and kept a short while.
    let live = true;
    staffLeadsFor(userProfile).then(rows => { if (live) onUpdate(rows); }).catch(() => { if (live) onUpdate([]); });
    return () => { live = false; };
};

// 3. UPDATE LEAD
export const updateLead = async (leadId, updates, userProfile) => {
    forgetStaffLeads();
    try {
        const leadRef = doc(db, LEADS_COLLECTION, leadId);

        // Fetch current lead to see if it's tied to an admission
        const leadSnap = await getDoc(leadRef);
        let leadData = null;
        if (leadSnap.exists()) {
            leadData = leadSnap.data();
        }

        // Prepare Update Object (Clean & Explicit)
        const cleanUpdates = {
            studentName: updates.studentName,
            aadhar: updates.aadhar,
            phone: updates.phone,
            parentPhone: updates.parentPhone,
            courseInterest: updates.course || updates.courseInterest,
            status: updates.status, // Allow status updates
            assignedTo: updates.assignedTo,
            assignedByName: updates.assignedByName,

            // New Attributes
            board: updates.board,
            currentStandard: updates.currentStandard,
            address: updates.address,
            ...(updates.city !== undefined && { city: String(updates.city || '').trim() }),
            remarks: updates.remarks,

            // Source Update Logic (Only if provided)
            ...(updates.source && { source: updates.source }),
            ...(updates.sourceDetails && { sourceDetails: updates.sourceDetails }),

            lastUpdated: serverTimestamp()
        };

        // Remove undefined keys
        Object.keys(cleanUpdates).forEach(key => cleanUpdates[key] === undefined && delete cleanUpdates[key]);

        // Everyone sees who changed what: log real edits to the timeline.
        const changes = diffChanges(leadData || {}, cleanUpdates);
        if (changes.length) {
            cleanUpdates.timeline = arrayUnion({
                type: 'CHANGE', changes, date: Timestamp.now(),
                by: userProfile?.name || 'Team', byId: userProfile?.uid || 'unknown', role: userProfile?.role || '',
            });
        }

        await updateDoc(leadRef, cleanUpdates);
        if (cleanUpdates.status && leadData?.teleLeadId && cleanUpdates.status !== leadData.status) syncTeleStage(leadData, cleanUpdates.status, userProfile);

        // SYNC ADMISSION IF PRESENT
        if (leadData && leadData.admissionId) {
            try {
                const admissionRef = doc(db, "admissions", leadData.admissionId);
                const admissionSnap = await getDoc(admissionRef);
                if (admissionSnap.exists()) {
                    const syncData = {};
                    if (updates.studentName) syncData.studentName = updates.studentName;
                    if (updates.phone) syncData.phone = updates.phone;
                    if (updates.parentPhone) syncData.parentPhone = updates.parentPhone;
                    if (updates.email) syncData.email = updates.email;
                    
                    const newCourse = updates.course || updates.courseInterest;
                    if (newCourse) syncData.program = newCourse;

                    if (Object.keys(syncData).length > 0) {
                        await updateDoc(admissionRef, syncData);
                        console.log(`Synced updates to admission ${leadData.admissionId}:`, syncData);
                    }
                }
            } catch (syncErr) {
                console.error("Error syncing admission details on updateLead:", syncErr);
            }
        }

        // SYNC ADMISSION IF COUNSELLOR CHANGED
        if (leadData && updates.assignedTo && updates.assignedTo !== leadData.assignedTo && leadData.admissionId) {
            try {
                const admissionRef = doc(db, "admissions", leadData.admissionId);
                const admissionSnap = await getDoc(admissionRef);
                if (admissionSnap.exists()) {
                    await updateDoc(admissionRef, {
                        counsellorId: updates.assignedTo,
                        counsellorName: updates.assignedByName || "Unknown Staff",
                        bookedById: updates.assignedTo, // Transfer full ownership
                        bookedBy: updates.assignedByName || "Unknown Staff",
                    });
                    console.log(`Successfully transferred admission ${leadData.admissionId} to ${updates.assignedByName}`);
                }
            } catch (syncErr) {
                console.error("Error syncing admission counsellor:", syncErr);
            }
        }

        // Optional: Log 'Update' to timeline if significant changes?
        // For now, we only log status changes separately or via 'addInteraction'

        return { success: true };
    } catch (error) {
        console.error("Error updating lead:", error);
        return { success: false, error: error.message };
    }
};

// Hot / Warm / Cold and 1-5 stars, like TeleCRM. The change is logged.
export const setLeadRating = async (leadId, rating, before, userProfile) => {
    forgetStaffLeads();
    const to = { temperature: rating.temperature || null, stars: Number(rating.stars) || 0 };
    await updateDoc(doc(db, LEADS_COLLECTION, leadId), {
        temperature: to.temperature, stars: to.stars, lastUpdated: serverTimestamp(),
        timeline: arrayUnion({
            type: 'RATING', to, from: { temperature: before?.temperature || null, stars: Number(before?.stars) || 0 },
            date: Timestamp.now(), by: userProfile?.name || 'Team', byId: userProfile?.uid || 'unknown', role: userProfile?.role || '',
        }),
    });
};

// 4. ASSIGN LEAD TO STAFF
export const assignLead = async (leadId, staffObj, assignedBy) => {
    forgetStaffLeads();
    try {
        const leadRef = doc(db, "leads", leadId);

        const leadSnap = await getDoc(leadRef);
        const leadData = leadSnap.exists() ? leadSnap.data() : null;

        // Choice A Logic: Preserve 'Converted' status upon reassignment
        const currentStatus = String(leadData?.status || "").trim().toUpperCase();
        
        // Auto-correct: If it has an admission, it MUST be converted.
        // Otherwise, check if it already has a converted-like status.
        const hasAdmission = !!(leadData?.admissionId);
        const isConverted = hasAdmission || ['CONVERTED', 'TOKEN_PAID', 'ADMISSION_TAKEN', 'CLOSED', 'LOST', 'REJECTED', 'REFUNDED', 'UNDER_VERIFICATION'].includes(currentStatus);
        
        // If it's converted, preserve its exact sub-status (like TOKEN_PAID). 
        // If it was just blindly assigned despite having an admission, force it to 'CONVERTED'.
        let newStatus = "ASSIGNED";
        if (isConverted) {
            newStatus = ['TOKEN_PAID', 'ADMISSION_TAKEN', 'CLOSED', 'LOST', 'REJECTED', 'REFUNDED', 'UNDER_VERIFICATION'].includes(currentStatus) 
                ? currentStatus 
                : "CONVERTED";
        }

        const payload = {
            assignedTo: staffObj.uid,
            assignedByName: staffObj.name || "Unknown Staff",
            status: newStatus,
            lastUpdated: serverTimestamp(),

            // Add to timeline history
            timeline: arrayUnion({
                type: "ASSIGNMENT",
                message: `Lead assigned to ${staffObj.name || "Unknown Staff"}`,
                date: Timestamp.now(),
                by: assignedBy || "Unknown User"
            })
        };
        // Automatically move the lead to the assignee's center so their manager can see it
        let newCenterId = null;
        if (staffObj.centerId) {
            payload.centerId = staffObj.centerId;
            newCenterId = staffObj.centerId;
        }

        await updateDoc(leadRef, payload);

        // SYNC ADMISSION IF PRESENT
        if (leadData && leadData.admissionId && staffObj.uid !== leadData.assignedTo) {
            try {
                const admissionRef = doc(db, "admissions", leadData.admissionId);
                const admissionSnap = await getDoc(admissionRef);
                if (admissionSnap.exists()) {
                    const admissionUpdate = {
                        counsellorId: staffObj.uid,
                        counsellorName: staffObj.name || "Unknown Staff",
                        bookedById: staffObj.uid, // Transfer full ownership
                        bookedBy: staffObj.name || "Unknown Staff",
                    };
                    
                    // Also move the admission to the new center to keep Accounting in sync with CRM
                    if (newCenterId) {
                        const { CENTERS } = await import('../utils/centers.js');
                        admissionUpdate.centerId = newCenterId;
                        admissionUpdate.centerName = CENTERS[newCenterId]?.name || newCenterId;
                    }
                    
                    await updateDoc(admissionRef, admissionUpdate);
                }
            } catch (syncErr) {
                console.error("Error syncing admission counsellor on assign:", syncErr);
            }
        }

        return { success: true };
    } catch (error) {
        console.error("Error assigning lead:", error);
        return { success: false, error: error.message };
    }
};

// 5. GET SINGLE LEAD DETAILS
export const getLeadById = async (leadId) => {
    try {
        const docRef = doc(db, "leads", leadId);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
            const data = docSnap.data();
            return {
                id: docSnap.id,
                ...data,
                studentName: data.studentName || data.name || "Unknown"
            };
        }
        return null;
    } catch (error) {
        console.error("Error getting lead:", error);
        return null;
    }
};

// 5. ADD INTERACTION (Call/Visit Log)
export const addInteraction = async (leadId, interactionData, userProfile) => {
    forgetStaffLeads();
    try {
        const leadRef = doc(db, "leads", leadId);

        // Create the timeline entry
        const newEntry = {
            type: interactionData.type, // 'CALL', 'VISIT', 'WHATSAPP'
            result: interactionData.result, // 'Ringing', 'Interested', etc.
            note: interactionData.note || "",
            date: Timestamp.now(),
            by: userProfile?.name || "Team",
            byId: userProfile?.uid || "unknown",
            role: userProfile?.role || ""
        };

        // Update Lead Status if provided (e.g., change from NEW to VISITED)
        const updatePayload = {
            timeline: arrayUnion(newEntry),
            lastUpdated: serverTimestamp()
        };

        if (interactionData.newStatus) {
            updatePayload.status = interactionData.newStatus;
        }

        // NEW: If a Next Follow-up Date is provided, save it
        if (interactionData.nextFollowUp) {
            // Storing as string YYYY-MM-DD for simple equality/range checks
            updatePayload.nextFollowUp = interactionData.nextFollowUp;
        }

        await updateDoc(leadRef, updatePayload);
        // The telecalling copy follows a stage change (Lost, Duplicate, Visited…).
        if (interactionData.newStatus) {
            getDoc(leadRef).then(s => { if (s.exists() && s.data().teleLeadId) syncTeleStage(s.data(), interactionData.newStatus, userProfile); }).catch(() => {});
        }
        return { success: true };

    } catch (error) {
        console.error("Error adding interaction:", error);
        return { success: false, error: error.message };
    }
};

// 6. GET TASKS FOR TODAY (Leads with Follow-up <= Today)
export const fetchTodaysTasks = async (userProfile) => {
    try {
        if (!userProfile) return [];

        // FIX: Use Local Date (YYYY-MM-DD) instead of UTC to avoid timezone issues
        // This ensures that "Today" means "Today in User's Timezone"
        const localDate = new Date();
        const todayStr = `${localDate.getFullYear()}-${String(localDate.getMonth() + 1).padStart(2, '0')}-${String(localDate.getDate()).padStart(2, '0')}`;

        const leadsRef = collection(db, LEADS_COLLECTION);
        let docs = [];
        // Ask only for leads whose follow-up date is due (Firebase bill, 16 Dec
        // 2026): the old queries downloaded every lead and dropped most of them
        // below. Follow-up dates are 'YYYY-MM-DD' strings, so this range gives
        // exactly the leads the filter below keeps. Until the new indexes are
        // built, Firestore refuses the narrow query: use the old one then.
        const due = where("nextFollowUp", "<=", todayStr);
        const narrow = (...parts) => getDocs(query(leadsRef, ...parts, due)).catch(err => {
            if (err?.code !== 'failed-precondition') throw err;
            return getDocs(query(leadsRef, ...parts));
        });

        // 1. DIRECTOR: See ALL Pending Tasks
        if (userProfile.role?.toUpperCase() === 'DIRECTOR') {
            const snapshot = await narrow();
            docs = snapshot.docs;
        }
        // 2. MANAGER: See Pending Tasks for their CENTER
        else if (userProfile.role?.toUpperCase() === 'MANAGER') {
            const managerCenterId = (userProfile.centerId || "").trim().toUpperCase();
            if (managerCenterId) {
                const snapshot = await narrow(where("centerId", "in", centreIds(String(managerCenterId).toUpperCase())));
                docs = snapshot.docs;
            }
        }
        // 3. STAFF: See Only ASSIGNED Tasks (With Robust Logic)
        else {
            // Helper to safely execute queries without breaking Promise.all
            const safeGetDocs = (parts, label) => {
                return narrow(...parts).catch(err => {
                    console.warn(`⚠️ Query failed [${label}]:`, err.message);
                    return { empty: true, docs: [] }; // Return empty result on failure
                });
            };

            const queries = [];

            // 1. Standard UID Match
            if (userProfile.uid) {
                queries.push(safeGetDocs([where("assignedTo", "==", userProfile.uid)], "UID Match"));
            }

            // 2. Name Match (Robust)
            if (userProfile.name && typeof userProfile.name === 'string' && userProfile.name.trim() !== '') {
                const originalName = userProfile.name.trim();
                queries.push(safeGetDocs([where("assignedByName", "==", originalName)], "Exact Name"));

                // Query 2b: Title Case Match
                const titleCaseName = originalName.toLowerCase().split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
                if (titleCaseName !== originalName) {
                    queries.push(safeGetDocs([where("assignedByName", "==", titleCaseName)], "Title Case Name"));
                }

                // 3. DUPLICATE ACCOUNT LINKING (Self-Healing)
                // If user has duplicate accounts, we find OLD UID by Name and fetch those leads too.
                try {
                    const usersRef = collection(db, "users");
                    const nameQueries = [
                        getDocs(query(usersRef, where("name", "==", originalName)))
                    ];
                    if (titleCaseName !== originalName) {
                        nameQueries.push(getDocs(query(usersRef, where("name", "==", titleCaseName))));
                    }

                    const nameSnapshots = await Promise.all(nameQueries);
                    const linkedUIDs = new Set();
                    nameSnapshots.forEach(snap => {
                        snap.docs.forEach(doc => linkedUIDs.add(doc.id));
                    });

                    // Fetch leads for these linked UIDs
                    linkedUIDs.forEach(uid => {
                        if (uid !== userProfile.uid) {
                            queries.push(safeGetDocs([where("assignedTo", "==", uid)], `Linked Account (${uid})`));
                        }
                    });
                } catch (err) {
                    console.warn("⚠️ Failed to check for duplicate accounts:", err);
                }
            }

            if (queries.length === 0) return [];

            const snapshots = await Promise.all(queries);
            const uniqueDocs = new Map();
            snapshots.forEach(snap => {
                if (snap && snap.docs) {
                    snap.docs.forEach(doc => uniqueDocs.set(doc.id, doc));
                }
            });
            docs = Array.from(uniqueDocs.values());
        }

        return docs
            .map(doc => {
                const data = doc.data();
                return {
                    id: doc.id,
                    ...data,
                    studentName: data.studentName || data.name || "Unknown"
                };
            })
            // Filter: Has follow-up AND is due today or past AND is NOT converted/closed
            .filter(lead => {
                // Expanded Converted Statuses (Includes REJECTED now)
                const isConverted = ['CONVERTED', 'TOKEN_PAID', 'ADMISSION_TAKEN', 'CLOSED', 'LOST', 'REJECTED'].includes(lead.status);
                // "Pending" means: Not Converted AND (Due Today OR Overdue)
                return lead.nextFollowUp && lead.nextFollowUp <= todayStr && !isConverted;
            });
    } catch (error) {
        console.error("Error fetching tasks:", error);
        return [];
    }
};

// 8. FETCH COUNSELLOR STATS (Total Admissions & Breakdown)
export const fetchCounsellorStats = async (userProfile) => {
    try {
        const admissions = await getCachedAdmissions(userProfile.centerId);

        // Robust Client Filter
        const counsellorDocs = admissions.filter(data => {
            // Match centerId if present
            if (userProfile.centerId && data.centerId !== userProfile.centerId) {
                return false;
            }

            // Match fetchMyAdmissions logic: BookedBy OR AssignedTo OR Name Match
            return data.bookedById === userProfile.uid ||
                data.counsellorId === userProfile.uid ||
                data.counsellorName === userProfile.name;
        });

        // Calculate Breakdown
        const now = new Date();
        const currentMonth = now.getMonth();
        const currentYear = now.getFullYear();

        const lastMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        const lastMonthIndex = lastMonthDate.getMonth();
        const lastMonthYear = lastMonthDate.getFullYear();

        const breakdown = {
            'TOTAL': counsellorDocs.length,
            'THIS MONTH': 0,
            'LAST MONTH': 0,
            'JAN': 0, 'FEB': 0, 'MAR': 0, 'APR': 0, 'MAY': 0, 'JUN': 0,
            'JUL': 0, 'AUG': 0, 'SEP': 0, 'OCT': 0, 'NOV': 0, 'DEC': 0
        };

        const monthKeys = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

        counsellorDocs.forEach(data => {
            // Use admissionDate or createdAt
            let date = data.admissionDate ? new Date(data.admissionDate) : (data.createdAt?.toDate ? data.createdAt.toDate() : (data.createdAt?.seconds ? new Date(data.createdAt.seconds * 1000) : new Date()));

            const m = date.getMonth();
            const y = date.getFullYear();

            // Increment specific month count (regardless of year, or maybe constrained to current year? usually Dashboard shows current academic year. For simplicity, we'll just map all history to months for now, or maybe current year is better. User asked for "Jan Feb", implying annual 12 bins. I'll count ALL "Jan"s? No, typically "Jan 2024". I'll assume current year for specific months to be safe, or just bulk them if it's a simple view. Let's do Current Year for specific months)
            if (y === currentYear) {
                breakdown[monthKeys[m]]++;
            }

            // This Month Logic
            if (m === currentMonth && y === currentYear) {
                breakdown['THIS MONTH']++;
            }

            // Last Month Logic
            if (m === lastMonthIndex && y === lastMonthYear) {
                breakdown['LAST MONTH']++;
            }
        });

        return {
            totalAdmissions: breakdown['TOTAL'], // Keep legacy field as Total
            breakdown
        };

    } catch (error) {
        console.error("Error fetching stats:", error);
        return { totalAdmissions: 0, breakdown: {} };
    }
};

// 7. SAVE QUOTE TO TIMELINE
// Saving a quote is how counselling is marked done (Manager, 5 Dec 2026): the
// first quote of the day on an enquiry also adds "Parents counselled" and
// counts one session for a counsellor. A quote needs an existing enquiry.
export const saveQuoteToHistory = async (leadId, quoteData, userProfile) => {
    forgetStaffLeads();
    try {
        if (!leadId) return { success: false, error: 'Add the enquiry first.' };
        const leadRef = doc(db, "leads", leadId);
        const snap = await getDoc(leadRef);
        if (!snap.exists()) return { success: false, error: 'Enquiry not found.' };
        const today = ymdLocal();
        const already = snap.data().counselledOn === today;
        const entries = [{
            type: "QUOTE",
            result: `Quoted ₹${Number(quoteData.finalFee || 0).toLocaleString('en-IN')}`,
            note: `Discount: ${quoteData.discount}%, Plan: ${quoteData.plan}`,
            amount: quoteData.finalFee,
            date: Timestamp.now(),
            by: userProfile?.name || "Team"
        }];
        if (!already) entries.push({ type: 'VISIT', result: 'Parents counselled (fee quote given)', note: '', date: Timestamp.now(), by: userProfile?.name || 'Counsellor', byId: userProfile?.uid || 'unknown', role: 'Counsellor' });
        await updateDoc(leadRef, {
            timeline: arrayUnion(...entries),
            budgetQuoted: quoteData.finalFee,
            // The whole saved quote, so the admission form opened later from
            // the enquiry gets the same course, discount, plan and batch.
            lastQuote: { ...quoteData, savedAt: Timestamp.now(), by: userProfile?.name || 'Team', byId: userProfile?.uid || '' },
            counselledOn: today,
            ...(['NEW', 'ASSIGNED', 'CONTACTED', 'INTERESTED', ''].includes(String(snap.data().status || '').toUpperCase()) ? { status: 'COUNSELLING_DONE' } : {}),
            lastUpdated: serverTimestamp()
        });
        if (!already && isCounsellor(userProfile?.role)) await addSession(userProfile, 1).catch(e => console.warn('session', e));
        if (snap.data().teleLeadId) syncTeleStage(snap.data(), 'COUNSELLING_DONE', userProfile);
        return { success: true, counselled: !already };
    } catch (error) {
        console.error("Error saving quote:", error);
        return { success: false, error: error.message };
    }
};

// A counsellor takes an admission only after a fee quote was saved on the
// enquiry (Aditya, 14 Dec 2026): enquiry -> saved quote -> admission form.
export const hasSavedQuote = (lead) =>
    !!lead && (!!lead.lastQuote || Number(lead.budgetQuoted) > 0
        || (Array.isArray(lead.timeline) && lead.timeline.some(t => String(t?.type).toUpperCase() === 'QUOTE')));

// 9. FETCH MY ADMISSIONS (From Admissions Collection) - ROBUST UPDATE
export const fetchMyAdmissions = async (userProfile) => {
    try {
        const admissions = await getCachedAdmissions(userProfile.centerId);

        const results = admissions.filter(adm => {
            // Match centerId if present
            if (userProfile.centerId && adm.centerId !== userProfile.centerId) {
                return false;
            }

            // Strict Filter: Must be linked to this user
            // Check 1: Booked By Me
            if (adm.bookedById === userProfile.uid) return true;
            // Check 2: Assigned Counsellor is Me
            if (adm.counsellorId === userProfile.uid) return true;
            // Check 3: Legacy Name Match
            if (adm.counsellorName === userProfile.name) return true;

            return false;
        });

        // Client-side Sort (Newest First)
        return results.sort((a, b) => {
            const dateA = a.createdAt?.seconds || 0;
            const dateB = b.createdAt?.seconds || 0;
            return dateB - dateA;
        });

    } catch (error) {
        console.error("Error fetching my admissions:", error);
        return [];
    }
};

// Stray code removed

// 11. DELETE LEAD (Manager/Director Only)
export const deleteLead = async (leadId) => {
    forgetStaffLeads();
    try {
        const leadRef = doc(db, "leads", leadId);
        const leadSnap = await getDoc(leadRef);
        if (leadSnap.exists()) {
            const data = leadSnap.data();
            if (data.admissionId) {
                // Delete the linked admission record
                await deleteDoc(doc(db, "admissions", data.admissionId));
            }
        }
        await deleteDoc(leadRef);
        return { success: true };
    } catch (error) {
        console.error("Error deleting lead:", error);
        return { success: false, error: error.message };
    }
};
