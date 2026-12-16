import { canExport } from '../../../utils/canExport';
import React, { useEffect, useState } from 'react';
import { db } from '../../../firebase';
import { doc, getDoc, updateDoc, arrayUnion, increment, Timestamp, deleteDoc, serverTimestamp, runTransaction } from 'firebase/firestore';
import { subscribeAdmissions } from '../../../services/cacheService';
import { useAcademicYear } from '../../../components/AcademicYear';
import AccountsHome from '../AccountsHome';
import { admissionSession } from '../../../utils/academicYear';
import {
    Search, CheckCircle, Clock, FileText, TrendingUp, Calendar, School, ArrowRight, Printer,
    Building2, Download, Filter, Wallet, AlertCircle,
    Smartphone, Banknote, FileSignature, QrCode, Landmark, Terminal, MoreHorizontal, CreditCard,
    Trash2, Edit, Save, X
} from 'lucide-react';
import { Tile, Seg, Avatar } from '../../../components/j';
import { useNavigate } from 'react-router-dom';
import StudentManager from '../../../components/StudentManager';
import StudentAcademicProfile from '../../../components/StudentAcademicProfile';
import { CENTERS } from '../../../utils/centers';
import { Ico, ic } from '../../../components/Ico';

// One place that sorts a payment mode into the ledger's buckets, used by the
// totals and by the lists (so clicking a mode card lists the same payments).
const payCat = (mode) => {
    const m = String(mode || '').toUpperCase();
    if (m.includes('CASH')) return 'CASH';
    if (m.includes('CHEQUE')) return 'CHEQUE';
    if (m.includes('RTGS') || m.includes('NEFT') || (m.includes('KAP') && m.includes('ONLINE'))) return 'KAPONLINE';
    if (m.includes('KAP') || m.includes('AXIS')) return 'KAPQR';
    if (m.includes('UJJIVAN') || m.includes('UJAN')) return 'UJJIVANQR';
    if (m.includes('POS') || m.includes('SWIPE')) return 'PosSHS';
    if (m.includes('CARD') || m.includes('SHS') || m.includes('NETBANKING')) return 'SHSONLINE';
    if (m.includes('UPI') || m.includes('ONLINE') || m.includes('QR') || m.includes('GPAY') || m.includes('PAYTM') || m.includes('PHONEPE')) return 'KAPONLINE';
    return 'OTHER';
};

// Start year of the session picked in the header ('2025-26' -> 2025).
// "All sessions" falls back to the current session (Dec to Nov).
const sessionStartYear = (key) => {
    const m = /^(\d{4})-\d{2}$/.exec(String(key || ''));
    if (m) return Number(m[1]);
    const now = new Date();
    return now.getMonth() === 11 ? now.getFullYear() : now.getFullYear() - 1;
};

const periodText = (t, picked, sessionKey) => {
    const now = new Date();
    if (t === 'YEAR' && (!sessionKey || sessionKey === 'ALL')) return 'in all years';
    if (t === 'TODAY') return 'today';
    if (t === 'MONTH') return `in ${now.toLocaleString('en-IN', { month: 'long', year: 'numeric' })}`;
    if (t === 'CUSTOM_MONTH') return `in ${new Date(picked || now).toLocaleString('en-IN', { month: 'long', year: 'numeric' })}`;
    const y = sessionStartYear(sessionKey);
    const end = new Date(y + 1, 10, 30);
    return end < now ? `from 1 Dec ${y} to 30 Nov ${y + 1}` : `from 1 Dec ${y} to today`;
};

