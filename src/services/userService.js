import { db, firebaseConfig, USE_EMULATOR } from '../firebase';
import { collection, query, where, getDocs, getDoc, doc, setDoc, deleteDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { initializeApp } from "firebase/app";
import { getAuth, createUserWithEmailAndPassword, signOut, connectAuthEmulator } from "firebase/auth";

// Initialize Secondary App for User Creation (Prevents Logging out Admin)
// We check if apps are already initialized to avoid duplicate errors in dev hot-reload
let secondaryApp;
let secondaryAuth;

try {
    secondaryApp = initializeApp(firebaseConfig, "SecondaryApp");
    secondaryAuth = getAuth(secondaryApp);
    if (USE_EMULATOR) connectAuthEmulator(secondaryAuth, 'http://127.0.0.1:9099', { disableWarnings: true });
} catch (e) {
    // If already initialized, just get the existing instance (though usually getAuth throws if not init)
    // In a clean module scope, this runs once. 
    // We can't easily "get" a named app without storing it or trapping the error.
    // For safety in React Dev (Strict Mode), we can try-catch.
    console.log("Secondary App might already be initialized", e);
}

// Fetch all staff members for a specific center (or all if Director)
export const getCounsellorsByCenter = async (centerId) => {
    try {
        const usersRef = collection(db, "users");
        // Get users who are STAFF/COUNSELLOR/MANAGER by ROLE only (filtering center in JS to handle case issues)
        // Using 'in' query with Case Variations to match 'Counsellor' etc.
        const q = query(
            usersRef,
            where("role", "in", [
                "STAFF", "Staff",
                "COUNSELLOR", "Counsellor",
                "COUNSELOR", "Counselor",
                "BDE", "Bde",
                "FRONT_DESK", "Front_Desk", "Front Desk",
                "ACCOUNTANT", "Accountant",
                "MANAGER", "Manager",
                "DIRECTOR", "Director"
            ])
        );

        const snapshot = await getDocs(q);
        return snapshot.docs
            .map(doc => {
                const data = doc.data();
                // Normalize centerId from db (Handle 'CenterId', 'CentreId', or 'centerId' fields)
                // Also trim whitespace to handle "UN_NASHIK_RD " vs "UN_NASHIK_RD"
                const rawCenterId = data.centerId || data.CenterId || data.CentreId || "";

                return {
                    uid: doc.id,
                    name: data.name,
                    role: data.role, // Added Role for filtering
                    centerId: rawCenterId.trim(),
                    verified: data.verified,
                    active: data.isActive !== false,
                };
            })
            // A switched-off login must not be given new leads (22 Dec 2026).
            .filter(user => user.active)
            // Client-side filter: Match standardized centerId or if user is a DIRECTOR (global) and check verified
            .filter(user => user.verified !== false && (user.centerId === centerId || user.role?.toUpperCase() === 'DIRECTOR'));

    } catch (error) {
        console.error("Error fetching counsellors:", error);
        return [];
    }
};

export const fetchStaffList = async (centerId = null) => {
    try {
        const usersRef = collection(db, "users");
        // Fetch ALL users to avoid "in" query limits (max 10) and case-sensitivity issues
        // Small dataset (< 100 staff), so this is safe and robust.
        const snapshot = await getDocs(usersRef);

        const allStaff = snapshot.docs
            .map(doc => {
                const data = doc.data();
                // Normalize centerId from db (Handle 'CenterId', 'CentreId', or 'centerId' fields)
                const rawCenterId = data.centerId || data.CenterId || data.CentreId || "";

                return {
                    uid: doc.id,
                    ...data, // spreading data to ensure we have 'role' for filtering later
                    centerId: rawCenterId.trim()
                };
            })
            .filter(user => user.verified !== false);

        if (centerId && centerId !== 'ALL') {
            // Client-side filter: Match standardized centerId
            const want = String(centerId).trim().toUpperCase();
            return allStaff.filter(user => user.centerId.toUpperCase() === want);
        } else {
            return allStaff;
        }

    } catch (error) {
        console.error("Error fetching staff:", error);
        return [];
    }
};

/**
 * Creates a new Counselor account without logging out the current user.
 * @param {string} email 
 * @param {string} password 
 * @param {string} name 
 * @param {string} centerId 
 * @returns {Promise<boolean>}
 */


// ... (existing exports unchanged)

/**
 * Creates a new Counselor account without logging out the current user.
 * @param {string} email 
 * @param {string} password 
 * @param {string} name 
 * @param {string} centerId 
 * @returns {Promise<boolean>}
 */
export const createCounselorAccount = async (email, password, name, role = 'COUNSELOR', centerId) => {
    let createdAuthUser = null;
    try {
        if (!secondaryAuth) {
            // Fallback re-init
            secondaryApp = initializeApp(firebaseConfig, "SecondaryApp");
            secondaryAuth = getAuth(secondaryApp);
            if (USE_EMULATOR) connectAuthEmulator(secondaryAuth, "http://127.0.0.1:9099", { disableWarnings: true });
        }

        // 1. Create Auth User in Secondary App
        const userCredential = await createUserWithEmailAndPassword(secondaryAuth, email, password);
        createdAuthUser = userCredential.user;

        // 2. Create User Profile in Firestore (using PRIMARY DB = Current Manager's Auth)
        // Since we updated Rules to allow Managers to create users, this write will succeed.
        await setDoc(doc(db, "users", createdAuthUser.uid), {
            uid: createdAuthUser.uid,
            id: createdAuthUser.uid,
            name: name,
            email: email,
            role: role,
            centerId: centerId,
            verified: true, // Auto-verified since created by Admin/Manager
            createdAt: new Date(),
            isActive: true
        });

        // 3. Sign out the secondary user immediately to be safe (though we didn't use its state)
        await signOut(secondaryAuth);

        return true;
    } catch (error) {
        console.error("Error creating counselor account:", error);

        // CLEANUP: If Auth succeeded but DB failed, delete the Auth user
        // to prevent "Email already in use" error on next try.
        if (createdAuthUser) {
            try {
                // Deleting the user requires the secondaryAuth context
                // NOTE: deleteUser comes from firebase/auth
                const { deleteUser } = await import("firebase/auth");
                await deleteUser(createdAuthUser);
                console.log("Rollback: Deleted incomplete auth user.");
            } catch (cleanupError) {
                console.error("Failed to rollback auth user:", cleanupError);
            }
        }

        throw error;
    }
};

// Open work a person still holds (Aditya, 15 Dec 2026): checked before they
// are switched off, so no parent is left in a queue nobody works.
const ENDED = ['CONVERTED', 'ADMISSION_TAKEN', 'CLOSED', 'LOST', 'REJECTED', 'REFUNDED', 'NOT_INTERESTED', 'DROPPED', 'DUPLICATE'];
export const openLeadsOf = async (uid) => {
    const [a, t] = await Promise.all([
        getDocs(query(collection(db, 'leads'), where('assignedTo', '==', uid))),
        getDocs(query(collection(db, 'tele_leads'), where('assignedTo', '==', uid))).catch(() => ({ docs: [] })),
    ]);
    const admissions = a.docs.filter(d => !ENDED.includes(String(d.data().status || '').toUpperCase()) && !d.data().admissionId).length;
    const telecalling = t.docs.filter(d => !d.data().archived && !d.data().promotedLeadId).length;
    return { admissions, telecalling, total: admissions + telecalling };
};

// Never deletes: a deleted profile leaves the person's login with no
// profile (they land on "register details") and their records nameless.
// Switching off keeps everything; see services/staffLoginService.js.
export const deleteCounselorProfile = async (uid) => {
    await updateDoc(doc(db, "users", uid), { isActive: false, deactivatedAt: new Date() });
    return true;
};

// --- NEW: User Approval Workflow ---

export const fetchPendingUsers = async (centerId = null) => {
    try {
        const usersRef = collection(db, "users");
        // Query for verified: false
        const q = query(usersRef, where("verified", "==", false));

        const snapshot = await getDocs(q);
        const pendingUsers = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

        if (centerId && centerId !== 'ALL') {
            return pendingUsers.filter(u => u.centerId === centerId);
        }
        return pendingUsers;

    } catch (error) {
        console.error("Error fetching pending users:", error);
        return [];
    }
};

export const approveUser = async (uid) => {
    try {
        const userRef = doc(db, "users", uid);
        await updateDoc(userRef, {
            verified: true,
            isActive: true
        });
        return true;
    } catch (error) {
        console.error("Error approving user:", error);
        throw error;
    }
};

// Team > Edit (Aditya, 19 Dec 2026): fix a staff member's name, role or
// centre. Only the fields that changed are written, so a Manager's edit
// stays inside what the rules allow (name and role, own centre).
// Old admissions, receipts and leads keep the name they were saved with.
export const updateStaffProfile = async (uid, changes, editorUid) => {
    const patch = {};
    for (const k of ['name', 'role', 'centerId']) {
        if (changes[k] !== undefined) patch[k] = k === 'name' ? String(changes[k]).trim().replace(/\s+/g, ' ') : changes[k];
    }
    if (patch.name === '') throw new Error('Name cannot be empty.');
    if (!Object.keys(patch).length) return false;
    patch.editedAt = serverTimestamp();
    if (editorUid) patch.editedBy = editorUid;
    await updateDoc(doc(db, 'users', uid), patch);
    return true;
};

export const rejectUser = async (uid) => {
    try {
        // Deleting the profile prevents login (Login.jsx checks for profile existence)
        // Note: The Auth user remains in Firebase Auth, but they can't access the app.
        // A Cloud Function would be better to fully clean up, but this works for MVP.
        await deleteDoc(doc(db, "users", uid));
        return true;
    } catch (error) {
        console.error("Error rejecting user:", error);
        throw error;
    }
};

export const fetchBDEList = async () => {
    try {
        let dynamicBDEs = [];
        try {
            const usersRef = collection(db, "users");
            const q = query(usersRef, where("role", "in", ["BDE", "Bde", "bde"]));
            const snap = await getDocs(q);
            dynamicBDEs = snap.docs
                .map(doc => {
                    const data = doc.data();
                    const centerId = data.centerId || data.CenterId || data.CentreId || "";
                    return {
                        id: doc.id,
                        name: data.name || "Unknown BDE",
                        phone: data.phone || '-',
                        centerId: centerId.trim(),
                        isAuthUser: true,
                        verified: data.verified,
                        active: data.isActive !== false
                    };
                })
                .filter(b => b.verified !== false && b.active);
        } catch (e) {
            console.error("Error fetching dynamic BDEs", e);
        }

        let staticBDEs = [];
        // STRATEGY: Try fetching from 'users' collection (metadata_bde_list) first.
        // Reason: 'users' collection is publicly readable (for Staff List), while 'batches' might be restricted.
        const publicDocRef = doc(db, "users", "metadata_bde_list");
        const publicSnap = await getDoc(publicDocRef);

        if (publicSnap.exists()) {
            staticBDEs = publicSnap.data().records || [];
        } else {
            // FALLBACK: 'batches' collection (old location)
            const docRef = doc(db, "batches", "bde_list_configuration");
            const docSnap = await getDoc(docRef);
            if (docSnap.exists()) {
                staticBDEs = docSnap.data().records || docSnap.data().names || [];
            }
        }

        // Merge dynamic BDEs with static BDEs (Prioritize Auth users over static entries with the same name)
        const mergedBDEList = [...dynamicBDEs];
        
        staticBDEs.forEach(bde => {
            const staticName = (bde.name || (typeof bde === 'string' ? bde : '')).trim().toLowerCase();
            const exists = mergedBDEList.some(d => (d.name || '').trim().toLowerCase() === staticName);
            
            if (!exists && staticName) {
                // If it doesn't exist in dynamic users, add it
                mergedBDEList.push(typeof bde === 'string' ? { id: bde, name: bde, centerId: '', phone: '-' } : bde);
            }
        });

        return mergedBDEList;
    } catch (error) {
        console.error("Error fetching BDE list:", error);
        return [];
    }
};
