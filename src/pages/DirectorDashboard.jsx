import React, { useEffect, useState } from 'react';
import { db } from '../firebase';
import { collection, query, where, doc, updateDoc, onSnapshot } from 'firebase/firestore';
import { Search, FileText, UserCog, RefreshCw, Check, X, Bell, MapPin, Calendar, DollarSign, Filter, TrendingUp, Users, AlertOctagon, Wallet, Download, LayoutDashboard, CheckCircle, UserCheck, Clock, PhoneCall } from 'lucide-react';
import StudentManager from '../components/StudentManager'; // Import the Modal
import { processApproval } from '../services/approvalService';
import { subscribeAdmissions } from '../services/cacheService';
import { createCounselorAccount, approveUser, rejectUser } from '../services/userService';
import LoginSheet from '../modules/team/LoginSheet';
import EditStaffSheet from '../modules/team/EditStaffSheet';
import PerformanceReport from '../modules/admin/components/PerformanceReport';
import CounsellorCollectionReport from '../modules/admin/components/CounsellorCollectionReport';
import { exportToCSV, formatAdmissionsForExport } from '../utils/exportUtils';
import { Trash2, UserPlus, Shield, AlertTriangle, Briefcase } from 'lucide-react'; // New Icons
import BDEManager from '../components/BDEManager';
import { Money } from '../components/Money';
import { StatCard, QuickLink, Segmented } from '../components/ui';
import { greetingFor } from '../utils/greeting'; // NEW IMPORT
import DirectorHome from '../modules/director/DirectorHome';
import { Card as JCard, Avatar as JAvatar, Empty as JEmpty, Layer } from '../components/j';
import { Ico, ic } from '../components/Ico';

// Hardened DirectorDashboard.jsx
// Everyone who belongs in "My team".
const TEAM_ROLES = ['COUNSELLOR', 'COUNSELOR', 'MANAGER', 'ACCOUNTANT', 'DIRECTOR', 'STAFF', 'BDE', 'FRONT_DESK', 'RECOVERY', 'TELECALLER', 'INVENTORY'];
// Centre ids compared the same way the security rules do (case and spaces ignored).
const sameCentre = (a, b) => String(a || '').trim().toUpperCase() === String(b || '').trim().toUpperCase();

