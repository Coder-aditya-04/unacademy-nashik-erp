import React, { useState, useEffect, Suspense } from 'react';
import { lazyPage } from './utils/freshBuild';
import { setScopeUser } from './services/scope';
import { resetForUser } from './services/cacheService';
import { HashRouter, Routes, Route, Link, Navigate, useLocation } from 'react-router-dom';
import { normaliseRole } from './utils/navItems';
import { getAuth, onAuthStateChanged, signOut } from 'firebase/auth';
import { getFirestore, doc, getDoc, getDocFromCache } from 'firebase/firestore'; // New imports
import { monitorSession, forgetConfirmedSession } from './services/sessionService'; // Import Session Monitor

// Pages
import PublicHome from './pages/PublicHome';
const CounsellorDashboard = lazyPage(() => import('./pages/CounsellorDashboard'));
const Leaderboard = lazyPage(() => import('./modules/perf/Leaderboard'));
const TeamChat = lazyPage(() => import('./modules/chat/TeamChat'));
const FrontDeskDashboard = lazyPage(() => import('./pages/FrontDeskDashboard'));
const MainCalculator = lazyPage(() => import('./pages/MainCalculator'));
const MissedCalls = lazyPage(() => import('./modules/tele/MissedCalls'));
const DirectorDashboard = lazyPage(() => import('./pages/DirectorDashboard'));
// Import
const CollegeTieUps = lazyPage(() => import('./modules/accounts/pages/CollegeTieUps'));
const FeeStructureManager = lazyPage(() => import('./modules/accounts/pages/FeeStructureManager'));
const AccountantDashboard = lazyPage(() => import('./modules/accounts/pages/AccountantDashboard'));
const ReceiptPage = lazyPage(() => import('./modules/students/ReceiptPage'));
const TeleHome = lazyPage(() => import('./modules/tele/TeleHome'));
const TeleQueue = lazyPage(() => import('./modules/tele/TeleQueue'));
const CalendarPage = lazyPage(() => import('./modules/crm/CalendarPage'));
const CampaignsPage = lazyPage(() => import('./modules/crm/CampaignsPage'));
const RefundsPage = lazyPage(() => import('./modules/accounts/RefundsPage'));
const LeadsHome = lazyPage(() => import('./modules/crm/LeadsHome'));
const BdeHome = lazyPage(() => import('./modules/crm/BdeHome'));
const LeadDetails = lazyPage(() => import('./modules/crm/pages/LeadDetails'));
import Login from './pages/Login';
import { Capacitor } from '@capacitor/core';
const AppStart = lazyPage(() => import('./pages/AppStart'));
const RegisterDetails = lazyPage(() => import('./pages/RegisterDetails'));
const PendingApproval = lazyPage(() => import('./pages/PendingApproval'));
const BatchesPage = lazyPage(() => import('./modules/batches/BatchesPage'));
const BatchDetails = lazyPage(() => import('./modules/admin/pages/BatchDetails'));
const StudentRecords = lazyPage(() => import('./pages/StudentRecords'));
const UserProfile = lazyPage(() => import('./pages/UserProfile'));
const MyDayPage = lazyPage(() => import('./modules/myday/MyDayPage'));
const StudentProfile = lazyPage(() => import('./modules/students/StudentProfile'));


const FinalizeAdmission = lazyPage(() => import('./modules/accounts/pages/FinalizeAdmission'));
const TakeAdmission = lazyPage(() => import('./modules/crm/components/AdmissionForm'));
const MyAdmissions = lazyPage(() => import('./modules/crm/components/MyAdmissions'));
const FeeRecovery = lazyPage(() => import('./modules/accounts/pages/FeeRecovery'));
const RecoveryDashboard = lazyPage(() => import('./modules/recovery/pages/RecoveryDashboard'));
const InventoryHome = lazyPage(() => import('./modules/inventory/InventoryHome'));
const IdCard = lazyPage(() => import('./modules/inventory/IdCard'));