const AccountantDashboard = ({ userProfile }) => {
    const [allData, setAllData] = useState([]);
    const [loading, setLoading] = useState(true);
    const [fullTools, setFullTools] = useState(false);
    const { session: yearSession } = useAcademicYear();
    const [activeTab, setActiveTab] = useState('VERIFY'); // 'VERIFY', 'COLLECT', 'TIEUPS', 'REPORTS'
    const [searchTerm, setSearchTerm] = useState("");
    const [selectedStudent, setSelectedStudent] = useState(null);
    const [viewProfile, setViewProfile] = useState(null); // For Academic Profile View
    const [lastSynced, setLastSynced] = useState(null);
    // 'server' once Firestore's server answered; 'cache' while only the
    // browser's own copy is shown (can be one centre only); 'error' if the
    // server refused, so the totals must not be trusted.
    const [syncState, setSyncState] = useState('cache');

    // Filters
    const [timeFilter, setTimeFilter] = useState('MONTH'); // TODAY, MONTH, YEAR, CUSTOM_MONTH
    const [selectedDate, setSelectedDate] = useState(new Date()); // For Custom Month Filter
    const [centerFilter, setCenterFilter] = useState('ALL');

    const [modeFilter, setModeFilter] = useState('ALL'); // ALL, CASH, UPI, CHEQUE, OTHER
    const [limitCount, setLimitCount] = useState(20); // Pagination Limit

    const navigate = useNavigate();

    // Stats State
    const [stats, setStats] = useState({
        totalCollection: 0,
        pendingCount: 0,
        activeCount: 0,
        modes: { Cash: 0, UPI: 0, Cheque: 0, KapQR: 0, UjjivanQR: 0, PosSHS: 0, Other: 0 },
        monthlyBreakdown: [],
        centerDistribution: {},
        totalOutstanding: 0,
    });

    const duplicateKeys = React.useMemo(() => {
        const keys = new Set();
        const grouped = {};
        allData.forEach(adm => {
            if (!adm.phone || !['ACTIVE', 'TOKEN_PAID', 'COMPLETED', 'PENDING_APPROVAL'].includes(adm.status)) return;
            const phoneDigits = String(adm.phone).replace(/\D/g, '').slice(-10);
            if (!phoneDigits || phoneDigits.length < 10) return;
            
            const course = (adm.program || adm.courseInterest || adm.course || '').trim().toLowerCase();
            const name = (adm.studentName || '').trim().toLowerCase().split(' ')[0] || '';
            
            const key = `${phoneDigits}_${course}_${name}`;
            if (!grouped[key]) {
                grouped[key] = [];
            }
            grouped[key].push(adm);
        });

        Object.keys(grouped).forEach(key => {
            if (grouped[key].length > 1) {
                keys.add(key);
            }
        });
        return keys;
    }, [allData]);

    const isDuplicateAdmission = (adm) => {
        if (!adm || !adm.phone) return false;
        const phoneDigits = String(adm.phone).replace(/\D/g, '').slice(-10);
        if (!phoneDigits || phoneDigits.length < 10) return false;

        const course = (adm.program || adm.courseInterest || adm.course || '').trim().toLowerCase();
        const name = (adm.studentName || '').trim().toLowerCase().split(' ')[0] || '';
        const key = `${phoneDigits}_${course}_${name}`;
        
        return duplicateKeys.has(key);
    };

    // Safe Data Fetching (Legacy compatibility wrapper, now managed by real-time hooks)
    const fetchData = (forceRefresh = false) => {
        console.log("🔄 Real-time sync: Accountant data is synced live from Firestore.");
    };

    // LOAN DISBURSAL LOGIC
    const handleDisburseLoan = async (student) => {
        if (!window.confirm(`Confirm Disbursal of Loan Amount: ₹${student.loanAmount}?`)) return;
        try {
            const ref = doc(db, "admissions", student.id);
            // Transaction + loanDisbursed check: a double click, or two
            // accountants on the same row, must not add the loan amount twice.
            await runTransaction(db, async (tx) => {
                const snap = await tx.get(ref);
                if (!snap.exists()) throw new Error("Admission record not found.");
                const fresh = snap.data();
                if (fresh.loanDisbursed) throw new Error("This loan has already been disbursed.");
                const loanAmt = Number(fresh.loanAmount ?? student.loanAmount) || 0;
                if (loanAmt <= 0) throw new Error("No loan amount is set for this student.");
                tx.update(ref, {
                    totalPaid: increment(loanAmt),
                    payments: arrayUnion({
                        amount: loanAmt,
                        date: Timestamp.now(),
                        mode: 'LOAN_DISBURSAL',
                        type: 'Finance Settlement',
                        remarks: 'Auto-disbursed by Accountant'
                    }),
                    loanDisbursed: true,
                    status: 'COMPLETED'
                });
            });

            // Sync to CRM Lead Timeline
            if (student.leadId) {
                const leadRef = doc(db, "leads", student.leadId);
                await updateDoc(leadRef, {
                    timeline: arrayUnion({
                        type: "PAYMENT",
                        result: "Loan Disbursed",
                        note: `Loan disbursed: ₹${Number(student.loanAmount).toLocaleString()}`,
                        date: new Date(),
                        by: 'System (Accountant)'
                    }),
                    lastUpdated: serverTimestamp()
                });
            }

            alert("Loan Disbursed Successfully!");
            fetchData(); // Refresh
        } catch (e) {
            console.error(e);
            alert("Error disbursing loan: " + e.message);
        }
    };

    // Filter Loan Queue
    const loanQueue = allData.filter(student =>
        student.paymentPlan === 'LOAN' &&
        (centerFilter === 'ALL' || student.centerId === centerFilter) && // FIX: Apply Center Filter
        (student.amount - student.totalPaid) > 100 && // Tolerance for rounding
        (String(student.studentName || "").toLowerCase().includes(searchTerm.toLowerCase()) || String(student.phone || "").includes(searchTerm)) &&
        // FIX: Only show if Down Payment is Cleared AND Admission is Verified
        (Number(student.totalPaid || 0) >= (Number(student.downPayment || 0) - 100)) &&
        student.status === 'ACTIVE'
    );


    // Re-calculate when filters change
    useEffect(() => {
        if (allData.length > 0) calculateStats(allData, timeFilter, centerFilter, modeFilter);
    }, [timeFilter, centerFilter, modeFilter, allData, selectedDate]);

    const calculateStats = (data, tFilter, cFilter, mFilter) => {
        const now = new Date();
        const todayDate = now.toDateString();

        // Session window (Dec - Nov). The session picked in the header wins;
        // with "All sessions" the Year period counts every payment.
        const fyStartYear = sessionStartYear(yearSession);
        const allYears = !yearSession || yearSession === 'ALL';

        // Define FY Range for "This Year" filtering
        const fyStartDate = new Date(fyStartYear, 11, 1); // Dec 1st
        const fyEndDate = new Date(fyStartYear + 1, 10, 30, 23, 59, 59); // Nov 30th

        let filteredSum = 0;
        let pending = 0;
        let active = 0;
        let totalOutstanding = 0;
        let modeStats = { Cash: 0, KAPONLINE: 0, SHSONLINE: 0, Cheque: 0, KapQR: 0, UjjivanQR: 0, PosSHS: 0, Other: 0 };
        let centerStats = {};

        // Initialize Center Stats
        Object.keys(CENTERS).forEach(key => centerStats[key] = 0);
        centerStats['UNKNOWN'] = 0;

        // Initialize Monthly Breakdown (Dec to Nov)
        // Index 0 = Dec, Index 1 = Jan ... Index 11 = Nov
        let monthlyData = Array(12).fill(0).map((_, i) => {
            // Dec (11) if i=0, Jan (0) if i=1...
            // Logic: (11 + i) % 12
            // Year: If i=0 (Dec), use fyStartYear. Else use fyStartYear + 1
            const mIndex = (11 + i) % 12;
            const y = i === 0 ? fyStartYear : fyStartYear + 1;
            return {
                month: new Date(y, mIndex).toLocaleString('default', { month: 'short' }) + " '" + String(y).slice(-2),
                monthIndex: mIndex,
                year: y,
                total: 0,
                cash: 0,
                online: 0
            };
        });

        // Helper for safe number parsing (handles "1,20,000" strings)
        const safeNum = (val) => {
            if (typeof val === 'number') return val;
            if (!val) return 0;
            const str = String(val).replace(/,/g, '');
            return parseFloat(str) || 0;
        };

        // Consolidate Loops for Efficiency and Safety
        data.forEach(item => {
            // 1. ROBUST Center Filter check (Matches DirectorDashboard Logic)
            const txnCenterId = (item.centerId || "").trim().toUpperCase();
            const txnCenterName = (item.centerName || "").trim().toUpperCase(); // Ensure centerName exists in data
            const filterId = (cFilter || "ALL").trim().toUpperCase();

            // Match Logic from DirectorDashboard
            const matchesCenter =
                filterId === 'ALL' ||
                txnCenterId === filterId ||
                (filterId === 'UN_COLLEGE' && (txnCenterId === "" || txnCenterId === "UN_COLLEGE" || txnCenterId.includes("COLLEGE") || txnCenterName.includes("COLLEGE"))) ||
                (filterId === 'UN_NASHIK_RD' && (txnCenterId === "UN_NASHIK_RD" || txnCenterId.includes("NASHIK RD") || txnCenterName.includes("NASHIK RD") || txnCenterName.includes("JAIL"))) ||
                (filterId === 'PRAYAS' && (txnCenterId === 'PRAYAS' || txnCenterName.includes('PRAYAS')));

            if (matchesCenter) {
                const status = String(item.status || "").toUpperCase();

                // Pending Count (For Action Required Card)
                if (status === 'TOKEN_PAID' || status === 'PENDING_APPROVAL' || status === 'CONVERTED') pending++;

                // Active Count & Receivables (For Outstanding Card)
                // Now includes TOKEN_PAID and COMPLETED to match Manager Dashboard
                if ((status === 'ACTIVE' || status === 'TOKEN_PAID' || status === 'COMPLETED') && (allYears || admissionSession(item) === yearSession)) {
                    active++;

                    // Receivables Calc (Safe Casting)
                    // Logic: Total Fee - Total Paid. If > 0, add to outstanding. Exclude refunded students.
                    const fee = safeNum(item.amount);
                    const paid = safeNum(item.totalPaid);
                    const refundAmt = safeNum(item.refundAmount);
                    const isRefunded = status === 'REFUNDED' || refundAmt > 0;
                    const bal = isRefunded ? 0 : (fee - paid);
                    if (bal > 0) totalOutstanding += bal;
                }
            }

            // 2. Process Payments with PRO-RATA NORMALIZATION
            // Fixes discrepancy where Payment History > Total Paid (e.g. Cancelled txns not deleted)
            let payments = Array.isArray(item.payments) ? item.payments : [];
            const sumHistory = payments.reduce((sum, p) => sum + safeNum(p.amount), 0);
            const realTotal = safeNum(item.totalPaid);

            // If History is inflated (e.g. 43k vs 13k), scale down all payments to match Real Total
            const correctionRatio = (sumHistory > realTotal && sumHistory > 0) ? (realTotal / sumHistory) : 1;

            payments.forEach(pay => {
                const payDateRaw = pay.date;
                if (payDateRaw) {
                    let payDate = null;
                    if (payDateRaw.seconds) payDate = new Date(payDateRaw.seconds * 1000);
                    else payDate = new Date(payDateRaw);

                    if (payDate && !isNaN(payDate.getTime())) {
                        // Apply Correction Ratio
                        const rawAmt = safeNum(pay.amount);
                        const payAmt = rawAmt * correctionRatio; // Normalized Amount

                        let payCategory;
                        const mode = pay.mode ? String(pay.mode).toUpperCase() : 'OTHER';

                        // Determine Category
                        payCategory = payCat(mode);

                        // Mode Filter Match (Expanded)
                        const matchesMode = mFilter === 'ALL' ||
                            payCategory === mFilter ||
                            (mFilter === 'UPI' && payCategory === 'UPI');

                        // Time Filter Match
                        let timeMatch = false;
                        if (tFilter === 'TODAY') {
                            if (payDate.toDateString() === todayDate) timeMatch = true;
                        } else if (tFilter === 'MONTH') {
                            const currentMonth = now.getMonth();
                            const currentYear = now.getFullYear();
                            if (payDate.getMonth() === currentMonth && payDate.getFullYear() === currentYear) timeMatch = true;
                        } else if (tFilter === 'CUSTOM_MONTH') {
                            const sDate = selectedDate || new Date();
                            if (payDate.getMonth() === sDate.getMonth() && payDate.getFullYear() === sDate.getFullYear()) timeMatch = true;
                        } else if (tFilter === 'YEAR') {
                            if (allYears || (payDate >= fyStartDate && payDate <= fyEndDate)) timeMatch = true;
                        }

                        // Aggregation
                        if (matchesCenter && matchesMode && timeMatch) {
                            // FIX: Only Count Verified Inflow (Active, Completed, or Refunded)
                            if (item.status === 'ACTIVE' || item.status === 'COMPLETED' || item.status === 'REFUNDED') {
                                filteredSum += payAmt;

                                // Center Dist
                                const cKey = item.centerId || 'UNKNOWN';
                                if (centerStats[cKey] !== undefined) centerStats[cKey] += payAmt;
                                else centerStats['UNKNOWN'] += payAmt;

                                // Mode Breakdown
                                if (payCategory === 'CASH') modeStats.Cash += payAmt;
                                else if (payCategory === 'KAPONLINE') modeStats.KAPONLINE += payAmt;
                                else if (payCategory === 'SHSONLINE') modeStats.SHSONLINE += payAmt;
                                else if (payCategory === 'CHEQUE') modeStats.Cheque += payAmt;
                                else if (payCategory === 'KAPQR') modeStats.KapQR += payAmt;
                                else if (payCategory === 'UJJIVANQR') modeStats.UjjivanQR += payAmt;
                                else if (payCategory === 'PosSHS') modeStats.PosSHS += payAmt;
                                else modeStats.Other += payAmt;
                            }
                        }

                        // Monthly Breakdown (Filtered by Center Only)
                        // MUST FALL WITHIN THE FINANCIAL YEAR WINDOW
                        if (matchesCenter) {
                            if ((item.status === 'ACTIVE' || item.status === 'COMPLETED' || item.status === 'REFUNDED') && payDate >= fyStartDate && payDate <= fyEndDate) {
                                // Find correct index in monthlyData
                                // Dec is 0, Jan is 1 ... Nov is 11
                                const pMonth = payDate.getMonth();
                                let arrIndex = -1;

                                if (pMonth === 11) arrIndex = 0; // December
                                else arrIndex = pMonth + 1; // Jan(0)->1, Feb(1)->2 ... Nov(10)->11

                                if (monthlyData[arrIndex]) {
                                    monthlyData[arrIndex].total += payAmt;
                                    if (payCategory === 'CASH') monthlyData[arrIndex].cash += payAmt;
                                    else monthlyData[arrIndex].online += payAmt;
                                }
                            }
                        }
                    }
                }
            });
        });

        setStats({
            totalCollection: filteredSum,
            pendingCount: pending,
            activeCount: active,
            modes: modeStats,
            monthlyBreakdown: monthlyData,
            centerDistribution: centerStats,
            totalOutstanding: totalOutstanding
        });
    };

    useEffect(() => {
        setLoading(true);
        // Subscribe to Admissions franchise-wide
        // Every session: money counts by payment date. Only "Still to collect"
        // follows the year picked at the top (see calculateStats).
        const unsubAdmissions = subscribeAdmissions('ALL', (data, meta) => {
            setAllData(data);
            const state = meta?.error ? 'error' : meta?.fromCache ? 'cache' : 'server';
            setSyncState(state);
            if (state === 'server') setLastSynced(meta?.at || new Date());
            calculateStats(data, timeFilter, centerFilter, modeFilter);
            setLoading(false);
        }, { allSessions: true });
        return () => {
            unsubAdmissions();
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [timeFilter, centerFilter, modeFilter, yearSession]);

    // Filter Logic for Lists
    const filterStudentByMode = (student) => {
        if (modeFilter === 'ALL') return true;
        const payments = Array.isArray(student.payments) ? student.payments : [];
        return payments.some(p => payCat(p.mode) === modeFilter);
    };

    // Helper: Safe Date Parser
    const safeDate = (input) => {
        if (!input) return null;
        if (input.seconds) return new Date(input.seconds * 1000); // Firestore Timestamp
        const d = new Date(input);
        return isNaN(d.getTime()) ? null : d;
    };

    // Helper: Time Filter for Created At (Admission Date) OR Payment Date
    const filterByTime = (student) => {
        const now = new Date();
        const todayDate = now.toDateString();
        const currentMonth = now.getMonth();
        const currentYear = now.getFullYear();

        // 1. Define Filter Window
        let checkDate = (d) => false;

        if (timeFilter === 'TODAY') {
            checkDate = (d) => d.toDateString() === todayDate;
        } else if (timeFilter === 'MONTH') {
            checkDate = (d) => d.getMonth() === currentMonth && d.getFullYear() === currentYear;
        } else if (timeFilter === 'CUSTOM_MONTH') {
            const sDate = selectedDate || new Date();
            checkDate = (d) => d.getMonth() === sDate.getMonth() && d.getFullYear() === sDate.getFullYear();
        } else if (timeFilter === 'YEAR' && (!yearSession || yearSession === 'ALL')) {
            return true;
        } else if (timeFilter === 'YEAR') {
            const fyStartYear = sessionStartYear(yearSession);
            const fyStartDate = new Date(fyStartYear, 11, 1);
            const fyEndDate = new Date(fyStartYear + 1, 10, 30, 23, 59, 59);
            checkDate = (d) => d >= fyStartDate && d <= fyEndDate;
        } else {
            return true; // No filter (or invalid)
        }

        // 2. Check Admission Date
        const createdAt = safeDate(student.createdAt);
        if (createdAt && checkDate(createdAt)) return true;

        // 3. Check Payment History (CRITICAL FIX for Collections)
        // If the student made ANY payment in the selected window, show them.
        const payments = Array.isArray(student.payments) ? student.payments : [];
        const hasPaymentMatch = payments.some(p => {
            const pDate = safeDate(p.date || p.timestamp); // Handle various date formats
            return pDate && checkDate(pDate);
        });

        return hasPaymentMatch;
    };

    const filteredDataByCenter = allData.filter(item =>
        (centerFilter === 'ALL' || item.centerId === centerFilter) &&
        filterStudentByMode(item)
    );

    const pendingList = filteredDataByCenter.filter(s => {
        const status = String(s.status || "").toUpperCase();
        const matchesStatus = status === 'TOKEN_PAID' || status === 'CONVERTED' || status === 'PENDING_APPROVAL';
        const matchesSearch = String(s.studentName || "").toLowerCase().includes(searchTerm.toLowerCase()) || String(s.phone || "").includes(searchTerm);
        return matchesStatus && matchesSearch;
    });

    // ACTIVE LIST: Restore Filters (Mode & Time) as per user request
    const activeList = filteredDataByCenter.filter(s => {
        // 1. Status (Active, Completed, or Refunded to show in collections)
        const status = String(s.status || "").toUpperCase();
        const isValidStatus = status === 'ACTIVE' || status === 'COMPLETED' || status === 'REFUNDED';

        // 2. Search
        const matchesSearch = String(s.studentName || "").toLowerCase().includes(searchTerm.toLowerCase()) || String(s.phone || "").includes(searchTerm);

        // 3. Time Filter (Restored)
        const matchesTime = filterByTime(s);

        return isValidStatus && matchesSearch && matchesTime;
    });

    const tieUpList = filteredDataByCenter.filter(s => s.tieUpCollege && String(s.tieUpCollege).trim() !== "");

    // NEW: Retooling Queue Logic
    // NEW: Retooling Queue Logic (Multi-Stage)
    const getInstallmentStage = (s) => {
        const paid = Number(s.totalPaid || 0);

        // 1. If Explicit Installments Exist
        if (s.installments && Array.isArray(s.installments) && s.installments.length > 0) {
            let cleared = 0;
            let cumulative = 0;
            for (let i = 0; i < s.installments.length; i++) {
                cumulative += Number(s.installments[i].amount || 0);
                // Tolerance of 500rs for minor adjustments
                if (paid >= (cumulative - 500)) {
                    cleared = i + 1;
                } else {
                    break;
                }
            }
            return cleared;
        }

        // 2. Fallback: Program-Aware Percentage (Smart Fallback)
        const total = Number(s.amount || 1);
        const pct = paid / total;

        // Determine Program Type for Thresholds
        const pName = (s.program || "").toUpperCase();
        const isTwoYear = pName.includes("2Y") || pName.includes("11TH") || pName.includes("TWO");

        // 2 Year Program: 1st Inst is ~50%
        // 1 Year Program: 1st Inst is ~60%
        const threshold1 = isTwoYear ? 0.45 : 0.55; // 5-10% buffer
        const threshold2 = isTwoYear ? 0.70 : 0.95; // 2nd Inst

        if (pct >= 0.98) return 3; // Fully Paid
        if (pct >= threshold2) return 2; // Cleared 2nd Inst
        if (pct >= threshold1) return 1; // Cleared 1st Inst

        return 0; // Not enough for 1st inst
    };

    const retoolingList = activeList
        .filter(s => s.admissionMode === 'ONLINE')
        .map(s => ({ ...s, currentStage: getInstallmentStage(s) }))
        .filter(s => s.currentStage > (s.retoolingProcessedStage || 0) && s.currentStage > 0);

    const handleRetoolingDone = async (id, stage) => {
        if (!window.confirm(`Mark Retooling as DONE for Installment ${stage}?`)) return;
        try {
            const ref = doc(db, "admissions", id);
            await updateDoc(ref, {
                retoolingProcessedStage: stage,
                retoolingStatus: 'DONE' // Keep for legacy compatibility if needed
            });
            alert("Updated Successfully!");
            fetchData();
        } catch (e) { console.error(e); alert("Failed to update."); }
    };

    // EDIT & DELETE LOGIC (Accountant Correction)
    const [editingId, setEditingId] = useState(null);
    const [editForm, setEditForm] = useState({ amount: 0, totalPaid: 0 });

    const handleDeleteAdmission = async (id, studentName) => {
        if (!window.confirm(`⚠️ DANGER: Are you sure you want to REJECT and PERMANENTLY DELETE the admission for "${studentName}"?\n\nThis action cannot be undone.`)) return;

        try {
            // Get the admission doc first to find the leadId
            const docRef = doc(db, "admissions", id);
            const docSnap = await getDoc(docRef);
            
            if (docSnap.exists()) {
                const data = docSnap.data();
                if (data.leadId) {
                    if (window.confirm(`Do you ALSO want to permanently delete the associated Lead Record from the CRM?\n\n- Click OK to Delete the Lead completely.\n- Click Cancel to keep the lead but revert its status to 'FOLLOW_UP'.`)) {
                        await deleteDoc(doc(db, "leads", data.leadId));
                    } else {
                        // Revert the lead status back to FOLLOW_UP
                        await updateDoc(doc(db, "leads", data.leadId), {
                            status: 'FOLLOW_UP',
                            updatedAt: new Date()
                        });
                    }
                }
            }

            await deleteDoc(docRef);
            alert("Admission Record Deleted Successfully.");
            fetchData();
        } catch (e) {
            console.error(e);
            alert("Error deleting record: " + e.message);
        }
    };

    const handleEditClick = (item) => {
        setEditingId(item.id);
        setEditForm({
            amount: Number(item.amount || 0),
            totalPaid: Number(item.totalPaid || 0)
        });
    };

    const handleSaveEdit = async (id) => {
        try {
            const ref = doc(db, "admissions", id);
            const snap = await getDoc(ref);
            
            if (snap.exists()) {
                const data = snap.data();
                let newPayments = data.payments || [];
                const newTotalPaid = Number(editForm.totalPaid);
                
                // Keep the payments array history perfectly synced with any edits made here
                if (newPayments.length > 0) {
                    if (newPayments.length === 1) {
                        newPayments[0].amount = newTotalPaid;
                    } else {
                        const oldSum = newPayments.reduce((s, p) => s + Number(p.amount || 0), 0);
                        if (oldSum > 0 && oldSum !== newTotalPaid) {
                            const ratio = newTotalPaid / oldSum;
                            newPayments = newPayments.map(p => ({
                                ...p,
                                amount: Number(p.amount || 0) * ratio
                            }));
                        }
                    }
                }

                await updateDoc(ref, {
                    amount: Number(editForm.amount),
                    totalPaid: newTotalPaid,
                    payments: newPayments, // Sync!
                    lastUpdated: Timestamp.now(),
                    remarks: `Correction by Accountant: Fee updated to ${editForm.amount}, Paid to ${editForm.totalPaid}`
                });

                // Sync to CRM Lead Timeline
                if (data.leadId) {
                    const leadRef = doc(db, "leads", data.leadId);
                    await updateDoc(leadRef, {
                        timeline: arrayUnion({
                            type: "CORRECTION",
                            result: "Fee/Paid Correction",
                            note: `Fee corrected to ₹${Number(editForm.amount).toLocaleString()}, Paid corrected to ₹${newTotalPaid.toLocaleString()}`,
                            date: new Date(),
                            by: 'Accountant'
                        }),
                        lastUpdated: serverTimestamp()
                    });
                }

                setEditingId(null);
                alert("Record Updated Successfully!");
                fetchData();
            }
        } catch (e) {
            console.error(e);
            alert("Error updating record: " + e.message);
        }
    };

    const handleCancelEdit = () => {
        setEditingId(null);
        setEditForm({ amount: 0, totalPaid: 0 });
    };

    // EXPORT FUNCTIONS
    const exportToCSV = (data, filename) => {
        if (!data || data.length === 0) return alert("No data to export!");

        const headers = ["Date", "Student Name", "Roll No", "Program", "Center", "Total Fee", "Paid", "Balance", "Tie-Up College", "Status"];
        const csvContent = [
            headers.join(","),
            ...data.map(item => [
                safeDate(item.createdAt) ? safeDate(item.createdAt).toLocaleDateString('en-IN') : '-',
                `"${item.studentName}"`,
                item.rollNumber || '-',
                `"${item.program}"`,
                item.centerId,
                item.amount,
                item.totalPaid,
                (item.status === 'REFUNDED' || (item.refundAmount && item.refundAmount > 0)) ? 0 : (item.amount - item.totalPaid),
                `"${item.tieUpCollege || '-'}"`,
                item.status
            ].join(","))
        ].join("\n");

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement("a");
        const url = URL.createObjectURL(blob);
        link.setAttribute("href", url);
        link.setAttribute("download", `${filename}_${new Date().toISOString().split('T')[0]}.csv`);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };


    // Board L2: the new Accounts overview first; the older ledger tools stay one click away.
    if (!fullTools) return <AccountsHome userProfile={userProfile} onFullTools={(c) => { if (c) setCenterFilter(c); setFullTools(true); }} />;
    const accSel = 'jb-input jb-pick';
    // Students behind the totals, so the line under the title shows what was counted.
    const ledgerCount = centerFilter === 'ALL' ? allData.length
        : allData.filter(a => { const c = String(a.centerId || '').trim().toUpperCase(); return c === centerFilter || (centerFilter === 'UN_COLLEGE' && c === ''); }).length;
    const mismatches = allData.filter(student => (centerFilter === 'ALL' || student.centerId === centerFilter)).map(s => {
        const sumPayments = (Array.isArray(s.payments) ? s.payments : []).reduce((sum, p) => sum + Number(p.amount || 0), 0);
        const aggPaid = Number(s.totalPaid || 0);
        return { ...s, sumPayments, aggPaid, diff: sumPayments - aggPaid };
    }).filter(r => Math.abs(r.diff) > 1);
    const MODES = [
        ['KAP Online', stats.modes.KAPONLINE, 'blue', 'KAPONLINE'], ['Cash', stats.modes.Cash, 'sage', 'CASH'], ['Cheque', stats.modes.Cheque, 'lilac', 'CHEQUE'], ['KAP QR (Axis)', stats.modes.KapQR, 'blue', 'KAPQR'],
        ['Ujjivan QR', stats.modes.UjjivanQR, 'coral', 'UJJIVANQR'], ['POS SHS', stats.modes.PosSHS, 'butter', 'PosSHS'], ['SHS Online', stats.modes.SHSONLINE, 'sage', 'SHSONLINE'], ['Other', stats.modes.Other, 'cream', 'OTHER'],
    ];
    return (
        <div className="flex flex-col gap-4">
            <button type="button" onClick={() => setFullTools(false)} className="jb-act jb-act-line self-start">← Accounts overview</button>

            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <p className="text-[13px] font-semibold" style={{ color: 'var(--muted)' }}>{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
                    <h1 className="text-[30px] sm:text-[34px] font-extrabold tracking-tight leading-tight">Full ledger</h1>
                    <p className="text-[13.5px]" style={{ color: 'var(--muted)' }}>{ic(centerFilter === 'ALL' ? 'All centres' : CENTERS[centerFilter]?.name)}{ic(` · ${ledgerCount} students`)}{ic(syncState === 'server' && lastSynced ? ` · synced ${lastSynced.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}` : '')}</p>
                    {syncState !== 'server' && <p role="status" className="text-[13px] font-semibold" style={{ color: 'var(--coral, #C2410C)' }}>{ic(syncState === 'error' ? 'Could not load every student from the server. These totals may be missing some students: refresh the page.' : 'Loading every student from the server… totals may still change.')}</p>}
                    <p className="text-[12.5px] mt-1" style={{ color: 'var(--sub)' }}>{ic(`Money received ${periodText(timeFilter, selectedDate, yearSession)}, from every student`)}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <label className="led-filter kap-tone-coral"><Calendar className="w-4 h-4" /><select aria-label="Period" value={timeFilter} onChange={(e) => setTimeFilter(e.target.value)} className={accSel}>
                        <option value="TODAY">Today</option><option value="MONTH">This month</option><option value="CUSTOM_MONTH">Pick a month</option><option value="YEAR">{ic(yearSession === 'ALL' ? 'All years (picked at top)' : `Year ${yearSession} (picked at top)`)}</option>
                    </select></label>
                    {timeFilter === 'CUSTOM_MONTH' && (
                        <>
                            <select aria-label="Month" value={new Date(selectedDate || new Date()).getMonth()} onChange={(e) => { const d = new Date(selectedDate || new Date()); d.setMonth(parseInt(e.target.value, 10)); setSelectedDate(d); }} className={accSel}>
                                {Array.from({ length: 12 }, (_, i) => <option key={i} value={i}>{new Date(2026, i, 1).toLocaleString('en-IN', { month: 'long' })}</option>)}
                            </select>
                            <select aria-label="Year" value={new Date(selectedDate || new Date()).getFullYear()} onChange={(e) => { const d = new Date(selectedDate || new Date()); d.setFullYear(parseInt(e.target.value, 10)); setSelectedDate(d); }} className={accSel}>
                                {Array.from({ length: 5 }, (_, i) => new Date().getFullYear() - 2 + i).map(y => <option key={y} value={y}>{ic(y)}</option>)}
                            </select>
                        </>
                    )}
                    <label className="led-filter kap-tone-blue"><Building2 className="w-4 h-4" /><select aria-label="Centre" value={centerFilter} onChange={(e) => setCenterFilter(e.target.value)} className={accSel}>
                        <option value="ALL">All centres</option>{Object.values(CENTERS).filter(c => c.id !== 'PRAYAS').map(c => <option key={c.id} value={c.id}>{({ UN_COLLEGE: 'College Road', UN_NASHIK_RD: 'Nashik Road' })[c.id] || c.name}</option>)}
                    </select></label>
                    <label className="led-filter kap-tone-sage"><Wallet className="w-4 h-4" /><select aria-label="Payment mode" value={modeFilter} onChange={(e) => setModeFilter(e.target.value)} className={accSel}>
                        <option value="ALL">All modes</option><option value="KAPONLINE">KAP Online</option><option value="CASH">Cash</option><option value="CHEQUE">Cheque</option>
                        <option value="KAPQR">KAP QR (Axis)</option><option value="UJJIVANQR">Ujjivan QR</option><option value="PosSHS">POS SHS</option><option value="SHSONLINE">SHS Online</option><option value="OTHER">Other</option>
                    </select></label>
                    <button type="button" onClick={() => fetchData(true)} disabled={loading} className="led-refresh" aria-label="Refresh" title="Refresh"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={loading ? 'animate-spin' : ''}><path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v6h-6" /></svg></button>
                </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Tile tone="sage" emoji="💰" title="Fees in" value={<>₹{stats.totalCollection.toLocaleString('en-IN')}</>} sub={`${timeFilter === 'TODAY' ? 'today' : timeFilter === 'MONTH' ? 'this month' : timeFilter === 'YEAR' ? (yearSession === 'ALL' ? 'all years' : yearSession) : 'picked month'}${modeFilter !== 'ALL' ? ` · ${modeFilter}` : ''}`} size="sm" />
                <Tile tone="coral" emoji="⏳" title="Still to collect" value={<>₹{Number(stats.totalOutstanding || 0).toLocaleString('en-IN')}</>} sub={yearSession === 'ALL' ? 'from active students' : `from ${yearSession} students`} size="sm" delay={40} />
                <Tile tone="butter" emoji="🧾" title="Waiting for you" value={stats.pendingCount} sub="payments to verify · tap" size="sm" delay={80} onClick={() => setActiveTab('VERIFY')} />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2">
                {MODES.map(([label, val, tone, key]) => (
                    <button type="button" key={label} aria-pressed={modeFilter === key} title={`Show ${label} payments`}
                        onClick={() => { setModeFilter(f => (f === key ? 'ALL' : key)); setActiveTab('COLLECT'); setTimeout(() => document.getElementById('ledger-lists')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); }}
                        className="jb-rise jb-lift text-left rounded-2xl px-3 py-3" style={{ background: tone === 'cream' ? 'var(--cream)' : `var(--t-${tone})`, boxShadow: modeFilter === key ? '0 0 0 2px var(--ink)' : 'none' }}>
                        <p className="text-[11.5px] font-bold truncate" style={{ color: 'var(--sub)' }}>{ic(label)}</p>
                        <b className="text-[15px]">₹{(val || 0).toLocaleString('en-IN')}</b>
                        <span className="block text-[11px] font-semibold mt-0.5" style={{ color: 'var(--muted)' }}>{ic(modeFilter === key ? 'Showing · tap to clear' : 'See students ›')}</span>
                    </button>
                ))}
            </div>

            {mismatches.length > 0 && (
                <details className="jb-card" style={{ padding: 16 }}>
                    <summary className="cursor-pointer text-[13.5px] font-bold"><Ico e="⚠️" /> {ic(mismatches.length)} students' payment history doesn't match their total paid. Tap to see.</summary>
                    <p className="text-[12.5px] mt-2" style={{ color: 'var(--muted)' }}>Totals above use the payment history. Check these when you can.</p>
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 mt-3">
                        {mismatches.map(m => (
                            <div key={m.id} className="rounded-2xl p-3 text-[12.5px]" style={{ background: 'var(--t-butter)' }}>
                                <b className="block text-[13.5px]">{ic(m.studentName)}</b>Total paid ₹{m.aggPaid.toLocaleString('en-IN')} · history ₹{m.sumPayments.toLocaleString('en-IN')} · <b>difference ₹{m.diff.toLocaleString('en-IN')}</b>
                            </div>
                        ))}
                    </div>
                </details>
            )}

            <div id="ledger-lists" className="sticky top-0 z-20 py-1" style={{ background: 'var(--cream)', scrollMarginTop: 80 }}>
                <div className="max-w-full overflow-x-auto jb-scroll">
                    <Seg label="Ledger section" value={activeTab} onChange={setActiveTab} options={[
                        { value: 'VERIFY', label: `Verify${stats.pendingCount ? ` · ${stats.pendingCount}` : ''}` },
                        { value: 'COLLECT', label: 'Collections' },
                        { value: 'RETOOL', label: `Retooling${retoolingList.length ? ` · ${retoolingList.length}` : ''}` },
                        { value: 'TIEUPS', label: 'Tie-ups' },
                        { value: 'LOANS', label: `Loans${loanQueue.length ? ` · ${loanQueue.length}` : ''}` },
                        { value: 'REPORTS', label: 'Reports' },
                    ]} />
                </div>
            </div>

            <div className="jb-card jb-ledger min-h-[500px] overflow-hidden" style={{ padding: 0 }}>

                {/* TAB: VERIFICATIONS */}
                {activeTab === 'VERIFY' && (
                    <>
                        <div className="p-4 border-b border-slate-100 flex justify-end bg-slate-50/50">
                            <div className="relative w-full md:w-80">
                                <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
                                <input
                                    value={searchTerm}
                                    onChange={e => setSearchTerm(e.target.value)}
                                    placeholder="Search by Student Name..."
                                    className="w-full pl-9 pr-4 py-2 bg-white border border-slate-200 rounded-lg text-sm font-semibold focus:ring-2 focus:ring-blue-500 outline-none shadow-sm"
                                />
                            </div>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse">
                                <thead className="bg-slate-50 border-b border-slate-100">
                                    <tr>
                                        {['Date', 'Student', 'Total Fee', 'Token Amount', 'Payment Mode', 'Action'].map(h => (
                                            <th key={h} className="p-5 text-xs font-bold text-slate-500 uppercase tracking-wider">{ic(h)}</th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-50">
                                    {pendingList.length > 0 ? pendingList.map(item => (
                                        <tr key={item.id} className="hover:bg-slate-50 transition-colors">
                                            <td className="p-5 text-sm font-medium text-slate-500">
                                                {ic(safeDate(item.createdAt) ? safeDate(item.createdAt).toLocaleDateString('en-IN') : '-')}
                                            </td>
                                            <td className="p-5">
                                                <div className="flex flex-col">
                                                    <span className="font-bold text-slate-800 text-sm flex items-center gap-2">
                                                        {ic(item.studentName)}
                                                        {isDuplicateAdmission(item) && (
                                                            <span className="inline-flex items-center gap-1 bg-red-50 text-red-600 border border-red-100 px-2 py-0.5 rounded text-[10px] font-bold uppercase animate-pulse shadow-sm" title="Duplicate Profile (same name prefix, course, and phone)">
                                                                <AlertCircle className="w-3 h-3 text-red-500" /> Duplicate
                                                            </span>
                                                        )}
                                                    </span>
                                                    <span className="text-xs text-slate-400">{ic(item.program || 'N/A')}</span>
                                                </div>
                                            </td>

                                            {/* EDITABLE FIELDS */}
                                            {editingId === item.id ? (
                                                <>
                                                    <td className="p-5">
                                                        <input
                                                            type="number"
                                                            value={editForm.amount}
                                                            onChange={e => setEditForm({ ...editForm, amount: e.target.value })}
                                                            className="w-24 p-1 border border-blue-300 rounded text-sm font-bold text-slate-700"
                                                        />
                                                    </td>
                                                    <td className="p-5">
                                                        <input
                                                            type="number"
                                                            value={editForm.totalPaid}
                                                            onChange={e => setEditForm({ ...editForm, totalPaid: e.target.value })}
                                                            className="w-24 p-1 border border-emerald-300 rounded text-sm font-bold text-emerald-600"
                                                        />
                                                    </td>
                                                </>
                                            ) : (
                                                <>
                                                    <td className="p-5 font-bold text-slate-700">₹ {item.amount?.toLocaleString()}</td>
                                                    <td className="p-5 font-bold text-emerald-600">₹ {ic(item.totalPaid?.toLocaleString() || '0')}</td>
                                                </>
                                            )}

                                            <td className="p-5">
                                                <span className="px-3 py-1 rounded text-xs font-bold bg-slate-100 text-slate-600 border border-slate-200">
                                                    {ic(item.paymentMode || 'Unknown')}
                                                </span>
                                            </td>
                                            <td className="p-5">
                                                <div className="flex items-center gap-2">
                                                    {editingId === item.id ? (
                                                        <>
                                                            <button onClick={() => handleSaveEdit(item.id)} className="p-2 bg-emerald-100 text-emerald-600 rounded hover:bg-emerald-200" title="Save">
                                                                <Save className="w-4 h-4" />
                                                            </button>
                                                            <button onClick={handleCancelEdit} className="p-2 bg-slate-100 text-slate-600 rounded hover:bg-slate-200" title="Cancel">
                                                                <X className="w-4 h-4" />
                                                            </button>
                                                        </>
                                                    ) : (
                                                        <>
                                                            <button onClick={() => navigate(`/staff/admission/${item.id}`)} className="flex items-center gap-2 bg-blue-600 text-white px-3 py-2 rounded-lg text-xs font-bold hover:bg-blue-700 shadow-sm transition-all hover:scale-105 active:scale-95">
                                                                Verify & Admit <ArrowRight className="w-3 h-3" />
                                                            </button>
                                                            <button onClick={() => handleEditClick(item)} className="p-2 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors" title="Edit Amount">
                                                                <Edit className="w-4 h-4" />
                                                            </button>
                                                            <button onClick={() => handleDeleteAdmission(item.id, item.studentName)} className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors" title="Reject / Delete">
                                                                <Trash2 className="w-4 h-4" />
                                                            </button>
                                                        </>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    )) : (
                                        <tr>
                                            <td colSpan="5" className="p-20 text-center">
                                                <div className="flex flex-col items-center justify-center opacity-40">
                                                    <CheckCircle className="w-16 h-16 text-slate-300 mb-4" />
                                                    <p className="text-lg font-bold text-slate-500">All Clear</p>
                                                    <p className="text-sm text-slate-400">No pending payments to verify.</p>
                                                </div>
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </>
                )}

                {/* TAB: RETOOLING QUEUE */}
                {activeTab === 'RETOOL' && (
                    <div className="p-6">
                        <div className="flex flex-col md:flex-row justify-between items-center mb-6 gap-4">
                            <div className="flex items-center gap-3">
                                <div className="p-2 bg-purple-50 rounded-lg text-purple-600"><Terminal className="w-5 h-5" /></div>
                                <div>
                                    <h3 className="font-bold text-slate-800 text-sm">Online Student Retooling</h3>
                                    <p className="text-xs text-slate-400">Students who have paid installments and need account updates.</p>
                                </div>
                            </div>
                            <div className="relative w-full md:w-80">
                                <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
                                <input
                                    value={searchTerm}
                                    onChange={e => setSearchTerm(e.target.value)}
                                    placeholder="Search by Student Name..."
                                    className="w-full pl-9 pr-4 py-2 bg-white border border-slate-200 rounded-lg text-sm font-semibold focus:ring-2 focus:ring-blue-500 outline-none shadow-sm"
                                />
                            </div>
                        </div>

                        <div className="rounded-xl border border-slate-200 overflow-hidden">
                            <table className="w-full text-left border-collapse">
                                <thead className="bg-slate-50 border-b border-slate-100">
                                    <tr>{['Date', 'Student', 'Center', 'Paid / Stage', 'Status', 'Actions'].map(h => <th key={h} className="p-4 text-xs font-bold text-slate-500 uppercase tracking-wider">{ic(h)}</th>)}</tr>
                                </thead>
                                <tbody className="divide-y divide-slate-50">
                                    {retoolingList.map(item => (
                                        <tr key={item.id} className="hover:bg-slate-50 transition-colors">
                                            <td className="p-4 text-slate-500 text-xs font-medium">{ic(safeDate(item.createdAt) ? safeDate(item.createdAt).toLocaleDateString('en-IN') : '-')}</td>
                                            <td className="p-4 cursor-pointer group/name" onClick={() => setViewProfile(item)}>
                                                <div className="flex flex-col">
                                                    <span className="font-bold text-slate-800 text-sm group-hover/name:text-blue-600 transition-colors flex items-center gap-2">
                                                        {ic(item.studentName)} <FileText className="w-3 h-3 opacity-0 group-hover/name:opacity-100" />
                                                        {isDuplicateAdmission(item) && (
                                                            <span className="inline-flex items-center gap-1 bg-red-50 text-red-600 border border-red-100 px-2 py-0.5 rounded text-[10px] font-bold uppercase animate-pulse shadow-sm" title="Duplicate Profile (same name prefix, course, and phone)">
                                                                <AlertCircle className="w-3 h-3 text-red-500" /> Duplicate
                                                            </span>
                                                        )}
                                                    </span>
                                                    <span className="text-xs text-slate-400">{ic(item.program)}</span>
                                                </div>
                                            </td>
                                            <td className="p-4 text-xs font-bold text-slate-400">{ic(item.centerId)}</td>
                                            <td className="p-4">
                                                <div className="flex flex-col">
                                                    <span className="font-bold text-emerald-600 text-sm">₹ {(item.totalPaid || 0).toLocaleString()}</span>
                                                    <span className="text-[10px] text-slate-500 font-bold uppercase">
                                                        Cleared Installment {ic(item.currentStage)}
                                                    </span>
                                                </div>
                                            </td>
                                            <td className="p-4">
                                                <span className="px-2 py-1 bg-purple-50 text-purple-600 rounded text-[10px] font-bold border border-purple-100 uppercase">
                                                    Action Pending
                                                </span>
                                            </td>
                                            <td className="p-4 flex items-center gap-2">
                                                <button
                                                    onClick={() => setViewProfile(item)}
                                                    className="p-2 bg-slate-100 text-slate-600 rounded-lg hover:bg-slate-200 transition"
                                                    title="View Full Profile"
                                                >
                                                    <Search className="w-4 h-4" />
                                                </button>
                                                <button
                                                    onClick={() => handleRetoolingDone(item.id, item.currentStage)}
                                                    className="flex items-center gap-2 bg-slate-900 text-white px-3 py-1.5 rounded-lg text-xs font-bold hover:bg-black shadow-md shadow-purple-100 transition-all hover:scale-105 active:scale-95"
                                                >
                                                    <CheckCircle className="w-3 h-3 text-emerald-400" /> Mark Done
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                    {retoolingList.length === 0 && (
                                        <tr><td colSpan="6" className="p-12 text-center text-slate-400 font-medium italic">No pending retooling students.</td></tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* TAB: COLLECTIONS */}
                {activeTab === 'COLLECT' && (
                    <div className="p-6">
                        <div className="flex flex-col md:flex-row justify-between items-center mb-6 gap-4">
                            <div className="relative w-full md:w-96 flex items-center gap-4">
                                <div className="relative w-full">
                                    <Search className="absolute left-3 top-3 w-4 h-4 text-slate-400" />
                                    <input
                                        value={searchTerm}
                                        onChange={e => setSearchTerm(e.target.value)}
                                        placeholder="Search by Name, Phone..."
                                        className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 transition-all text-sm font-semibold"
                                    />
                                </div>
                                <div className="whitespace-nowrap text-xs font-bold text-slate-500 bg-white px-3 py-2 rounded-lg border border-slate-200 shadow-sm">
                                    Showing <span className="text-indigo-600">{Math.min(activeList.length, limitCount)}</span> of <span className="text-slate-800">{ic(activeList.length)}</span>
                                </div>
                            </div>
                            {canExport(userProfile) && (
                            <button onClick={() => exportToCSV(activeList, "Fee_Collection")} className="flex items-center gap-2 px-4 py-2 bg-white text-emerald-700 border border-emerald-200 rounded-lg text-sm font-bold hover:bg-emerald-50 transition shadow-sm hover:scale-105 active:scale-95">
                                <Download className="w-4 h-4" /> Export CSV
                            </button>
                            )}
                        </div>

                        <div className="rounded-xl border border-slate-200 overflow-hidden">
                            <table className="w-full text-left border-collapse">
                                <thead className="bg-slate-50 border-b border-slate-100">
                                    <tr>
                                        {['Roll no', 'Student', 'Mode', 'Total fee', 'Paid', 'Still to pay', ''].map(h => (
                                            <th key={h} className="p-4 text-xs font-bold text-slate-500 uppercase tracking-wider">{ic(h)}</th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-50">
                                    {activeList.slice(0, limitCount).map(item => {
                                        const balance = (item.status === 'REFUNDED' || (item.refundAmount && item.refundAmount > 0)) ? 0 : ((item.amount || 0) - (item.totalPaid || 0));
                                        const isOnline = item.admissionMode === 'ONLINE';
                                        const pct = item.amount ? Math.min(100, Math.round(((item.totalPaid || 0) / item.amount) * 100)) : 0;
                                        return (
                                            <tr key={item.id} className={`led-row ${item.refundAmount > 0 ? 'is-refund' : ''}`} onClick={() => setSelectedStudent(item)} tabIndex={0}
                                                onKeyDown={(e) => { if (e.key === 'Enter') setSelectedStudent(item); }} aria-label={`Open ${item.studentName}`}>
                                                <td><span className="led-roll">{ic(item.rollNumber || 'Pending')}</span></td>
                                                <td>
                                                    <div className="flex items-center gap-3 min-w-0">
                                                        <Avatar name={item.studentName} size={36} />
                                                        <div className="min-w-0">
                                                            <span className="font-bold text-[14px] flex items-center gap-2 flex-wrap">
                                                                {ic(item.studentName)}
                                                                {isDuplicateAdmission(item) && <span className="jb-tag jb-tag-late !text-[11px] !py-0.5" title="Same name start, course and phone as another admission"><AlertCircle className="w-3 h-3" /> Duplicate</span>}
                                                                {item.refundAmount > 0 && <span className="jb-tag jb-tag-late !text-[11px] !py-0.5"><AlertCircle className="w-3 h-3" /> Refunded</span>}
                                                            </span>
                                                            <span className="text-[12.5px]" style={{ color: 'var(--muted)' }}>{ic(item.program || item.course || 'N/A')} · {ic(({ UN_COLLEGE: 'College Road', UN_NASHIK_RD: 'Nashik Road', PRAYAS: 'Prayas' })[item.centerId] || item.centerId || '')}</span>
                                                        </div>
                                                    </div>
                                                </td>
                                                <td><span className={`jb-tag ${isOnline ? 'kap-tone-lilac' : 'kap-tone-sage'} led-mode`}>{isOnline ? 'Online' : 'Offline'}</span></td>
                                                <td className="led-num" style={{ color: 'var(--sub)' }}>₹{(item.amount || 0).toLocaleString('en-IN')}</td>
                                                <td className="led-num">
                                                    <b style={{ color: 'var(--ok)' }}>₹{(item.totalPaid || 0).toLocaleString('en-IN')}</b>
                                                    <span className="led-bar"><i style={{ width: `${pct}%` }} /></span>
                                                </td>
                                                <td className="led-num"><b style={{ color: balance > 0 ? 'var(--late)' : 'var(--muted)' }}>{balance > 0 ? `₹${balance.toLocaleString('en-IN')}` : 'Cleared'}</b></td>
                                                <td className="text-right">
                                                    <button type="button" onClick={(e) => { e.stopPropagation(); setSelectedStudent(item); }} className="jb-act jb-act-line !py-1.5 inline-flex items-center gap-1.5">
                                                        <FileText className="w-3.5 h-3.5" /> Open
                                                    </button>
                                                </td>
                                            </tr>
                                        )
                                    })}
                                    {activeList.length === 0 && (
                                        <tr><td colSpan="7" className="p-12 text-center text-slate-400 font-medium italic">No students found matching filters.</td></tr>
                                    )}
                                </tbody>
                            </table>
                        </div>

                        {/* LOAD MORE PAGINATION */}
                        {activeList.length > limitCount && (
                            <div className="mt-4 flex justify-center pb-4">
                                <button
                                    onClick={() => setLimitCount(prev => prev + 20)}
                                    className="group flex items-center gap-2 px-6 py-2.5 bg-white border border-slate-200 rounded-full text-slate-600 font-bold text-sm shadow-sm hover:border-indigo-300 hover:text-indigo-600 transition-all hover:shadow-md animate-enter"
                                >
                                    <span>Load More Students</span>
                                    <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                                </button>
                            </div>
                        )}
                    </div>
                )}

                {/* TAB: TIE-UPS */}
                {activeTab === 'TIEUPS' && (
                    <div className="p-6">
                        <div className="flex justify-between items-center mb-6">
                            <div className="flex items-center gap-3">
                                <div className="p-2 bg-indigo-50 rounded-lg text-indigo-600"><School className="w-5 h-5" /></div>
                                <div>
                                    <h3 className="font-bold text-slate-800 text-sm">College Partnerships</h3>
                                </div>
                            </div>
                            {canExport(userProfile) && <button onClick={() => exportToCSV(tieUpList, "College_TieUps")} className="flex items-center gap-2 px-3 py-1.5 bg-white text-indigo-600 border border-indigo-200 rounded-lg text-xs font-bold hover:bg-indigo-50 transition shadow-sm hover:scale-105 active:scale-95">
                                <Download className="w-3 h-3" /> Export List
                            </button>}
                        </div>

                        <div className="rounded-xl border border-slate-200 overflow-hidden">
                            <table className="w-full text-left border-collapse">
                                <thead className="bg-slate-50 border-b border-slate-100">
                                    <tr>{['Date', 'Student', 'College', 'Roll No', 'Status'].map(h => <th key={h} className="p-4 text-xs font-bold text-slate-500 uppercase tracking-wider">{ic(h)}</th>)}</tr>
                                </thead>
                                <tbody className="divide-y divide-slate-50">
                                    {tieUpList.map(item => (
                                        <tr key={item.id} className="hover:bg-slate-50 transition-colors">
                                            <td className="p-4 text-slate-500 text-xs font-medium">{ic(safeDate(item.createdAt) ? safeDate(item.createdAt).toLocaleDateString('en-IN') : '-')}</td>
                                            <td className="p-4">
                                                <div className="flex flex-col">
                                                    <span className="font-bold text-slate-700 text-sm flex items-center gap-2">
                                                        {ic(item.studentName)}
                                                        {isDuplicateAdmission(item) && (
                                                            <span className="inline-flex items-center gap-1 bg-red-50 text-red-600 border border-red-100 px-2 py-0.5 rounded text-[10px] font-bold uppercase animate-pulse shadow-sm" title="Duplicate Profile (same name prefix, course, and phone)">
                                                                <AlertCircle className="w-3 h-3 text-red-500" /> Duplicate
                                                            </span>
                                                        )}
                                                    </span>
                                                    <span className="text-xs text-slate-400">{ic(item.program || item.course || 'N/A')}</span>
                                                </div>
                                            </td>
                                            <td className="p-4 text-indigo-600 font-bold text-sm">{ic(item.tieUpCollege)}</td>
                                            <td className="p-4 font-mono text-xs text-slate-400">{ic(item.rollNumber || '-')}</td>
                                            <td className="p-4">
                                                <span className={`px-2 py-1 rounded text-[10px] font-bold uppercase tracking-wide border ${item.status === 'ACTIVE' ? 'bg-emerald-50 text-emerald-600 border-emerald-100' : 'bg-orange-50 text-orange-600 border-orange-100'}`}>
                                                    {ic(item.status)}
                                                </span>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* TAB: LOAN VERIFICATION */}
                {activeTab === 'LOANS' && (
                    <div className="p-6">
                        <div className="flex flex-col md:flex-row justify-between items-center mb-6 gap-4">
                            <div className="flex items-center gap-3">
                                <div className="p-2 bg-orange-50 rounded-lg text-orange-600"><Banknote className="w-5 h-5" /></div>
                                <div>
                                    <h3 className="font-bold text-slate-800 text-sm">Loan Disbursal Queue</h3>
                                    <p className="text-xs text-slate-400">Verify and disburse sanctioned loans</p>
                                </div>
                            </div>
                            <div className="relative w-full md:w-80">
                                <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
                                <input
                                    value={searchTerm}
                                    onChange={e => setSearchTerm(e.target.value)}
                                    placeholder="Search by Student Name..."
                                    className="w-full pl-9 pr-4 py-2 bg-white border border-slate-200 rounded-lg text-sm font-semibold focus:ring-2 focus:ring-blue-500 outline-none shadow-sm"
                                />
                            </div>
                        </div>

                        <div className="rounded-xl border border-slate-200 overflow-hidden">
                            <table className="w-full text-left border-collapse">
                                <thead className="bg-slate-50 border-b border-slate-100">
                                    <tr>{['Date', 'Student', 'Down Payment (Paid)', 'Loan Amount (Pending)', 'Aadhar', 'Action'].map(h => <th key={h} className="p-4 text-xs font-bold text-slate-500 uppercase tracking-wider">{ic(h)}</th>)}</tr>
                                </thead>
                                <tbody className="divide-y divide-slate-50">
                                    {loanQueue.map(item => (
                                        <tr key={item.id} className="hover:bg-slate-50 transition-colors">
                                            <td className="p-4 text-slate-500 text-xs font-medium">{ic(item.enrollmentDate || '-')}</td>
                                            <td className="p-4">
                                                <div className="flex flex-col">
                                                    <span className="font-bold text-slate-800 text-sm flex items-center gap-2">
                                                        {ic(item.studentName)}
                                                        {isDuplicateAdmission(item) && (
                                                            <span className="inline-flex items-center gap-1 bg-red-50 text-red-600 border border-red-100 px-2 py-0.5 rounded text-[10px] font-bold uppercase animate-pulse shadow-sm" title="Duplicate Profile (same name prefix, course, and phone)">
                                                                <AlertCircle className="w-3 h-3 text-red-500" /> Duplicate
                                                            </span>
                                                        )}
                                                    </span>
                                                    <span className="text-xs text-slate-400">{ic(item.program)}</span>
                                                </div>
                                            </td>
                                            <td className="p-4 font-bold text-emerald-600 text-sm">₹ {(item.downPayment || 0).toLocaleString()} <span className="text-[10px] text-slate-400 font-normal">(RECVD)</span></td>
                                            <td className="p-4 font-black text-orange-600 text-sm">₹ {(item.loanAmount || 0).toLocaleString()}</td>
                                            <td className="p-4 text-xs font-mono text-slate-500">{ic(item.aadhar || 'Pending')}</td>
                                            <td className="p-4">
                                                <button
                                                    onClick={() => handleDisburseLoan(item)}
                                                    className="flex items-center gap-2 bg-slate-900 text-white px-4 py-2 rounded-lg text-xs font-bold hover:bg-black shadow-lg shadow-orange-100 transition-all hover:scale-105 active:scale-95"
                                                >
                                                    <CheckCircle className="w-3 h-3 text-emerald-400" /> Disburse Loan

                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                    {loanQueue.length === 0 && (
                                        <tr><td colSpan="6" className="p-12 text-center text-slate-400 font-medium italic">No pending loans found.</td></tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}


                {/* TAB: REPORTS */}
                {activeTab === 'REPORTS' && (
                    <div className="p-8">
                        <div className="flex justify-between items-center mb-8">
                            <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                                <Calendar className="w-5 h-5 text-slate-400" />
                                Monthly Breakdown
                            </h2>
                            <button onClick={() => window.print()} className="flex items-center gap-2 text-xs font-bold text-slate-500 hover:text-slate-800 transition hover:scale-105"><Printer className="w-4 h-4" /> Print Sheet</button>
                        </div>

                        <div className="rounded-xl border border-slate-200 overflow-hidden shadow-sm">
                            <table className="w-full text-sm text-left">
                                <thead className="bg-slate-800 text-white uppercase text-[10px] tracking-widest">
                                    <tr>
                                        <th className="p-4">Month</th>
                                        <th className="p-4 text-right">Cash</th>
                                        <th className="p-4 text-right">Online (UPI/QR)</th>
                                        <th className="p-4 text-right bg-slate-900 font-bold text-orange-400">Total</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {stats.monthlyBreakdown.map((m, i) => (
                                        <tr key={i} className={`hover:bg-slate-50 transition ${m.total > 0 ? 'bg-white' : 'bg-slate-50/60'}`}>
                                            <td className="p-4 font-bold text-slate-600">{ic(m.month)}</td>
                                            <td className="p-4 text-right text-emerald-600 font-mono font-medium opacity-80">₹ {m.cash.toLocaleString()}</td>
                                            <td className="p-4 text-right text-blue-600 font-mono font-medium opacity-80">₹ {m.online.toLocaleString()}</td>
                                            <td className="p-4 text-right font-bold text-slate-800 font-mono bg-slate-50">₹ {m.total.toLocaleString()}</td>
                                        </tr>
                                    ))}
                                    <tr className="bg-slate-100 border-t-2 border-slate-200">
                                        <td className="p-4 font-black text-slate-800 text-xs uppercase tracking-widest">Grand Total</td>
                                        <td className="p-4 text-right font-bold text-emerald-700">₹ {stats.monthlyBreakdown.reduce((a, b) => a + b.cash, 0).toLocaleString()}</td>
                                        <td className="p-4 text-right font-bold text-blue-700">₹ {stats.monthlyBreakdown.reduce((a, b) => a + b.online, 0).toLocaleString()}</td>
                                        <td className="p-4 text-right font-black text-slate-900 text-lg">₹ {stats.monthlyBreakdown.reduce((a, b) => a + b.total, 0).toLocaleString()}</td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}
            </div>

            {/* MODAL: PAYMENT MANAGER */}
            {
                selectedStudent && (
                    <StudentManager
                        student={selectedStudent}
                        onClose={() => setSelectedStudent(null)}
                        refreshData={fetchData}
                        userProfile={userProfile}
                    />
                )
            }

            {/* MODAL: ACADEMIC PROFILE (Retooling View) */}
            {
                viewProfile && (
                    <StudentAcademicProfile
                        student={viewProfile}
                        onClose={() => setViewProfile(null)}
                    // Optional: onUpdate if needed, but Retooling is mostly about payments triggering status
                    />
                )
            }
        </div >
    );
};

export default AccountantDashboard;