const DirectorDashboard = ({ center, isManager, userProfile, initialTab = 'OVERVIEW' }) => {
    const [admissions, setAdmissions] = useState([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState("");
    const [selectedStudent, setSelectedStudent] = useState(null);
    const [approvals, setApprovals] = useState([]);
    const [pendingUsers, setPendingUsers] = useState([]); // New State
    const [stats, setStats] = useState({ revenue: 0, students: 0, pending: 0 });
    const [viewCenter, setViewCenter] = useState(isManager ? (center?.id || 'UN_COLLEGE') : 'ALL');
    const [teamMembers, setTeamMembers] = useState([]);
    const [isAddUserModalOpen, setIsAddUserModalOpen] = useState(false);
    const [loginOf, setLoginOf] = useState(null); // Team: whose login sheet is open
    const [editOf, setEditOf] = useState(null); // Team: whose name/role/centre is being edited
    const [isBDEModalOpen, setIsBDEModalOpen] = useState(false); // NEW STATE
    const [reminders, setReminders] = useState([]); // Reminder State
    const [newUser, setNewUser] = useState({ name: '', email: '', password: '' });
    const [creatingUser, setCreatingUser] = useState(false);
    const [activeTab, setActiveTab] = useState(initialTab);
    const [, setStaffCounts] = useState({ total: 0, filtered: 0 }); // Debug State
    const [lastSynced, setLastSynced] = useState(null);

    // COMPARISON STATE
    const [compC1, setCompC1] = useState('UN_COLLEGE');
    const [compC2, setCompC2] = useState('UN_NASHIK_RD');
    const [compStats, setCompStats] = useState({ c1: null, c2: null });




    // Safe Data Fetching (Legacy compatibility wrapper, now managed by real-time hooks)
    const fetchData = (forceRefresh = false) => {
        console.log("🔄 Real-time sync: Data is synced live from Firestore.");
    };

    // COMPARISON LOGIC
    useEffect(() => {
        if (activeTab === 'COMPARE') {
            const calculateCompStats = (centerId) => {
                if (!window.admissionsAllRaw) return { revenue: 0, students: 0, pending: 0 };

                const cData = window.admissionsAllRaw.filter(txn => {
                    const uCenter = (txn.centerId || "").trim().toUpperCase();
                    const uName = (txn.centerName || "").trim().toUpperCase();
                    const vCenter = (centerId || "").trim().toUpperCase();

                    // 1. Strict Match first
                    if (uCenter === vCenter) return true;

                    // 2. Legacy / Fuzzy Logic
                    if (vCenter === 'UN_COLLEGE') {
                        return (uCenter === "" && !uName.includes("NASHIK RD") && !uName.includes("PRAYAS")) ||
                            uCenter.includes("COLLEGE") ||
                            uName.includes("COLLEGE");
                    }

                    if (vCenter === 'UN_NASHIK_RD') {
                        return uCenter.includes("NASHIK RD") ||
                            uName.includes("NASHIK RD") ||
                            uName.includes("NASHIK ROAD") ||
                            uName.includes("JAIL");
                    }

                    if (vCenter === 'PRAYAS') {
                        return uCenter.includes("PRAYAS") || uName.includes("PRAYAS");
                    }

                    // Fallback
                    const cleanName = centerId.replace('UN_', '').replace('_', ' ');
                    if (uName.includes(cleanName)) return true;

                    return false;
                });

                const active = cData.filter(t => ['ACTIVE', 'TOKEN_PAID', 'COMPLETED'].includes(t.status));

                let rev = 0;
                let pending = 0;

                // Revenue (All)
                cData.forEach(d => rev += Number(d.totalPaid || 0));

                // Pending (Active Only)
                active.forEach(d => {
                    const fee = Number(d.amount || 0);
                    const paid = Number(d.totalPaid || 0);
                    if (fee > paid) pending += (fee - paid);
                });

                return {
                    revenue: rev,
                    students: active.length,
                    pending: pending,
                    avgTicket: active.length ? Math.round(rev / active.length) : 0
                };
            };

            setCompStats({
                c1: calculateCompStats(compC1),
                c2: calculateCompStats(compC2)
            });
        }
    }, [activeTab, compC1, compC2, admissions]); // Recalc when tab or selection changes

    const handleDecision = async (id, status) => {
        try {
            await processApproval(id, status, userProfile.name);
            setApprovals(prev => prev.filter(a => a.id !== id));
            alert(`Request ${status} successfully.`);
        } catch (err) {
            console.error("Error processing approval:", err);
            alert("Failed to update status. " + err.message);
        }
    };

    useEffect(() => {
        if (isManager && center?.id && viewCenter !== center.id) {
            setViewCenter(center.id);
            return;
        }

        setLoading(true);
        const currentViewCenter = isManager ? (center?.id || viewCenter) : viewCenter;
        
        // Directors subscribe to 'ALL' to support comparison tab, and filter locally. Managers subscribe to their center only.
        const subscriptionCenterId = isManager ? (center?.id || 'UN_COLLEGE') : 'ALL';

        // 1. Subscribe to Admissions
        const unsubAdmissions = subscribeAdmissions(subscriptionCenterId, (allData) => {
            setLastSynced(new Date());

            // 1a. Filter by Center
            let rawCenterData = allData;
            if (currentViewCenter !== 'ALL') {
                rawCenterData = allData.filter(txn => {
                    const txnCenterId = (txn.centerId || "").trim().toUpperCase();
                    const txnCenterName = (txn.centerName || "").trim().toUpperCase();
                    const viewId = (currentViewCenter || "").trim().toUpperCase();

                    if (txnCenterId === viewId) return true;

                    if (viewId === 'UN_COLLEGE') {
                        return (txnCenterId === "" && !txnCenterName.includes("NASHIK RD") && !txnCenterName.includes("PRAYAS")) ||
                            txnCenterId.includes("COLLEGE") ||
                            txnCenterName.includes("COLLEGE");
                    }

                    if (viewId === 'UN_NASHIK_RD') {
                        return txnCenterId.includes("NASHIK RD") ||
                            txnCenterName.includes("NASHIK RD") ||
                            txnCenterName.includes("NASHIK ROAD") ||
                            txnCenterName.includes("JAIL");
                    }

                    if (viewId === 'PRAYAS') {
                        return txnCenterId.includes("PRAYAS") || txnCenterName.includes("PRAYAS");
                    }

                    const viewName = (center?.name || "").trim().toUpperCase();
                    if (viewName && txnCenterName && txnCenterName.includes(viewName)) return true;

                    return false;
                });
            }

            // 1b. Filter by Active Status (Operational Data for List & Pending)
            const activeData = rawCenterData.filter(txn => ['ACTIVE', 'TOKEN_PAID', 'COMPLETED'].includes(txn.status));

            setAdmissions(activeData);

            // 1c. Calculate Stats
            let totalRev = 0;
            let todayRev = 0;
            let pendingSum = 0;
            const today = new Date();

            rawCenterData.forEach(d => {
                if (['ACTIVE', 'COMPLETED'].includes(d.status)) {
                    totalRev += Number(d.totalPaid || 0);

                    if (d.payments && Array.isArray(d.payments)) {
                        d.payments.forEach(p => {
                            const pDate = p.date?.seconds ? new Date(p.date.seconds * 1000) : new Date(p.date);
                            if (pDate.getDate() === today.getDate() &&
                                pDate.getMonth() === today.getMonth() &&
                                pDate.getFullYear() === today.getFullYear()) {
                                todayRev += Number(p.amount || 0);
                            }
                        });
                    } else {
                        const txnDate = d.createdAt ? new Date(d.createdAt.seconds * 1000) : null;
                        if (txnDate && txnDate.getDate() === today.getDate() &&
                            txnDate.getMonth() === today.getMonth() &&
                            txnDate.getFullYear() === today.getFullYear()) {
                            todayRev += Number(d.totalPaid || 0);
                        }
                    }
                }
            });

            activeData.forEach(d => {
                const paid = Number(d.totalPaid || 0);
                const fee = Number(d.amount || 0);
                const due = fee - paid;
                if (due > 0) pendingSum += due;
            });

            setStats({
                revenue: totalRev,
                todayRevenue: todayRev,
                students: activeData.length,
                pending: pendingSum
            });

            // 1d. Calculate Quick Reminders
            const dueList = [];
            allData.forEach(data => {
                if (data.status !== 'ACTIVE') return;
                
                const uCenter = (data.centerId || "").trim().toUpperCase();
                const vCenter = (currentViewCenter || "").trim().toUpperCase();
                const centerName = (center?.name || "").trim().toUpperCase();

                const isVisible =
                    vCenter === 'ALL' ||
                    uCenter === vCenter ||
                    (centerName && uCenter.includes(centerName));

                if (!isVisible) return;

                const totalFee = data.amount || 0;
                const paid = data.totalPaid || 0;
                const balance = totalFee - paid;

                if (balance > 0) {
                    dueList.push({
                        id: data.id,
                        name: data.studentName,
                        phone: data.phone,
                        balance: balance,
                        daysLeft: 0
                    });
                }
            });
            setReminders(dueList.sort((a, b) => b.balance - a.balance).slice(0, 5));
            setLoading(false);
        });

        // 2. Subscribe to Approvals
        const approvalsRef = collection(db, "approvals");
        const qApprovals = query(approvalsRef, where("status", "==", "PENDING"));
        const unsubApprovals = onSnapshot(qApprovals, (snapshot) => {
            let pending = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
            pending.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));

            if (isManager) {
                pending = pending.filter(a => {
                    const pct = parseFloat(a.discountPercentage || a.discount || 0);
                    return pct <= 70;
                });
            }
            setApprovals(pending);
        }, (err) => {
            console.error("Approvals subscription error:", err);
        });

        // 3. Subscribe to Pending Users
        const usersRef = collection(db, "users");
        const qUsers = query(usersRef, where("verified", "==", false));
        const unsubUsers = onSnapshot(qUsers, (snapshot) => {
            let pendingUsers = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
            if (currentViewCenter !== 'ALL') {
                pendingUsers = pendingUsers.filter(u => sameCentre(u.centerId || u.CenterId || u.CentreId, currentViewCenter));
            }
            setPendingUsers(pendingUsers);
        }, (err) => {
            console.error("Pending users subscription error:", err);
        });

        // 4. Subscribe to Team List (only when Team tab is active)
        let unsubTeam = null;
        if (activeTab === 'TEAM') {
            const qTeam = query(usersRef);
            unsubTeam = onSnapshot(qTeam, (snapshot) => {
                const staff = snapshot.docs
                    .map(doc => {
                        const data = doc.data();
                        const rawCenterId = data.centerId || data.CenterId || data.CentreId || "";
                        return {
                            uid: doc.id,
                            ...data,
                            centerId: String(rawCenterId).trim().toUpperCase()
                        };
                    })
                    // People waiting for approval stay in the list, marked,
                    // so a Manager always sees everyone they added (Aditya,
                    // 17 Dec 2026). The profile store's own doc is not staff.
                    .filter(user => !String(user.uid).startsWith('metadata'));

                const filtered = staff.filter(u => {
                    const isTeamMember = TEAM_ROLES.includes(String(u.role || '').trim().toUpperCase());
                    const vCenter = (currentViewCenter || "").trim().toUpperCase();
                    const centerName = String(center?.name || "").trim().toUpperCase();

                    const isVisibleCenter =
                        vCenter === 'ALL' ||
                        sameCentre(u.centerId, vCenter) ||
                        (centerName && u.centerId === centerName) ||
                        (String(u.role || '').toUpperCase() === 'ACCOUNTANT' && u.centerId === "");

                    return isTeamMember && isVisibleCenter;
                });
                // Waiting for approval first, switched-off staff at the end.
                const rank = (m) => (m.verified === false ? 0 : m.isActive === false ? 2 : 1);
                setTeamMembers(filtered.sort((a, b) => rank(a) - rank(b)));
                setStaffCounts({ total: staff.length, filtered: filtered.length });
            }, (err) => {
                console.error("Team subscription error:", err);
            });
        }

        // Return unsubscribe cleanup function
        return () => {
            if (unsubAdmissions) unsubAdmissions();
            if (unsubApprovals) unsubApprovals();
            if (unsubUsers) unsubUsers();
            if (unsubTeam) unsubTeam();
        };
    }, [viewCenter, activeTab, center, isManager]);

    // Safety Checks for Rendering
    const safeStats = stats || { revenue: 0, students: 0, pending: 0 };
    const safeAdmissions = admissions || [];
    const filteredData = safeAdmissions.filter(student =>
        String(student.studentName || "").toLowerCase().includes(searchTerm.toLowerCase()) ||
        String(student.phone || "").includes(searchTerm)
    );
    const unassignedStudents = safeAdmissions.filter(s => s.status === 'ACTIVE' && !s.batchAssigned);

    const getProgramType = (program) => {
        const p = (program || "").toLowerCase();
        if (p.includes('jee')) return 'JEE';
        if (p.includes('neet')) return 'NEET';
        if (p.includes('mht') || p.includes('cet')) return 'MHT_CET';
        if (p.includes('foundation') || p.includes('8th') || p.includes('9th') || p.includes('10th')) return 'FOUNDATION';
        return 'OTHER';
    };

    const handleAssignBatch = async (studentId, batchName) => {
        if (!batchName) return;
        try {
            const docRef = doc(db, "admissions", studentId);
            await updateDoc(docRef, { batchAssigned: batchName });

            // Optimistic Update
            setAdmissions(prev => prev.map(s => s.id === studentId ? { ...s, batchAssigned: batchName } : s));

            // alert("Batch Assigned!");
        } catch (error) {
            console.error(error);
            alert("Error assigning batch");
        }
    };

    const handleCreateUser = async (e) => {
        e.preventDefault();
        setCreatingUser(true);
        try {
            // Use selected role or default to COUNSELOR
            const role = newUser.role || 'COUNSELOR';
            const centerId = isManager ? (userProfile?.centerId || center?.id) : (newUser.centerId || 'UN_COLLEGE');

            await createCounselorAccount(newUser.email, newUser.password, newUser.name, role, centerId);
            setIsAddUserModalOpen(false);
            setNewUser({ name: '', email: '', password: '', role: 'COUNSELOR', centerId: 'UN_COLLEGE' });
            alert(`${role} account created successfully!`);
            fetchData(); // Refresh list
        } catch (error) {
            console.error("Counselor Creation Error:", error);
            if (error.message && error.message.includes("auth/email-already-in-use")) {
                alert("This email is already registered. Please use a different email or ask the user to login.");
            } else {
                alert("Failed to create account. Reason: " + error.message);
            }
        }
        setCreatingUser(false);
    };


    // Two spellings of one person ("Akansha" / "akansha rawat") count as the same name.
    const sameName = (a, b) => {
        const n = (x) => String(x || '').toLowerCase().replace(/[^a-z ]/g, '').trim().split(/\s+/).filter(Boolean);
        const [x, y] = [n(a), n(b)];
        if (!x.length || !y.length) return false;
        return x.join(' ') === y.join(' ') || (x[0] === y[0] && (x.length === 1 || y.length === 1 || x[1] === y[1]));
    };

    // Team & logins: who this person may manage (same rule as the server).
    const canManage = (m) => {
        const me = String(userProfile?.role || '').toUpperCase();
        if (m.uid === (userProfile?.uid || userProfile?.id)) return false;
        if (me === 'DIRECTOR') return true;
        if (me !== 'MANAGER') return false;
        const r = String(m.role || '').toUpperCase();
        return !['DIRECTOR', 'MANAGER', 'ACCOUNTANT'].includes(r) && !!userProfile?.centerId && sameCentre(m.centerId, userProfile.centerId);
    };

    const handleUserApproval = async (uid, shouldApprove) => {
        if (!confirm(shouldApprove ? "Approve this user?" : "Reject (delete) this request?")) return;
        try {
            if (shouldApprove) {
                await approveUser(uid);
                alert("User Approved!");
            } else {
                await rejectUser(uid);
                alert("User Request Rejected");
            }
            fetchData();
        } catch (e) {
            console.error(e);
            alert("Action failed");
        }
    };

    // FRONT DESK PASSWORD MANAGER

    // Safe Date Render Helper
    const renderDate = (dateVal) => {
        if (!dateVal) return "-";
        try {
            if (dateVal.seconds) return new Date(dateVal.seconds * 1000).toLocaleDateString("en-IN");
            if (dateVal instanceof Date) return dateVal.toLocaleDateString("en-IN");
            const d = new Date(dateVal);
            return isNaN(d.getTime()) ? "-" : d.toLocaleDateString("en-IN");
        } catch (e) { return "-"; }
    };

    const [currentTime, setCurrentTime] = useState(new Date());

    // Clock Timer
    useEffect(() => {
        const timer = setInterval(() => setCurrentTime(new Date()), 60000);
        return () => clearInterval(timer);
    }, []);


    // DEBUG: EARLY RETURN
    // console.log("DirectorDashboard: PRE-RENDER CHECK");
    // console.log("Stats:", safeStats);
    // console.log("Admissions Count:", safeAdmissions.length);

    // UNCOMMENT TO DEBUG RENDER CRASH
    // return <div className="p-10 text-xl font-bold text-red-600">SAFE MODE: HOOKS OK, CRASH IN JSX</div>;
    // return <div className="p-10 text-xl font-bold text-red-600">SAFE MODE: HOOKS OK, CRASH IN JSX</div>;
    const firstName = (userProfile?.name || 'there').split(' ')[0];
    // Board L1: the new Director home. The other tabs keep the older tools.
    if (activeTab === 'OVERVIEW') {
        return <DirectorHome userProfile={userProfile} isManager={isManager} center={center} onTab={setActiveTab} />;
    }
    return (
        <div className="space-y-6">

            {/* Greeting and actions */}
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                <div>
                    <p className="text-sm text-slate-500">{currentTime.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
                    <h2 className="kap-title text-[24px] sm:text-[28px] tracking-[-0.9px] text-slate-900">{greetingFor(currentTime)}, {ic(firstName)} <span className="kap-emo kap-wave" aria-hidden="true">👋</span></h2>
                    <p className="text-sm text-slate-500 mt-1">
                        {ic(isManager ? `How ${center?.name || 'your centre'} is doing today.` : 'Admissions, collections and dues across your centres.')}
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <label className="relative flex items-center w-full sm:w-64">
                        <span className="sr-only">Search students</span>
                        <Search className="w-4 h-4 text-slate-400 absolute left-3" aria-hidden="true" />
                        <input type="text" placeholder="Search students" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)}
                            className="w-full pl-9 pr-3 min-h-[40px] rounded-full kap-glass text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
                    </label>
                    <button onClick={() => fetchData(true)} disabled={loading} title={lastSynced ? `Last synced ${lastSynced.toLocaleTimeString()}` : 'Sync'}
                        className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-full kap-glass text-xs font-[650] text-slate-600 hover:border-blue-300 hover:text-blue-800 active:scale-[.97] transition-[border-color,color,transform] duration-150 disabled:opacity-50">
                        <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> {ic(loading ? 'Syncing' : 'Sync')}
                    </button>
                    <button onClick={() => exportToCSV(formatAdmissionsForExport(filteredData), `admissions_${viewCenter}`)}
                        className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-full bg-blue-600 text-white text-xs font-[650] shadow-[0_6px_16px_rgba(44,134,208,.28)] hover:bg-blue-700 active:scale-[.97] transition-[background,transform] duration-150">
                        <Download className="w-4 h-4" /> Export CSV
                    </button>
                </div>
            </div>

            {/* Centre and section switches */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <Segmented
                    label="Section"
                    value={activeTab}
                    onChange={setActiveTab}
                    options={[
                        { value: 'OVERVIEW', label: 'Overview' },
                        ...(!isManager ? [{ value: 'COMPARE', label: 'Compare centres' }] : []),
                        { value: 'TEAM', label: 'My team' },
                        ...(!isManager ? [{ value: 'DB_TOOLS', label: 'Database tools' }] : []),
                    ]}
                />
                {!isManager && (
                    <Segmented
                        label="Centre"
                        size="sm"
                        value={viewCenter}
                        onChange={setViewCenter}
                        options={[
                            { value: 'ALL', label: 'All centres' },
                            { value: 'UN_COLLEGE', label: 'College Rd' },
                            { value: 'UN_NASHIK_RD', label: 'Nashik Rd' },
                        ]}
                    />
                )}
            </div>

            {/* CONTENT */}
            {
                activeTab === 'OVERVIEW' && (
                    <div className="space-y-6">
                        <div className={`grid grid-cols-2 ${isManager ? '' : 'xl:grid-cols-4'} gap-4`}>
                            {/* Managers do not see collection totals (Aditya, Nov 2026). */}
                            {!isManager && (<>
                                <StatCard label="Total collection" value={<Money value={safeStats.revenue} animate />} icon={Wallet} tone="blue" hint="All payments received in this view" delay={0} />
                                <StatCard label="Collected today" value={<Money value={safeStats.todayRevenue} animate />} icon={TrendingUp} tone="emerald" hint="Since midnight" delay={40} />
                            </>)}
                            <StatCard label="Admissions" value={safeStats.students || 0} icon={Users} tone="violet" hint="Students in this view" to="/staff/student-records" delay={80} />
                            <StatCard label="Pending dues" value={<Money value={safeStats.pending} animate />} icon={AlertOctagon} tone="rose" hint="Balance still to collect" to="/staff/recovery-desk" delay={120} />
                        </div>

                        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
                            <QuickLink to="/staff/leads" icon={UserCog} title="Leads CRM" text="Leads and counsellor follow-ups" tone="emerald" />
                            <QuickLink to="/staff/recovery-desk" icon={PhoneCall} title="Recovery desk" text="Overdue fees, calls and promises" tone="rose" />
                            <QuickLink to="/staff/batches" icon={LayoutDashboard} title="Batches" text="Create and manage batches" tone="violet" />
                            <QuickLink to="/staff/student-records" icon={Users} title="Student records" text="All students and exports" tone="slate" />
                        </div>

                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                            <div className="lg:col-span-2">
                                <div className="lg:col-span-2">
                                    <PerformanceReport centerFilter={viewCenter} />
                                    <CounsellorCollectionReport admissions={safeAdmissions} showTotals={!isManager} />
                                </div>
                            </div>
                            <div className="space-y-6">
                                <div className="kap-glass rounded-[18px] p-5">
                                    <h3 className="font-semibold text-slate-900 text-[15px] mb-4 flex items-center justify-between">
                                        <span>Biggest dues to chase</span>
                                        <span className="text-xs font-medium bg-rose-50 text-rose-600 px-2 py-1 rounded-md">Top 5</span>
                                    </h3>
                                    {reminders.length === 0 ? (
                                        <p className="text-sm text-gray-400 italic">No urgent dues found.</p>
                                    ) : (
                                        <div className="space-y-3">
                                            {reminders.map(r => (
                                                <div key={r.id} className="flex justify-between items-center text-sm border-b pb-2 last:border-0 last:pb-0">
                                                    <div>
                                                        <p className="font-bold text-gray-800">{ic(r.name)}</p>
                                                        <p className="text-xs text-gray-500">{ic(r.phone)}</p>
                                                    </div>
                                                    <div className="text-right">
                                                        <p className="font-bold text-red-600"><Money value={r.balance} /></p>
                                                        <a href={`https://wa.me/91${r.phone}?text=Reminder: Fees Due`} target="_blank" rel="noreferrer" className="text-[10px] text-blue-600 hover:underline">WhatsApp</a>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>

                            </div>
                        </div>

                        {/* Approvals */}
                        {(approvals || []).length > 0 && (
                            <div className="mb-8 bg-white rounded-xl shadow-sm border border-orange-200 overflow-hidden">
                                <div className="bg-orange-50 px-6 py-4 border-b border-orange-100 flex items-center gap-2">
                                    <Bell className="w-5 h-5 text-orange-600" /><h2 className="text-lg font-bold text-orange-800">Pending Requests</h2>
                                </div>
                                <div className="overflow-x-auto">
                                    <table className="w-full text-left text-sm">
                                        <thead className="bg-orange-50/50 text-orange-800"><tr><th className="p-4">Staff</th><th className="p-4">Student</th><th className="p-4">Original</th><th className="p-4">Offer</th><th className="p-4">Action</th></tr></thead>
                                        <tbody className="divide-y divide-orange-100">
                                            {approvals.map(req => (
                                                <tr key={req.id}>
                                                    <td className="p-4">{ic(req.requestedBy)}</td>
                                                    <td className="p-4 font-bold">{ic(req.studentName)}</td>
                                                    <td className="p-4 line-through"><Money value={req.originalFee} /></td>
                                                    <td className="p-4 font-bold"><Money value={req.offeredFee} /></td>
                                                    <td className="p-4 flex gap-2">
                                                        <button onClick={() => handleDecision(req.id, 'APPROVED')} className="bg-green-600 text-white p-2 rounded"><Check className="w-4 h-4" /></button>
                                                        <button onClick={() => handleDecision(req.id, 'REJECTED')} className="bg-red-600 text-white p-2 rounded"><X className="w-4 h-4" /></button>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}

                    </div>
                )
            }

            {
                activeTab === 'COMPARE' && (() => {
                    const NAME = { UN_COLLEGE: 'College Road', UN_NASHIK_RD: 'Nashik Road', PRAYAS: 'Prayaas' };
                    const max = Math.max(compStats.c1?.revenue || 0, compStats.c2?.revenue || 0) || 1;
                    const side = (code, st, tone, bar) => (
                        <div className="jb-rise rounded-[24px] p-5 flex flex-col gap-4" style={{ background: `var(--t-${tone})` }}>
                            <div className="flex items-center justify-between gap-2">
                                <select aria-label="Centre" value={code} onChange={(e) => (tone === 'blue' ? setCompC1 : setCompC2)(e.target.value)} className="jb-input !w-auto !py-2 !rounded-full text-[14px] font-extrabold">
                                    {Object.entries(NAME).map(([v, l]) => <option key={v} value={v}>{ic(l)}</option>)}
                                </select>
                                <span aria-hidden="true" className="text-[20px]"><Ico e="🏫" /></span>
                            </div>
                            <div><p className="text-[12.5px] font-bold" style={{ color: 'var(--sub)' }}>Fees collected</p><b className="text-[30px] tracking-tight"><Money value={st?.revenue} /></b></div>
                            <div className="h-[10px] rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,.55)' }}><div className="h-full rounded-full" style={{ width: `${Math.max(4, ((st?.revenue || 0) / max) * 100)}%`, background: bar, transition: 'width 1s cubic-bezier(.22,1,.36,1)' }} /></div>
                            <div className="grid grid-cols-3 gap-3 text-[12.5px]">
                                <div><p style={{ color: 'var(--sub)' }}>Admissions</p><b className="text-[18px]">{ic(st?.students || 0)}</b></div>
                                <div><p style={{ color: 'var(--sub)' }}>Average fee</p><b className="text-[16px]"><Money value={st?.avgTicket} /></b></div>
                                <div><p style={{ color: 'var(--sub)' }}>Still to pay</p><b className="text-[16px]"><Money value={st?.pending} /></b></div>
                            </div>
                        </div>
                    );
                    return (
                        <div className="flex flex-col gap-4">
                            <div className="grid md:grid-cols-2 gap-4">
                                {side(compC1, compStats.c1, 'blue', 'var(--ink)')}
                                {side(compC2, compStats.c2, 'butter', 'var(--coral)')}
                            </div>
                            {((compStats.c1?.revenue || 0) + (compStats.c2?.revenue || 0)) === 0 && <JCard><JEmpty emoji="📊">No fees collected in either centre for this period yet.</JEmpty></JCard>}
                        </div>
                    );
                })()
            }
            {
                activeTab === 'BATCHES' && (
                    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
                        {['JEE', 'NEET', 'MHT_CET', 'FOUNDATION'].map(section => {
                            const sectionStudents = unassignedStudents.filter(s => getProgramType(s.program) === section);
                            if (sectionStudents.length === 0) return null;
                            return (
                                <div key={section} className="kap-glass rounded-[18px] overflow-hidden">
                                    <div className="bg-gray-50 px-6 py-4 border-b border-gray-200"><h3 className="font-bold text-gray-800">{ic(section)} Batch Allocation</h3></div>
                                    <table className="w-full text-left text-sm">
                                        <thead className="bg-white text-gray-500 uppercase text-xs"><tr><th className="p-4">Student</th><th className="p-4">Counselor</th><th className="p-4">Course</th><th className="p-4">Date</th><th className="p-4">Assign</th></tr></thead>
                                        <tbody className="divide-y divide-gray-100">
                                            {sectionStudents.map(s => (
                                                <tr key={s.id}>
                                                    <td className="p-4 font-bold">{ic(s.studentName)}</td><td className="p-4 text-gray-500 font-medium">{ic(s.bookedBy || "N/A")}</td><td className="p-4 text-gray-500">{ic(s.program)}</td><td className="p-4 text-gray-400">{renderDate(s.createdAt)}</td>
                                                    <td className="p-4 flex gap-2">
                                                        <select id={`batch-select-${s.id}`} className="border rounded p-2 text-xs">
                                                            <option value="">-- Select --</option>
                                                            <option value={`${section}-A (Morning)`}>{ic(section)}-A (Morning)</option>
                                                            <option value={`${section}-B (Evening)`}>{ic(section)}-B (Evening)</option>
                                                            <option value={`${section}-Repeater`}>{ic(section)}-Repeater</option>
                                                        </select>
                                                        <button onClick={() => handleAssignBatch(s.id, document.getElementById(`batch-select-${s.id}`).value)} className="bg-blue-600 text-white px-3 py-1 rounded text-xs font-bold">Assign</button>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )
                        })}
                        {unassignedStudents.length === 0 && (
                            <div className="p-10 text-center text-gray-500 bg-white rounded-xl border border-dashed"><CheckCircle className="w-10 h-10 mx-auto text-green-500 mb-2" /><p>All students have been assigned!</p></div>
                        )}
                    </div>
                )
            }

            {
                activeTab === 'TEAM' && (
                    <div className="animate-in fade-in duration-300">
                        <div className="flex justify-between items-center mb-6">
                            <div>
                                <h2 className="jb-h text-[22px]">My team</h2>
                                <p className="text-[13px]" style={{ color: 'var(--muted)' }}>Who can sign in, their role and centre.</p>
                            </div>
                            <div className="flex gap-2">
                                {/* ADD STAFF BUTTON (Restored) */}
                                {['DIRECTOR', 'MANAGER'].includes(String(userProfile?.role || '').toUpperCase()) && (
                                    <button
                                        onClick={() => setIsAddUserModalOpen(true)}
                                        className="jb-act jb-act-ink"
                                    >
                                        ＋ Add staff login
                                    </button>
                                )}
                            </div>
                        </div>

                        {pendingUsers.length > 0 && (
                            <JCard title="🙋 Waiting for your approval" sub={`${pendingUsers.length} new sign-ups`} className="mb-4">
                                <ul className="flex flex-col gap-2">
                                    {pendingUsers.map(u => (
                                        <li key={u.uid} className="flex flex-wrap items-center gap-3 p-3 rounded-2xl" style={{ background: 'var(--t-butter)' }}>
                                            <JAvatar name={u.name} size={38} />
                                            <div className="flex-1 min-w-0"><b className="block text-[14px] truncate">{ic(u.name)}</b><span className="block text-[12px] truncate" style={{ color: 'var(--sub)' }}>{ic(u.email)} · wants {String(u.role || '').replace(/_/g, ' ').toLowerCase()} · {ic(u.centerId || 'no centre')}</span>{(() => { const same = teamMembers.find(m => m.uid !== u.uid && m.verified !== false && sameName(m.name, u.name)); return same ? <span className="block text-[12px] font-bold mt-0.5" style={{ color: 'var(--late)' }}>Already in the team as {ic(same.name)} ({ic(same.email)}). Approving makes a second login. Reject this and reset their password instead.</span> : null; })()}</div>
                                            <button type="button" onClick={() => handleUserApproval(u.uid, true)} className="jb-act jb-act-ink !py-1.5">Approve</button>
                                            <button type="button" onClick={() => handleUserApproval(u.uid, false)} className="jb-act !py-1.5" style={{ background: 'var(--t-coral)' }}>Reject</button>
                                        </li>
                                    ))}
                                </ul>
                            </JCard>
                        )}

                        <JCard pad={8}>
                            {teamMembers.length === 0 ? <JEmpty emoji="👥">No team members found.</JEmpty> : (
                                <ul className="flex flex-col">
                                    {teamMembers.map((member, k) => (
                                        <li key={member.uid} className="jb-rise flex items-center gap-3 px-4 py-3" style={{ borderTop: k ? '1px solid var(--track)' : 'none', animationDelay: `${Math.min(k, 8) * 30}ms` }}>
                                            <JAvatar name={member.name} size={38} />
                                            <div className="flex-1 min-w-0" style={{ opacity: member.isActive === false ? .55 : 1 }}><b className="block text-[14px] truncate">{ic(member.name)}{member.isActive === false && <span className="ml-2 text-[11px] font-bold px-2 py-0.5 rounded-full align-middle" style={{ background: 'var(--t-coral)' }}>Switched off</span>}{member.verified === false && member.isActive !== false && <span className="ml-2 text-[11px] font-bold px-2 py-0.5 rounded-full align-middle" style={{ background: 'var(--t-butter)' }}>Waiting for approval</span>}</b><span className="block text-[12px] truncate" style={{ color: 'var(--muted)' }}>{ic(member.email)}</span></div>
                                            <span className="hidden sm:inline text-[11.5px] font-bold px-2.5 py-1 rounded-full" style={{ background: { DIRECTOR: 'var(--t-lilac)', MANAGER: 'var(--t-blue)', ACCOUNTANT: 'var(--t-sage)', COUNSELLOR: 'var(--t-butter)' }[String(member.role || '').toUpperCase()] || 'var(--cream)' }}>{String(member.role || '').length <= 3 ? String(member.role).toUpperCase() : String(member.role || '').replace(/_/g, ' ').toLowerCase().replace(/^\w/, c => c.toUpperCase())}</span>
                                            <span className="hidden md:inline w-[120px] text-[12.5px] font-semibold" style={{ color: 'var(--muted)' }}>{ic(({ UN_COLLEGE: 'College Road', UN_NASHIK_RD: 'Nashik Road', PRAYAS: 'Prayaas' })[member.centerId] || member.centerId || '—')}</span>
                                            {member.verified === false && member.isActive !== false && canManage(member) && <button type="button" onClick={() => handleUserApproval(member.uid, true)} className="jb-act jb-act-ink !py-1.5">Approve</button>}
                                            {canManage(member) && <button type="button" onClick={() => setEditOf(member)} aria-label={`Edit ${member.name}: name, role, centre`} title="Edit name, role, centre" className="w-8 h-8 rounded-full grid place-items-center text-[13px]" style={{ background: 'var(--cream)' }}><Ico e="✏" /></button>}
                                            {canManage(member) && <button type="button" onClick={() => setLoginOf(member)} aria-label={`Login of ${member.name}: password, email, switch off`} title="Password, email, switch off" className="w-8 h-8 rounded-full grid place-items-center text-[13px]" style={{ background: 'var(--cream)' }}><Ico e="🔐" /></button>}
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </JCard>
                    </div>
                )
            }

            {
                activeTab === 'DB_TOOLS' && !isManager && (
                    <div className="kap-glass rounded-[18px] p-6 animate-in fade-in duration-300">
                        <div className="flex items-center gap-3 mb-6">
                            <div className="p-3 bg-indigo-50 text-indigo-600 rounded-xl"><Shield className="w-6 h-6 animate-pulse" /></div>
                            <div>
                                <h2 className="text-xl font-bold text-slate-800 font-sans">Database & Roll Number Reconciler</h2>
                                <p className="text-slate-500 text-xs mt-1">How roll numbers are assigned and kept unique.</p>
                            </div>
                        </div>

                        <div className="bg-slate-50 border border-slate-200 p-6 rounded-2xl max-w-xl space-y-2">
                            <h3 className="font-bold text-sm text-slate-700 uppercase">Roll numbers are permanent</h3>
                            <p className="text-xs text-slate-500 leading-relaxed font-sans">
                                A roll number is also the student&apos;s enrollment number in KAP Connect, so it is never rewritten in bulk.
                                New roll numbers are handed out in order per centre and year, and the system refuses to give one number to two students.
                                To check existing records for duplicates, ask your developer to run the roll-number scan.
                            </p>
                        </div>
                    </div>
                )
            }

            {editOf && <EditStaffSheet member={teamMembers.find(m => m.uid === editOf.uid) || editOf} isManager={isManager} editorUid={userProfile?.uid || userProfile?.id} onClose={() => setEditOf(null)} />}
            {loginOf && <LoginSheet member={teamMembers.find(m => m.uid === loginOf.uid) || loginOf} onClose={() => setLoginOf(null)} canSwitch={!isManager} />}
            {
                isAddUserModalOpen && (
                    <Layer><div className="fixed inset-0 flex items-center justify-center z-[80] p-4" style={{ background: 'rgba(20,28,22,.42)', backdropFilter: 'blur(4px)' }} onClick={e => { if (e.target === e.currentTarget) setIsAddUserModalOpen(false); }} role="dialog" aria-modal="true" aria-label="Add a staff login">
                        <div className="w-full max-w-md overflow-hidden" style={{ background: 'var(--panel, #fff)', borderRadius: 24, boxShadow: '0 24px 60px rgba(29,42,34,.18)' }}>
                            <div className="px-6 pt-6 pb-1 flex justify-between items-start gap-3"><div><h3 className="font-extrabold text-[20px]" style={{ letterSpacing: '-.02em' }}>Add a staff login</h3><p className="text-[13px] mt-0.5" style={{ color: 'var(--muted)' }}>They sign in with this email and password.</p></div><button type="button" aria-label="Close" className="w-9 h-9 rounded-full grid place-items-center shrink-0" style={{ background: 'var(--cream)' }} onClick={() => setIsAddUserModalOpen(false)}><X className="w-4 h-4" /></button></div>
                            <form onSubmit={handleCreateUser} className="px-6 pt-4 pb-6 space-y-3.5">
                                <div><label className="block text-[12px] font-bold mb-1.5" style={{ color: 'var(--muted)' }}>Name</label><input required className="jb-input" value={newUser.name} onChange={e => setNewUser({ ...newUser, name: e.target.value })} /></div>
                                <div><label className="block text-[12px] font-bold mb-1.5" style={{ color: 'var(--muted)' }}>Email</label><input type="email" required className="jb-input" value={newUser.email} onChange={e => setNewUser({ ...newUser, email: e.target.value })} /></div>
                                <div>
                                    <label className="block text-[12px] font-bold mb-1.5" style={{ color: 'var(--muted)' }}>Role</label>
                                    <select
                                        className="jb-input"
                                        value={newUser.role || 'COUNSELOR'}
                                        onChange={e => setNewUser({ ...newUser, role: e.target.value })}
                                    >
                                        <option value="COUNSELOR">Counsellor</option>
                                        <option value="FRONT_DESK">Front Desk</option>
                                        <option value="BDE">BDE</option>
                                        <option value="ACCOUNTANT">Accountant</option>
                                        <option value="RECOVERY">Recovery</option>
                                        <option value="TELECALLER">Telecaller</option>
                                        <option value="INVENTORY">Inventory</option>
                                        {!isManager && <option value="MANAGER">Manager</option>}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-[12px] font-bold mb-1.5" style={{ color: 'var(--muted)' }}>Centre</label>
                                    <select
                                        className="jb-input"
                                        value={isManager ? (userProfile?.centerId || 'UN_COLLEGE') : (newUser.centerId || 'UN_COLLEGE')}
                                        onChange={e => setNewUser({ ...newUser, centerId: e.target.value })}
                                        disabled={isManager} // Mangers can only add to their center
                                    >
                                        <option value="UN_COLLEGE">College Road</option>
                                        <option value="UN_NASHIK_RD">Nashik Road</option>
                                    </select>
                                </div>
                                <div><label className="block text-[12px] font-bold mb-1.5" style={{ color: 'var(--muted)' }}>Password</label><input required minLength="6" className="jb-input" value={newUser.password} onChange={e => setNewUser({ ...newUser, password: e.target.value })} /></div>
                                <button type="submit" disabled={creatingUser} className="jb-act jb-act-ink w-full justify-center !py-3 mt-1 disabled:opacity-60">{ic(creatingUser ? 'Creating...' : 'Create login')}</button>
                            </form>
                        </div>
                    </div></Layer>
                )
            }


            {
                isBDEModalOpen && (
                    <BDEManager
                        onClose={() => setIsBDEModalOpen(false)}
                        preselectedCenterId={isManager ? center?.id : null}
                    />
                )
            }

            {selectedStudent && <StudentManager student={selectedStudent} onClose={() => setSelectedStudent(null)} refreshData={fetchData} userProfile={userProfile} />}

        </div >
    );
};
export default DirectorDashboard;