// Config
import { CENTERS } from './utils/centers';
import { MoneyVisibilityProvider } from './components/Money';
import { AcademicYearProvider } from './components/AcademicYear';
import StaffShell from './components/shell/StaffShell';
import { Ico, ic } from './components/Ico';

// Wrapper for Internal Staff Pages
// Shown when a role opens a page it can't use.
const NoAccess = () => (
  <div className="max-w-md mx-auto mt-10 jb-card jb-rise text-center" style={{ padding: 28 }}>
    <span className="w-16 h-16 rounded-full inline-flex items-center justify-center text-[30px]" style={{ background: 'var(--t-butter)' }} aria-hidden="true"><Ico e="🔒" /></span>
    <h2 className="jb-h text-[22px] mt-4">This page isn't for your role</h2>
    <p className="text-[14px] mt-1" style={{ color: 'var(--muted)' }}>Ask your manager if you need it.</p>
    <Link to="/staff/dashboard" className="jb-act jb-act-ink inline-flex mt-5" style={{ padding: '11px 18px', fontSize: 14 }}>Go to my home</Link>
  </div>
);

// A telecaller's own pages. Anything else (an enquiry on Admissions, the
// admission form) goes back to the calling queue (Aditya, 2 Jan 2027).
const TELECALLER_PAGES = ['/staff/dashboard', '/staff/tele/queue', '/staff/leaderboard', '/staff/missed-calls', '/staff/my-day', '/staff/chat', '/staff/profile'];

const StaffLayout = ({ children, user, userProfile, handleLogout, currentCenter, setCurrentCenter }) => {
  const { pathname } = useLocation();
  // SECURITY FIX: Explicitly handle unauthenticated state to prevent unauthorized access
  if (!user) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-gray-50">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-red-600 mb-2">Access Denied</h2>
          <p className="text-gray-600 mb-6">Please log in to access the portal.</p>
          <Navigate to="/login" replace />
          <Link to="/login" className="text-blue-600 hover:underline">Go to Login Page</Link>
        </div>
      </div>
    );
  }

  // SECURITY FIX: Redirect users with deleted profiles or who need registration to register-details
  if (!userProfile) {
    return <Navigate to="/register-details" replace />;
  }

  // SECURITY FIX: Redirect unverified/pending accounts to pending-approval page
  if (userProfile.verified === false) {
    return <Navigate to="/pending-approval" replace />;
  }

  // Switched off in Team & logins (left the institute): no staff pages.
  if (userProfile.isActive === false) {
    return (
      <div className="max-w-md mx-auto mt-16 jb-card jb-rise text-center" style={{ padding: 28 }}>
        <span className="w-16 h-16 rounded-full inline-flex items-center justify-center text-[30px]" style={{ background: 'var(--t-coral)' }} aria-hidden="true"><Ico e="🔒" /></span>
        <h2 className="jb-h text-[22px] mt-4">This login is switched off</h2>
        <p className="text-[14px] mt-1" style={{ color: 'var(--muted)' }}>Ask your Manager or the Director if you still work here.</p>
        <button type="button" onClick={handleLogout} className="jb-act jb-act-ink inline-flex mt-5" style={{ padding: '11px 18px', fontSize: 14 }}>Sign out</button>
      </div>
    );
  }

  const role = userProfile?.role?.toUpperCase();
  const isDirector = role === 'DIRECTOR';
  if (role === 'TELECALLER' && !TELECALLER_PAGES.includes(pathname.replace(/\/+$/, ''))) return <Navigate to="/staff/tele/queue" replace />;

  return (
    // Every role has the academic-year picker (Aditya, 14 Dec 2026). Director,
    // Manager and Accounts start on the current session; the others start on
    // "All sessions" because their students and leads span years.
    <AcademicYearProvider key={role} canPick startAll={!(isDirector || ['MANAGER', 'ACCOUNTANT'].includes(role))}>
      <StaffShell userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
        <MoneyVisibilityProvider maskable={isDirector}>
          {ic(children)}
        </MoneyVisibilityProvider>
      </StaffShell>
    </AcademicYearProvider>
  );
};

function App() {
  const auth = getAuth();
  const db = getFirestore();
  const [user, setUser] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [currentCenter, setCurrentCenter] = useState(CENTERS.UN_COLLEGE); // Default center

  useEffect(() => {
    // Old builds could store a hand-made profile in the browser that skipped
    // the approval checks. Profiles now come only from Firestore.
    try { localStorage.removeItem("user_profile_override"); } catch { /* storage blocked */ }

    const applyProfile = (profile, currentUser) => {
      // CRITICAL FIX: Inject the UID into the profile object so it can be used for queries
      setScopeUser(profile);
      setUserProfile({ ...profile, uid: currentUser.uid, id: currentUser.uid });

      // Set current center based on user's assigned center, or default
      let assignedCenterId = profile.centerId || profile.CenterId || "";

      // Normalize
      assignedCenterId = assignedCenterId.trim().toUpperCase();

      // Handle Alias / Typo Fixes
      if (assignedCenterId === "PRAYAAS" || assignedCenterId === "PRAYAS_EDU") {
        assignedCenterId = "PRAYAS";
      }

      if (assignedCenterId && CENTERS[assignedCenterId]) {
        setCurrentCenter(CENTERS[assignedCenterId]);
      } else {
        console.warn(`Center ID '${assignedCenterId}' not found in configuration. Defaulting to College Rd.`);
        setCurrentCenter(CENTERS.UN_COLLEGE); // Fallback to a default center
      }
    };

    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      // A different login in this tab starts with empty lists (see cacheService).
      resetForUser(currentUser?.uid);
      if (!currentUser) { setScopeUser(null); forgetConfirmedSession(); }
      if (currentUser) {
        setUser(currentUser);
        const userDocRef = doc(db, 'users', currentUser.uid);
        // A weak network used to leave the app on "Loading" for good when this
        // one read failed. Try a few times, then say so with a button.
        let docSnap = null;
        // The Android app opens with the profile saved on the phone, then checks
        // it with the server below. Waiting for the server first left staff on
        // "Loading" for seconds on mobile data (25 Dec 2026). Only a login that
        // was allowed in last time; the server's answer replaces it either way.
        let saved = null;
        if (Capacitor.isNativePlatform()) {
          const local = await getDocFromCache(userDocRef).catch(() => null);
          if (auth.currentUser?.uid !== currentUser.uid) return;
          const d = local?.exists() ? local.data() : null;
          if (d && d.role && d.verified !== false && d.isActive !== false) {
            saved = JSON.stringify(d);
            applyProfile(d, currentUser);
            setLoading(false);
          }
        }
        for (let n = 0; !docSnap && n < 4; n += 1) {
          try { docSnap = await getDoc(userDocRef); }
          catch (e) {
            console.error('profile', e);
            if (n < 3) await new Promise(r => setTimeout(r, 1500 * (n + 1)));
          }
          if (auth.currentUser?.uid !== currentUser.uid) return; // signed out or switched meanwhile
        }
        if (!docSnap && saved) return; // no server just now: carry on with the saved profile
        if (!docSnap) { setLoadFailed(true); setLoading(false); return; }
        setLoadFailed(false);
        if (docSnap.exists()) {
          // Unchanged since the saved copy: keep it, so the page is not drawn twice.
          if (saved !== JSON.stringify(docSnap.data())) applyProfile(docSnap.data(), currentUser);
        } else {

          setUserProfile(null);
          setCurrentCenter(CENTERS.UN_COLLEGE); // Fallback if no profile
        }
      } else {
        setUser(null);
        setUserProfile(null);
        setCurrentCenter(CENTERS.UN_COLLEGE); // Reset center on logout
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, [auth, db]);

  // Sign this browser out when its login is removed in My profile > Signed-in
  // devices. Nothing else here may sign anyone out: a missing record is saved
  // again instead (see monitorSession).
  useEffect(() => {
    if (!user) return undefined;
    return monitorSession(user.uid, () => {
      if (auth.currentUser?.uid !== user.uid) return; // already out, or someone else signed in
      alert("Your session has been terminated from another device.");
      signOut(auth).then(() => {
        setUser(null);
        setUserProfile(null);
        window.location.href = '/#/login';
      });
    });
  }, [user, auth]);

  const handleLogout = () => {
    signOut(auth).then(() => {
      // Sign-out successful.
      setUser(null);
      setUserProfile(null);
      setCurrentCenter(CENTERS.UN_COLLEGE); // Reset center on logout
      console.log("User signed out");
    }).catch((error) => {
      // An error happened.
      console.error("Error signing out:", error);
    });
  };




  if (loading) return <div className="h-screen flex items-center justify-center">Loading KAP System...</div>;
  if (loadFailed) return (
    <div className="h-screen flex flex-col items-center justify-center gap-4 p-6 text-center" role="alert">
      <p className="text-[17px] font-bold">Could not reach the ERP</p>
      <p className="text-[14px]">Your login is fine. Check the internet on this device, then try again.</p>
      <button type="button" onClick={() => window.location.reload()} className="jb-act jb-act-ink">Try again</button>
    </div>
  );

  return (
    <HashRouter>
      {/* Staff pages load on demand, so the public site downloads only what it shows. */}
      <Suspense fallback={<div className="h-screen flex items-center justify-center">Loading...</div>}>
      <Routes>
        {/* The Android app is only the staff ERP: no public website in it. */}
        <Route path="/" element={Capacitor.isNativePlatform() ? <AppStart user={user} /> : <PublicHome />} />
        <Route path="/login" element={<Login />} />
        <Route path="/welcome" element={<AppStart user={user} preview />} />
        <Route path="/register-details" element={<RegisterDetails />} />
        <Route path="/pending-approval" element={<PendingApproval />} />

        {/* PROTECTED ROUTES */}
        <Route path="/staff/dashboard" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>

            {(userProfile?.role?.toUpperCase() === 'DIRECTOR' || userProfile?.role?.toUpperCase() === 'MANAGER') ? (
              <DirectorDashboard center={currentCenter} isManager={userProfile?.role?.toUpperCase() === 'MANAGER'} userProfile={userProfile} />
            ) : (userProfile?.role?.toUpperCase() === 'ACCOUNTANT') ? (
              <AccountantDashboard userProfile={userProfile} />
            ) : (userProfile?.role?.toUpperCase() === 'FRONT_DESK') ? (
              // Explicit Redirection for Front Desk to prevent unauthorized access to Counsellor Dashboard logic
              <Navigate to="/staff/front-desk" replace />
            ) : (userProfile?.role?.toUpperCase() === 'BDE') ? (
              <BdeHome userProfile={userProfile} />
            ) : (userProfile?.role?.toUpperCase() === 'RECOVERY') ? (
              <RecoveryDashboard userProfile={userProfile} />
            ) : (userProfile?.role?.toUpperCase() === 'TELECALLER') ? (
              <Navigate to="/staff/tele/queue" replace />
            ) : (userProfile?.role?.toUpperCase() === 'INVENTORY') ? (
              <Navigate to="/staff/inventory" replace />
            ) : (
              <CounsellorDashboard userProfile={userProfile} center={currentCenter} />
            )}
          </StaffLayout>
        } />

        {/* Recovery Desk for the Director (all centres) and Managers (own centre) */}
        <Route path="/staff/recovery-desk" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            {['DIRECTOR', 'MANAGER', 'RECOVERY'].includes(userProfile?.role?.toUpperCase()) ? <RecoveryDashboard userProfile={userProfile} /> : <NoAccess />}
          </StaffLayout>
        } />

        {/* NEW FRONT DESK DASHBOARD */}
        <Route path="/staff/front-desk" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            {(userProfile?.role?.toUpperCase() === 'FRONT_DESK' || userProfile?.role?.toUpperCase() === 'DIRECTOR' || userProfile?.role?.toUpperCase() === 'MANAGER') ? (
              <FrontDeskDashboard userProfile={userProfile} center={currentCenter} />
            ) : (
              <NoAccess />
            )}
          </StaffLayout>
        } />

        <Route path="/staff/calculator" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            {userProfile?.role?.toUpperCase() === 'BDE' ? <Navigate to="/staff/dashboard" replace /> : <MainCalculator center={currentCenter} userProfile={userProfile} />}
          </StaffLayout>
        } />

        {/* Old "Token calculator" (seat booking) retired 22 Nov 2026: admissions go through the fee calculator and admission form. */}
        <Route path="/staff/token" element={<Navigate to="/staff/calculator" replace />} />



        {/* CRM Route */}
        <Route path="/staff/leads" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            {/* HIDE CRM FROM FRONT DESK */}
            {userProfile?.role === 'FRONT_DESK' ? <div className="text-center p-10 text-slate-400">Access Restricted</div> : userProfile?.role?.toUpperCase() === 'RECOVERY' ? <NoAccess /> : userProfile?.role?.toUpperCase() === 'BDE' ? <Navigate to="/staff/dashboard" replace /> : <LeadsHome userProfile={userProfile} />}
          </StaffLayout>
        } />

        <Route path="/staff/leads/:id" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            {userProfile?.role === 'FRONT_DESK' ? <div className="text-center p-10 text-slate-400">Access Restricted</div> : <LeadDetails userProfile={userProfile} />}
          </StaffLayout>
        } />

        {/* Director Only Route */}
        <Route path="/staff/admin" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            {userProfile?.role === 'DIRECTOR' ? <DirectorDashboard center={currentCenter} userProfile={userProfile} /> : <NoAccess />}
          </StaffLayout>
        } />

        <Route path="/staff/batches" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            {(userProfile?.role === 'DIRECTOR' || userProfile?.role === 'MANAGER') ? <BatchesPage userProfile={userProfile} /> : <NoAccess />}
          </StaffLayout>
        } />

        <Route path="/staff/team" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            {['DIRECTOR', 'MANAGER'].includes(userProfile?.role?.toUpperCase()) ? <DirectorDashboard key="team" center={currentCenter} isManager={userProfile?.role?.toUpperCase() === 'MANAGER'} userProfile={userProfile} initialTab="TEAM" /> : <NoAccess />}
          </StaffLayout>
        } />

        <Route path="/staff/batches/:id" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            {(userProfile?.role === 'DIRECTOR' || userProfile?.role === 'MANAGER') ? <BatchDetails /> : <NoAccess />}
          </StaffLayout>
        } />

        <Route path="/staff/accounts" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            {(userProfile?.role === 'ACCOUNTANT' || userProfile?.role === 'DIRECTOR') ? <AccountantDashboard userProfile={userProfile} /> : <NoAccess />}
          </StaffLayout>
        } />

        <Route path="/staff/recovery" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            {(userProfile?.role === 'ACCOUNTANT' || userProfile?.role === 'DIRECTOR' || userProfile?.role === 'MANAGER') ? <FeeRecovery userProfile={userProfile} /> : <NoAccess />}
          </StaffLayout>
        } />

        <Route path="/staff/tie-ups" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            {(userProfile?.role === 'ACCOUNTANT' || userProfile?.role === 'DIRECTOR') ? <CollegeTieUps userProfile={userProfile} /> : <NoAccess />}
          </StaffLayout>
        } />

        <Route path="/staff/fees" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            {(userProfile?.role === 'ACCOUNTANT' || userProfile?.role === 'DIRECTOR') ? <FeeStructureManager userProfile={userProfile} /> : <NoAccess />}
          </StaffLayout>
        } />

        <Route path="/staff/admission/:id" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            <FinalizeAdmission userProfile={userProfile} />
          </StaffLayout>
        } />

        <Route path="/staff/take-admission" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            {userProfile?.role?.toUpperCase() === 'BDE' ? <Navigate to="/staff/dashboard" replace /> : <TakeAdmission userProfile={userProfile} currentCenter={currentCenter} />}
          </StaffLayout>
        } />

        <Route path="/staff/my-admissions" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            <MyAdmissions userProfile={userProfile} />
          </StaffLayout>
        } />

        <Route path="/staff/student-records" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            {(userProfile?.role === 'DIRECTOR' || userProfile?.role === 'MANAGER') ?
              <StudentRecords center={currentCenter} isManager={userProfile?.role === 'MANAGER'} userProfile={userProfile} />
              : <NoAccess />}
          </StaffLayout>
        } />

        <Route path="/staff/chat" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            <TeamChat userProfile={userProfile} />
          </StaffLayout>
        } />

        <Route path="/staff/my-day" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            <MyDayPage userProfile={userProfile} />
          </StaffLayout>
        } />

        <Route path="/staff/student/:id" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            <StudentProfile userProfile={userProfile} />
          </StaffLayout>
        } />

        <Route path="/staff/receipt/:id/:n" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            <ReceiptPage />
          </StaffLayout>
        } />

        <Route path="/staff/inventory" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            {['INVENTORY', 'DIRECTOR', 'MANAGER'].includes(normaliseRole(userProfile?.role)) ? <InventoryHome userProfile={userProfile} /> : <NoAccess />}
          </StaffLayout>
        } />
        <Route path="/staff/id-card/:id" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            {['INVENTORY', 'DIRECTOR', 'MANAGER'].includes(normaliseRole(userProfile?.role)) ? <IdCard userProfile={userProfile} /> : <NoAccess />}
          </StaffLayout>
        } />

        <Route path="/staff/hostel-receipt/:id/:n" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            <ReceiptPage hostel />
          </StaffLayout>
        } />

        <Route path="/staff/tele/queue" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            {['TELECALLER', 'COUNSELLOR', 'MANAGER', 'DIRECTOR'].includes(normaliseRole(userProfile?.role)) ? <TeleQueue userProfile={userProfile} /> : <NoAccess />}
          </StaffLayout>
        } />

        <Route path="/staff/missed-calls" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            {['TELECALLER', 'COUNSELLOR', 'MANAGER', 'DIRECTOR'].includes(normaliseRole(userProfile?.role)) ? <MissedCalls userProfile={userProfile} /> : <NoAccess />}
          </StaffLayout>
        } />

        <Route path="/staff/leaderboard" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            {['TELECALLER', 'COUNSELLOR', 'MANAGER', 'DIRECTOR'].includes(normaliseRole(userProfile?.role)) ? <Leaderboard userProfile={userProfile} /> : <NoAccess />}
          </StaffLayout>
        } />

        <Route path="/staff/tele" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            {['DIRECTOR', 'MANAGER'].includes(normaliseRole(userProfile?.role)) ? <TeleHome userProfile={userProfile} /> : <NoAccess />}
          </StaffLayout>
        } />

        <Route path="/staff/calendar" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            {['DIRECTOR', 'MANAGER', 'COUNSELLOR'].includes(normaliseRole(userProfile?.role)) ? <CalendarPage userProfile={userProfile} center={currentCenter} /> : <NoAccess />}
          </StaffLayout>
        } />

        <Route path="/staff/refunds" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            {['DIRECTOR', 'MANAGER', 'ACCOUNTANT', 'COUNSELLOR'].includes(normaliseRole(userProfile?.role)) ? <RefundsPage userProfile={userProfile} /> : <NoAccess />}
          </StaffLayout>
        } />

        <Route path="/staff/campaigns" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            {['DIRECTOR', 'MANAGER'].includes(normaliseRole(userProfile?.role)) ? <CampaignsPage userProfile={userProfile} /> : <NoAccess />}
          </StaffLayout>
        } />

        <Route path="/staff/profile" element={
          <StaffLayout user={user} userProfile={userProfile} handleLogout={handleLogout} currentCenter={currentCenter} setCurrentCenter={setCurrentCenter}>
            <UserProfile userProfile={userProfile} />
          </StaffLayout>
        } />

        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
      </Suspense>
    </HashRouter>
  );
}

export default App;
