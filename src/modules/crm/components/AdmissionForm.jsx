import React, { useState, useEffect, useMemo } from 'react';
import { shrinkImage } from '../../../utils/shrinkImage';
import { syncTeleStage } from '../../../services/teleService';
import { useLocation, useNavigate } from 'react-router-dom';
import { db } from '../../../firebase';
import { doc, getDoc, setDoc, updateDoc, Timestamp, arrayUnion, collection, query, where, getDocs, limit } from 'firebase/firestore';
import { clearAdmissionsCache } from '../../../services/cacheService';
import { uploadProofDataUrl, newPaymentId } from '../../../services/proofService';
import { fetchBatches } from '../../../services/batchService';
import { Card, Avatar, Layer } from '../../../components/j';
import { cleanPhone } from '../../../components/j/util';
import { useAsk } from '../../../components/j/Ask';
import { courseOptions, COURSE_GROUPS, optionFor } from '../../../utils/courseOptions';
import { CENTERS } from '../../../utils/centers';
import { useFeeStructure } from '../../../hooks/useFeeStructure';
import { sessionFor } from '../../../utils/academicYear';
import { enrolLimits, enrolDateProblem } from '../../../utils/enrolRule';

// The batch's start date becomes the enrolment date when it is allowed by the rule.
const batchStart = (b, current) => {
    const v = b?.startDate ? String(b.startDate).slice(0, 10) : '';
    return /^\d{4}-\d{2}-\d{2}$/.test(v) && !enrolDateProblem(v) ? v : current;
};
import { HOSTEL_BILLING, hostelAmount } from '../../../utils/feeData';
import { calculateInstallments, calculateFee, courseDeposit } from '../../../utils/calculations';
import { useHostelFees } from '../../../services/hostelService';
import { HostelFeesSheet } from '../../../components/j/HostelFees';
import { Ico, ic } from '../../../components/Ico';
import { saveStudentPhoto } from '../../../services/inventoryService';
import { hasSavedQuote } from '../../../services/leadService';

// Form pieces for the K2 admission screen (outside the component so inputs keep focus).
const bare = { border: 0, boxShadow: 'none', background: 'transparent', outline: 'none' };
const Field = ({ label, req, icon, ok, hint, children }) => (
    <label className="block min-w-0">
        <span className="block text-[12.5px] font-bold mb-1.5">{ic(label)}{req && <span style={{ color: 'var(--late)' }}> *</span>}</span>
        <span className="flex items-center gap-2.5 rounded-[14px] px-3.5 min-h-[48px]" style={{ background: 'var(--panel)', boxShadow: '0 0 0 1px var(--line)' }}>
            {icon && <span aria-hidden="true">{ic(icon)}</span>}{ic(children)}{ok && <span aria-hidden="true" className="text-[13px] font-bold" style={{ color: 'var(--ok)' }}><Ico e="✓" /></span>}
        </span>
        {hint && <span className="block text-[12px] mt-1 ml-1" style={{ color: 'var(--muted)' }}>{ic(hint)}</span>}
    </label>
);

const Chips = ({ label, value, onPick, list }) => (
    <div className="min-w-0">
        <span className="block text-[12.5px] font-bold mb-1.5">{ic(label)}</span>
        <div className="flex flex-wrap gap-2">
            {list.map(([v, l]) => (
                <button key={v} type="button" aria-pressed={value === v} onClick={() => onPick(v)} className="rounded-full px-3.5 py-[9px] text-[13px] font-semibold transition-colors"
                    style={value === v ? { background: 'var(--ink)', color: 'var(--on-ink)' } : { background: 'var(--panel)', boxShadow: '0 0 0 1px var(--line)' }}>{ic(l)}</button>
            ))}
        </div>
    </div>
);

const Row = ({ label, icon, text }) => (
    <div className="min-w-0"><span className="block text-[12.5px] font-bold mb-1.5">{ic(label)}</span>
        <div className="flex items-center gap-2.5 rounded-[14px] px-3.5 py-3 text-[14px]" style={{ background: 'var(--panel)', boxShadow: '0 0 0 1px var(--line)' }}><span aria-hidden="true">{ic(icon)}</span><span className="flex-1 min-w-0 break-words">{ic(text)}</span><span style={{ color: 'var(--ok)' }} className="font-bold"><Ico e="✓" /></span></div></div>
);

// Direct admissions (no enquiry opened first) must still say where the family came from.
const CASTES = ['General (Open)', 'OBC', 'SC', 'ST', 'VJ / DT (NT-A)', 'NT-B', 'NT-C', 'NT-D', 'SBC', 'SEBC', 'EWS', 'Other'];
const LEAD_SOURCES = [['WALK_IN', 'Walk-in'], ['PHONE_CALL', 'Phone call'], ['WEBSITE', 'Website'], ['EVENT', 'School talk'], ['REFERRAL', 'Friend'], ['SOCIAL_MEDIA', 'Instagram'], ['OTHER', 'Other']];

const ORD = ['1st', '2nd', '3rd', '4th', '5th', '6th'];
// The instalment plan (1st, 2nd …) with dates; the token counts toward the 1st.
const InstalList = ({ plan, token }) => (
    <div className="rounded-2xl p-3.5" style={{ background: 'var(--cream)' }}>
        <p className="text-[12.5px] font-bold mb-2"><Ico e="🗓️" /> Instalments</p>
        {plan.map((x, i) => (
            <div key={i} className="flex items-center justify-between gap-3 py-1.5 text-[13.5px]" style={{ borderTop: i ? '1px solid var(--line)' : 0 }}>
                <span><b>{ic(ORD[i] || `${i + 1}th`)} instalment</b> <span style={{ color: 'var(--muted)' }}>· {ic(x.dueDate)}</span></span>
                <b className="tabular-nums">₹{Math.round(x.amount).toLocaleString('en-IN')}</b>
            </div>
        ))}
        {token > 0 && <p className="text-[12px] mt-1.5" style={{ color: 'var(--muted)' }}>The ₹{token.toLocaleString('en-IN')} token paid now counts toward the 1st instalment.</p>}
    </div>
);

const AdmissionFormBody = ({ userProfile, currentCenter, savedQuote }) => {
    const location = useLocation();
    const navigate = useNavigate();
    const { ask, sheet } = useAsk();
    const leadData = location.state?.lead || {};
    // The quote saved on the enquiry wins over the short one the leads board passes.
    const quoteData = savedQuote || location.state?.quote || {};

    const { feeStructures } = useFeeStructure();

    const [loading, setLoading] = useState(false);
    const [step, setStep] = useState(0);
    const [stepErr, setStepErr] = useState('');
    const [showHostel, setShowHostel] = useState(false);
    const hostel = useHostelFees();

    // Batch State
    const [batches, setBatches] = useState([]);
    const [filteredBatches, setFilteredBatches] = useState([]);
    const [selectedBatchObj, setSelectedBatchObj] = useState(null);

    // Duplicate Check State
    const [existingLead, setExistingLead] = useState(null);
    const [admitted, setAdmitted] = useState(null); // active admission already on this student phone
    const [photo, setPhoto] = useState(null); // { file, url } student photo, uploaded after the admission is saved
    useEffect(() => () => { if (photo?.url) URL.revokeObjectURL(photo.url); }, [photo]);

    // Form State
    const [formData, setFormData] = useState({
        // Personal
        studentName: leadData.studentName || '',
        dob: '',
        gender: 'Male',
        category: 'General',
        email: '',
        admissionDate: new Date().toISOString().split('T')[0], // Default Today

        // Background Info
        source: leadData.source || (leadData.teleLeadId || leadData.campaignName ? 'Telecalling' : 'Walk-in'),
        referrer: leadData.referrer || leadData.bdeName || leadData.sourceDetails || '',
        previousSchool: leadData.school || '',
        currentGrade: leadData.currentGrade || '',
        board: '',
        marks10: '',
        tieUpCollege: '',

        // Contact
        phone: leadData.phone || '',
        parentPhone: leadData.parentPhone || '',
        fatherName: leadData.fatherName || '', // New Field
        motherName: leadData.motherName || '', // New Field
        address: leadData.address || '',
        city: leadData.city || 'Nashik',
        pincode: '',

        // Academic
        // NEW: Admission Mode
        admissionMode: 'ONLINE',
        hosteller: false,
        hostelPlan: '',
        hostelBilling: 'YEARLY',

        school: '',
        standard: quoteData.standard || '',
        program: quoteData.selectedProgram || leadData.courseInterest || '',
        batch: quoteData.batchId || '',
        batchName: quoteData.batchName || '',
        // From the fee quote, kept with the admission for Accounts.
        quoteDiscount: quoteData.discount || 0,
        discountReason: quoteData.discountReason || '',
        discountNote: quoteData.discountNote || '',

        // Fee & Token
        totalFee: quoteData.finalFee || '',
        tokenAmount: '',
        paymentMode: '', // which account the token went into: must be picked (Aditya, 14 Dec 2026)
        enrollmentDate: '', // NEW: Custom Start Date
        leadSource: '', // direct admission: where the family heard of us
        caste: leadData.caste || '',
        remarks: '',
        proofImage: null,

        // NEW: Loan Management
        aadhar: leadData.aadhar || '',
        paymentPlan: quoteData.plan === 'LOAN' ? 'LOAN' : 'INSTALLMENT', // INSTALLMENT or LOAN
        loanAmount: '',
        downPayment: ''
    });

    // Determine Center
    const isDirector = userProfile?.role?.toUpperCase() === 'DIRECTOR';
    
    // NEW: Selected Center State for Cross-Center Admissions
    const [selectedCenterId, setSelectedCenterId] = useState(() => {
        if (isDirector) {
            if (leadData.centerId) return leadData.centerId;
            if (currentCenter?.id) return currentCenter.id;
            return 'UN_COLLEGE';
        }
        return userProfile?.centerId || 'UN_COLLEGE';
    });

    // Alias centerId to selectedCenterId so rest of code works as-is
    const centerId = selectedCenterId;
    const centerInfo = CENTERS[selectedCenterId] || CENTERS['UN_COLLEGE'];

    // 1. Initial Load of Batches (Now reacts to selectedCenterId)
    useEffect(() => {
        if (selectedCenterId) {
            const load = async () => {
                try {
                    const allBatches = await fetchBatches(selectedCenterId);
                    setBatches(allBatches || []);
                    // Reset the batch when the centre changes (keep the quote's batch if it belongs here)
                    setFormData(prev => ((allBatches || []).some(b => b.id === prev.batch) ? prev : { ...prev, batch: '', batchName: '' }));
                    setSelectedBatchObj((allBatches || []).find(b => b.id === quoteData.batchId) || null);
                } catch (err) {
                    console.error("Failed to load batches", err);
                }
            };
            load();
        }
    }, [selectedCenterId]);

    // 2. Filtering Logic for Batches
    useEffect(() => {
        if (!formData.standard) {
            setFilteredBatches([]);
            return;
        }

        // Map Standard String to Code
        let code = "";
        if (formData.standard.includes("11th JEE")) code = "JEE_11";
        else if (formData.standard.includes("11th NEET")) code = "NEET_11";
        else if (formData.standard.includes("12th JEE")) code = "JEE_12";
        else if (formData.standard.includes("12th NEET")) code = "NEET_12";
        else if (formData.standard.includes("MHT CET 1 Year")) code = "MHT_CET_12";
        else if (formData.standard.includes("MHT CET 2 Year")) code = "MHT_CET_11";
        else if (formData.standard.includes("8th")) code = "FOUNDATION_8";
        else if (formData.standard.includes("9th")) code = "FOUNDATION_9";
        else if (formData.standard.includes("10th")) code = "FOUNDATION_10";

        if (code) {
            const matches = batches.filter(b => b.course === code);
            setFilteredBatches(matches);
        } else {
            setFilteredBatches([]);
        }
    }, [formData.standard, batches]);

    const handleChange = (e) => {
        setFormData({ ...formData, [e.target.name]: e.target.value });
    };

    // Check for Existing Lead (Enhanced: Name & Phones)
    const checkLeadExistence = async (e) => {
        const { name } = e.target;
        const isPhone = name === 'phone' || name === 'parentPhone';
        // "+91 98765 43210" becomes 9876543210, the way every search looks for it.
        const value = isPhone ? (cleanPhone(e.target.value) || e.target.value) : e.target.value;
        if (isPhone && value !== e.target.value) setFormData(prev => ({ ...prev, [name]: value }));
        if (!value || value.length < 3) return;

        // Student phone already admitted: stop here, not at Send to Accounts.
        if (name === 'phone' && String(value).replace(/\D/g, '').length >= 10) {
            try {
                const p = String(value).replace(/\D/g, '').slice(-10);
                const as = await getDocs(query(collection(db, "admissions"), where("phone", "==", p), limit(5)));
                const clash = as.docs.map(d => ({ id: d.id, ...d.data() }))
                    .find(a => !['REFUNDED', 'CANCELLED', 'REJECTED'].includes(String(a.status || '').toUpperCase()) && !(Number(a.refundAmount) > 0));
                if (clash) { setExistingLead(null); setAdmitted(clash); return; }
            } catch (err) { console.error('Admission check failed', err); }
        }

        // Skip check if we already have lead data passed in (Proper Conversion)
        if (leadData?.id) return;

        try {
            const leadsRef = collection(db, "leads");
            let potentialLead = null;

            if (name === 'phone' || name === 'parentPhone') {
                if (value.length < 10) return; // Min length for phone


                // Check BOTH phone fields in DB for this number
                // (e.g. Father's number might be saved as primary phone in lead)
                const q1 = query(leadsRef, where("phone", "==", value), limit(5));
                const q2 = query(leadsRef, where("parentPhone", "==", value), limit(5));

                const [snap1, snap2] = await Promise.all([getDocs(q1), getDocs(q2)]);

                if (!snap1.empty) potentialLead = { id: snap1.docs[0].id, ...snap1.docs[0].data() };
                else if (!snap2.empty) potentialLead = { id: snap2.docs[0].id, ...snap2.docs[0].data() };

            } else if (name === 'studentName') {
                // Exact Name Match
                const qName = query(leadsRef, where("studentName", "==", value));
                const snapName = await getDocs(qName);
                if (!snapName.empty) potentialLead = { id: snapName.docs[0].id, ...snapName.docs[0].data() };
            }

            if (potentialLead && potentialLead.id !== leadData?.id) {
                setExistingLead(potentialLead);
            }
        } catch (error) {
            console.error("Error checking for existing lead:", error);
        }
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!userProfile?.uid) {
            await ask({ title: 'Your login has expired', body: 'Refresh the page and log in again.' });
            return;
        }

        // MANDATORY CHECKS
        if (!formData.caste) {
            setStep(0); setStepErr('Pick the caste category.');
            await ask({ title: 'Pick the caste category', body: 'Caste is compulsory. Pick it on the Student step.' });
            return;
        }
        if (!formData.proofImage) {
            await ask({ title: 'Add the payment proof', body: 'Upload a screenshot or photo of the receipt before sending.' });
            return;
        }
        if (!formData.enrollmentDate) {
            await ask({ title: 'Pick the enrolment date', body: "It's the batch start date, when the first part is paid." });
            return;
        }
        const enrolProblem = enrolDateProblem(formData.enrollmentDate);
        if (enrolProblem) {
            await ask({ title: 'That enrolment date is not allowed', body: enrolProblem });
            return;
        }

        // STRICT: one admission per student phone number (refunded or cancelled ones don't count).
        setLoading(true);
        try {
            // Student phone only: siblings may share a parent's number.
            const p = String(formData.phone || '').replace(/\D/g, '').slice(-10);
            const snaps = p.length === 10 ? [await getDocs(query(collection(db, "admissions"), where("phone", "==", p), limit(5)))] : [];
            const clash = snaps.flatMap(sn => sn.docs.map(d => ({ id: d.id, ...d.data() })))
                .find(a => !['REFUNDED', 'CANCELLED', 'REJECTED'].includes(String(a.status || '').toUpperCase()) && !(Number(a.refundAmount) > 0));
            if (clash) {
                await ask({ title: 'This number already has an admission', body: `${clash.studentName || 'A student'}${clash.rollNumber ? ` (roll no ${clash.rollNumber})` : ''}, booked by ${clash.bookedBy || clash.counsellorName || 'someone'}. Open that student instead, or ask the Director if this is a sibling.` });
                setLoading(false);
                return;
            }
        } catch (err) {
            console.error('Duplicate admission check failed', err);
            await ask({ title: "Couldn't check for duplicates", body: 'Check the internet connection and try again.' });
            setLoading(false);
            return;
        }

        try {
            const phone = cleanPhone(formData.phone) || formData.phone;
            const parentPhone = cleanPhone(formData.parentPhone) || formData.parentPhone;
            const admissionId = `ADM-${Date.now()}`;
            const admissionRef = doc(db, "admissions", admissionId);

            // 1. Resolve or Auto-Create CRM Lead
            let finalLeadId = leadData.id || null;
            let isNewLeadCreated = false;
            let resolvedLeadData = leadData.id ? leadData : null; // Keep track of the lead's existing data

            if (!finalLeadId && formData.phone) {
                const q = query(collection(db, "leads"), where("phone", "==", phone), limit(5));
                const snap = await getDocs(q);
                if (!snap.empty) {
                    finalLeadId = snap.docs[0].id;
                    resolvedLeadData = snap.docs[0].data(); // Capture the existing lead data
                } else {
                    const newLeadRef = doc(collection(db, "leads"));
                    finalLeadId = newLeadRef.id;
                    isNewLeadCreated = true;
                    await setDoc(newLeadRef, {
                        id: finalLeadId,
                        studentName: formData.studentName,
                        phone,
                        parentPhone,
                        centerId: centerId,
                        counsellorId: userProfile?.uid || userProfile?.id || "unknown",
                        counsellorName: userProfile?.name || "Team",
                        status: 'UNDER_VERIFICATION', // becomes CONVERTED when Accounts verifies
                        source: LEAD_SOURCES.find(x => x[0] === formData.leadSource)?.[1] || 'Direct admission',
                        sourceDetails: { enteredBy: userProfile?.name || 'Team', directAdmission: true },
                        admissionId: admissionId,
                        courseInterest: formData.program,
                        createdAt: Timestamp.now(),
                        timeline: [{
                            type: "DIRECT_ADMISSION",
                            result: "Lead Created (Direct Admission)",
                            note: `Direct Admission Taken by ${userProfile?.name || "Team"}. Token: ₹${Number(formData.tokenAmount).toLocaleString()}`,
                            date: new Date(),
                            by: userProfile?.name || "Team"
                        }]
                    });
                }
            }

            // Token proof as a file, not inside the record (Firebase bill, 17 Dec
            // 2026). If the upload fails (bad network) keep the old inline copy so
            // the admission is never lost; the clean-up script moves it later.
            const tokenPaymentId = newPaymentId();
            let tokenProof = {};
            if (formData.proofImage) {
                try { tokenProof = { proofPath: await uploadProofDataUrl(admissionRef.id, tokenPaymentId, formData.proofImage) }; }
                catch (err) { console.error('Proof upload failed, saving inline', err); tokenProof = { proofImage: formData.proofImage }; }
            }
            const admissionData = {
                ...formData,
                phone,
                parentPhone,
                id: admissionId,
                leadId: finalLeadId || null,
                centerId: centerId || null,
                centerName: centerInfo?.name || centerId || null,
                
                // INHERIT Counsellor from Lead (If it exists), otherwise use current user
                counsellorId: resolvedLeadData?.assignedTo || userProfile.uid || userProfile.id || "Unknown",
                counsellorName: resolvedLeadData?.assignedByName || userProfile.name || "Team",
                
                // Track who actually filled the form (e.g., Manager)
                bookedById: userProfile.uid || userProfile.id || "Unknown",
                bookedBy: userProfile.name || "Team",

                // Admission Mode
                admissionMode: formData.admissionMode || 'ONLINE',
                hosteller: !!formData.hosteller,
                securityDeposit: courseDeposit(feeStructures?.[formData.program]), // refundable, inside the fee, on its own receipt
                ...(formData.hosteller ? {
                    hostelPlan: formData.hostelPlan || hostel.plans[0]?.id || null,
                    hostelBilling: formData.hostelBilling || 'YEARLY',
                    hostelFee: hostelAmount(hostel, formData.hostelPlan || hostel.plans[0]?.id, formData.hostelBilling),
                    hostelDeposit: hostel.deposit || null,
                } : {}),
                retoolingStatus: (formData.admissionMode === 'ONLINE') ? 'PENDING' : 'NA', // Default Retooling Status for Online

                // Batch Info
                batchId: formData.batch || null,
                batchName: formData.batchName || null,
                batchAssigned: formData.batchName || null, // FIX: Direct Enrollment (Matches BatchDetails Query)

                enrollmentDate: formData.enrollmentDate || null, // SAVE DATE
                // Instalment plan shown on the form (1st, 2nd …) so Accounts, Recovery and the parent app see the same dates.
                ...(instalPlan.length ? { installments: instalPlan.map(x => ({ n: x.id, amount: x.amount, dueDate: x.dueDate })) } : {}),

                // Financials
                amount: Number(formData.totalFee), // Total Agreed Fee
                totalPaid: Number(formData.tokenAmount), // Initial Token
                status: 'PENDING_APPROVAL',

                // Payment History
                payments: [{
                    id: tokenPaymentId,
                    amount: Number(formData.tokenAmount),
                    date: Timestamp.now(),
                    mode: formData.paymentMode,
                    type: "Token / Booking",
                    ...tokenProof,
                }],
                // Token proof at the top too (Accounts' finalise page reads it there).
                ...tokenProof,

                createdAt: Timestamp.now(),
                updatedAt: Timestamp.now(),
                academicYear: sessionFor(new Date()).key,

                // NEW: Loan Fields
                aadhar: formData.aadhar,
                paymentPlan: formData.paymentPlan,
                loanAmount: Number(formData.loanAmount) || 0,
                downPayment: Number(formData.downPayment) || 0
            };

            await setDoc(admissionRef, admissionData);
            clearAdmissionsCache();
            // Student photo (optional). A failed upload never blocks the admission;
            // it can be added later on the profile or the ID card page.
            if (photo?.file) {
                try { await saveStudentPhoto(admissionRef.id, photo.file); }
                catch (err) { console.error('Photo upload failed', err); }
            }

            // 2. Update Lead Status (if exists and not newly created)
            if (finalLeadId && !isNewLeadCreated) {
                const leadRef = doc(db, "leads", finalLeadId);
                const timelineEntry = {
                    type: "ADMISSION_TAKEN",
                    result: `Admission Created`,
                    note: `Admission Taken by ${userProfile.name || "Team"}. Token: ₹${Number(formData.tokenAmount).toLocaleString()}. Mode: ${formData.paymentMode}`,
                    date: new Date(),
                    by: userProfile.name || "Team"
                };

                // The counsellor may correct the name (e.g. a spelling mistake in the
                // enquiry); the enquiry takes the corrected name too.
                const newName = formData.studentName.trim();
                const oldName = (leadData?.studentName || '').trim();
                const renamed = newName && oldName && newName !== oldName;
                const entries = [timelineEntry];
                if (renamed) entries.push({ type: 'CHANGE', field: 'studentName', from: oldName, to: newName, result: 'Name corrected', note: `Name corrected from "${oldName}" to "${newName}" at admission`, date: new Date(), by: userProfile.name || 'Team', role: userProfile.role || '' });
                await updateDoc(leadRef, {
                    status: 'UNDER_VERIFICATION',
                    admissionId: admissionId,
                    ...(renamed ? { studentName: newName } : {}),
                    timeline: arrayUnion(...entries)
                });
                if (leadData?.teleLeadId) syncTeleStage(leadData, 'UNDER_VERIFICATION', userProfile);
            }

            await ask({ tone: 'ok', emoji: '✅', title: 'Sent to Accounts', body: 'They will verify the payment and give the roll number.' });
            navigate('/staff/dashboard');

        } catch (error) {
            console.error(error);
            await ask({ title: "Couldn't save the admission", body: error.message });
        }
        setLoading(false);
    };

    // --- RENDER (board K2: five steps, summary on the right) ---
    const STEPS = [['Student', '🧑‍🎓', 'Who is joining'], ['Parents', '👨‍👩‍👧', 'Contact and address'], ['Course', '📚', 'Batch from the quote'], ['Fees', '💳', 'Token and proof'], ['Review', '✅', 'Check and send']];
    const digits = (v) => String(v || '').replace(/\D/g, '');
    const inr = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
    const options = courseOptions(feeStructures, centerId === 'PRAYAS');
    // An enquiry stores the course by name; turn it into the fee course once fees load.
    useEffect(() => {
        if (!feeStructures || feeStructures[formData.program]) return;
        const o = optionFor(courseOptions(feeStructures, centerId === 'PRAYAS'), formData.program);
        if (o) setFormData(prev => ({ ...prev, program: o.key, standard: o.standard, totalFee: prev.totalFee || feeStructures[o.key]?.total || '' }));
    }, [feeStructures, centerId]); // eslint-disable-line react-hooks/exhaustive-deps
    const optValue = formData.standard && options.some(o => o.value === `${formData.program}|${formData.standard}`) ? `${formData.program}|${formData.standard}` : formData.program;
    // Discount guard (Director, 6 Dec 2026): above 65% off tuition needs the
    // Director's OK. Typing a lower agreed fee here must not get round that:
    // the floor is the 65% fee, or the Director-approved quote's fee.
    const feeFloor = useMemo(() => {
        if (['DIRECTOR', 'MANAGER', 'ACCOUNTANT'].includes(String(userProfile?.role || '').toUpperCase())) return 0;
        if (!formData.program || !feeStructures?.[formData.program]) return 0;
        const atLimit = calculateFee(formData.program, 65, 'NONE', feeStructures)?.landingFee || 0;
        const approved = quoteData.approvalStatus === 'APPROVED' && quoteData.selectedProgram === formData.program ? Number(quoteData.finalFee) || 0 : 0;
        return approved ? Math.min(approved, atLimit) : atLimit;
    }, [formData.program, feeStructures, userProfile?.role]); // eslint-disable-line react-hooks/exhaustive-deps
    const feeTooLow = feeFloor > 0 && Number(formData.totalFee) > 0 && Number(formData.totalFee) < feeFloor;
    const problems = [
        !formData.studentName.trim() ? 'Type the student\'s full name.' : !formData.caste ? 'Pick the caste category.' : (!leadData?.id && !formData.leadSource ? 'Pick how they heard of us, so this admission has a source.' : ''),
        !formData.fatherName.trim() || !formData.motherName.trim() ? 'Type both parents\' names.' : !cleanPhone(formData.phone) ? 'Type the student\'s 10-digit phone number.' : formData.parentPhone && !cleanPhone(formData.parentPhone) ? 'The father\'s phone needs 10 digits. Fix it or leave it empty.' : '',
        !formData.program || !feeStructures?.[formData.program] ? 'Pick the course.' : '',
        !(Number(formData.totalFee) > 0) ? 'Type the agreed fee.' : feeTooLow ? `The agreed fee is below ${inr(feeFloor)}, more than the 65% limit. Make a fee quote and ask the Director first.` : !(Number(formData.tokenAmount) > 0) ? 'Type the token paid now.' : !formData.paymentMode ? 'Pick the account the token was paid into.' : !formData.proofImage ? 'Add the payment proof.' : !formData.enrollmentDate ? 'Pick the enrolment date.' : (enrolDateProblem(formData.enrollmentDate) || ''),
        '',
    ];
    const done = problems.map(p => !p);
    const ROLL_PREFIX = { UN_NASHIK_RD: '110', UN_COLLEGE: '111', PRAYAS: '112' };
    const rollPreview = `${ROLL_PREFIX[centerId] || '1··'} ${String(new Date().getFullYear() + (new Date().getMonth() === 11 ? 1 : 0)).slice(-2)} ····`;
    const instalPlan = useMemo(() => (formData.paymentPlan !== 'LOAN' && Number(formData.totalFee) > 0 && feeStructures?.[formData.program] && formData.enrollmentDate
        ? calculateInstallments(Number(formData.totalFee), formData.program, 'INSTALLMENT', feeStructures, formData.enrollmentDate).filter(x => Number(x.amount) > 0)
        : []), [formData.paymentPlan, formData.totalFee, formData.program, formData.enrollmentDate, feeStructures]);
    const courseName = formData.standard || feeStructures?.[formData.program]?.name || '';
    const next = () => {
        const p = problems[step];
        if (p) { setStepErr(p); return; }
        setStepErr(''); setStep(s => Math.min(4, s + 1)); window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    const goStep = (i) => {
        const block = problems.slice(0, i).findIndex(Boolean);
        if (block !== -1 && block < i) { setStep(block); setStepErr(problems[block]); return; }
        setStepErr(''); setStep(i);
    };
    const pickCourse = (value) => {
        const o = options.find(x => x.value === value);
        if (!o) { setFormData(prev => ({ ...prev, program: '', standard: '', totalFee: '' })); return; }
        const courseObj = feeStructures?.[o.key];
        setFormData(prev => ({ ...prev, program: o.key, standard: o.standard, totalFee: quoteData.selectedProgram === o.key && quoteData.finalFee ? quoteData.finalFee : courseObj?.total, batch: '', batchName: '' }));
        setSelectedBatchObj(null);
    };
    const set = (k, v) => setFormData(prev => ({ ...prev, [k]: v }));
    const input = (name, props = {}) => <input name={name} value={formData[name] ?? ''} onChange={handleChange} className="flex-1 min-w-0 py-3 text-[14.5px]" style={bare} {...props} />;

    return (
        <div className="flex flex-col gap-4">
            {ic(sheet)}
            {admitted && (
                <Layer>
                    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4" style={{ background: 'rgba(29,42,34,.45)' }}>
                        <div role="alertdialog" aria-modal="true" aria-labelledby="adm-dup" className="kap jb-rise w-full max-w-md rounded-[24px] p-5" style={{ background: 'var(--panel)', color: 'var(--ink)', boxShadow: '0 24px 60px rgba(29,42,34,.25)' }}>
                            <div className="rounded-2xl p-4" style={{ background: 'var(--t-coral)' }}>
                                <b id="adm-dup" className="block text-[16px]"><Ico e="⛔" /> This student is already admitted</b>
                                <p className="text-[13px] mt-1">A number can have only one admission. Open the student to take a payment or make changes.</p>
                            </div>
                            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13.5px] mt-4">
                                <dt style={{ color: 'var(--muted)' }}>Student</dt><dd className="font-bold">{ic(admitted.studentName || 'Not recorded')}</dd>
                                <dt style={{ color: 'var(--muted)' }}>Roll no</dt><dd className="font-bold">{ic(admitted.rollNumber || 'Not given yet')}</dd>
                                <dt style={{ color: 'var(--muted)' }}>Booked by</dt><dd className="font-bold">{ic(admitted.bookedBy || admitted.counsellorName || 'Not recorded')}</dd>
                            </dl>
                            <div className="flex flex-col gap-2 mt-4">
                                <button type="button" onClick={() => navigate(`/staff/student/${admitted.id}`)} className="jb-act jb-act-ink justify-center !py-3">Open the student</button>
                                <button type="button" onClick={() => { setAdmitted(null); setFormData(f => ({ ...f, phone: '' })); }} className="jb-act jb-act-soft justify-center !py-3">Use a different number</button>
                            </div>
                            <p className="text-[12px] mt-3" style={{ color: 'var(--muted)' }}>If this is a sibling with the same number, ask the Director.</p>
                        </div>
                    </div>
                </Layer>
            )}
            {existingLead && (
                <Layer>
                    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4" style={{ background: 'rgba(29,42,34,.45)' }}>
                        <div className="kap jb-rise w-full max-w-md rounded-[24px] p-5" style={{ background: 'var(--panel)', color: 'var(--ink)', boxShadow: '0 24px 60px rgba(29,42,34,.25)' }}>
                            <div className="rounded-2xl p-4" style={{ background: 'var(--t-coral)' }}>
                                <b className="block text-[16px]"><Ico e="⚠️" /> This number is already an enquiry</b>
                                <p className="text-[13px] mt-1">Take the admission from that enquiry so its full history stays together.</p>
                            </div>
                            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13.5px] mt-4">
                                <dt style={{ color: 'var(--muted)' }}>Student</dt><dd className="font-bold">{ic(existingLead.studentName)}</dd>
                                <dt style={{ color: 'var(--muted)' }}>Stage</dt><dd className="font-bold">{String(existingLead.status || '').replace(/_/g, ' ').toLowerCase()}</dd>
                                <dt style={{ color: 'var(--muted)' }}>Counsellor</dt><dd className="font-bold">{ic(existingLead.assignedByName || 'Not assigned')}</dd>
                            </dl>
                            <div className="flex flex-col gap-2 mt-4">
                                <button type="button" onClick={() => navigate(`/staff/leads/${existingLead.id}`)} className="jb-act jb-act-ink justify-center !py-3">Open the enquiry</button>
                                <button type="button" onClick={() => setExistingLead(null)} className="jb-act jb-act-soft justify-center !py-3">Continue here (links to that enquiry)</button>
                            </div>
                        </div>
                    </div>
                </Layer>
            )}
            {showHostel && <HostelFeesSheet onClose={() => setShowHostel(false)} />}

            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="text-[30px] sm:text-[34px] font-extrabold tracking-tight leading-tight">New admission</h1>
                    <p className="text-[13.5px]" style={{ color: 'var(--muted)' }}>Goes to Accounts to verify · {ic(centerInfo?.name)}</p>
                </div>
                {quoteData.finalFee ? <span className="rounded-full px-3.5 py-2 text-[13px] font-bold" style={{ background: 'var(--t-sage)' }}><Ico e="✓" /> Filled from the fee quote{ic(courseName ? ` · ${courseName}` : '')}</span> : null}
            </div>

            <section className="jb-rise rounded-[24px] px-4 sm:px-6 py-4" style={{ background: 'var(--panel)', boxShadow: 'var(--sh)' }}>
                <ol className="relative flex justify-between">
                    <span aria-hidden="true" className="absolute left-[22px] right-[22px] sm:left-[55px] sm:right-[55px] top-[19px] h-1 rounded" style={{ background: 'var(--track)' }} />
                    <span aria-hidden="true" className="absolute left-[22px] sm:left-[55px] top-[19px] h-1 rounded" style={{ background: 'var(--ok)', width: `calc((100% - 110px) * ${step / 4})`, transition: 'width .6s cubic-bezier(.65,0,.35,1)' }} />
                    {STEPS.map(([l, , sub], i) => {
                        const on = step === i, past = i < step && done[i];
                        return (
                            <li key={l} className="relative z-[1] flex flex-col items-center text-center w-[44px] sm:w-[110px]">
                                <button type="button" onClick={() => goStep(i)} aria-current={on ? 'step' : undefined} aria-label={`Step ${i + 1}: ${l}`}
                                    className="w-[40px] h-[40px] rounded-full flex items-center justify-center text-[14px] font-extrabold"
                                    style={{ transition: 'background .35s ease, color .35s ease, transform .3s ease, box-shadow .35s ease', ...(on ? { background: 'var(--ink)', color: 'var(--on-ink)', transform: 'scale(1.1)', boxShadow: '0 0 0 6px rgba(29,42,34,.08)' } : past ? { background: 'var(--ok)', color: '#FFFFFF' } : { background: 'var(--panel)', color: 'var(--muted)', boxShadow: '0 0 0 2px var(--line)' }) }}>
                                    {ic(past ? '✓' : i + 1)}
                                </button>
                                <b className="hidden sm:block text-[13.5px] mt-2" style={{ fontWeight: on ? 800 : 600 }}>{ic(l)}</b>
                                <span className="hidden sm:block text-[11.5px]" style={{ color: 'var(--muted)' }}>{ic(sub)}</span>
                            </li>
                        );
                    })}
                </ol>
                <p className="sm:hidden text-center text-[13px] font-bold mt-2">Step {step + 1} · {ic(STEPS[step][0])}</p>
            </section>

            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-4 items-start">
                <form onSubmit={(e) => { if (step < 4) { e.preventDefault(); return; } handleSubmit(e); }} noValidate className="rounded-[24px] p-5 sm:p-6 min-w-0" style={{ background: 'var(--panel)', boxShadow: 'var(--sh)' }}>
                    <div key={step} className="jb-rise">
                        <div className="flex items-center gap-3 mb-5">
                            <span aria-hidden="true" className="w-11 h-11 rounded-2xl flex items-center justify-center text-[22px]" style={{ background: 'var(--t-butter)' }}>{ic(STEPS[step][1])}</span>
                            <div><h2 className="text-[20px] font-extrabold leading-tight">{ic(['Student details', 'Parents and address', 'Course and batch', 'Fees and token', 'Review and send'][step])}</h2>
                                <p className="text-[13px]" style={{ color: 'var(--muted)' }}>{ic(['As written on the Aadhaar card.', 'We call and WhatsApp these numbers.', 'Where and what the student will study.', 'Accounts checks the proof before the roll number is given.', 'Check once, then send to Accounts for verification.'][step])}</p></div>
                        </div>

                        {step === 0 && (
                            <div className="grid sm:grid-cols-2 gap-4">
                                <div className="sm:col-span-2 flex items-center gap-4 rounded-[18px] p-3.5" style={{ background: 'var(--cream)', boxShadow: '0 0 0 1px var(--line)' }}>
                                    {photo?.url
                                        ? <img src={photo.url} alt="Student photo" className="w-[72px] h-[72px] rounded-[22px] object-cover shrink-0" />
                                        : <span aria-hidden="true" className="w-[72px] h-[72px] rounded-[22px] grid place-items-center shrink-0 text-[22px]" style={{ background: 'var(--t-lilac)' }}><Ico e="📸" /></span>}
                                    <div className="min-w-0 flex-1">
                                        <b className="block text-[14px]">Student photo</b>
                                        <span className="block text-[12.5px]" style={{ color: 'var(--muted)' }}>Shows on the profile and the ID card. You can add it later too.</span>
                                        <div className="flex flex-wrap gap-2 mt-2">
                                            <label className="jb-act jb-act-ink !py-1.5 cursor-pointer">
                                                <input type="file" accept="image/*" capture="user" className="sr-only" aria-label="Student photo" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setPhoto({ file: f, url: URL.createObjectURL(f) }); }} />
                                                <Ico e="📸" /> {photo ? 'Change photo' : 'Add photo'}
                                            </label>
                                            {photo && <button type="button" className="jb-act jb-act-line !py-1.5" onClick={() => setPhoto(null)}>Remove</button>}
                                        </div>
                                    </div>
                                </div>
                                <Field label="Full name" req icon="👤" ok={!!formData.studentName.trim()} hint={leadData?.id ? 'Fix any spelling here. The enquiry gets the corrected name too.' : ''}>{input('studentName', { onBlur: checkLeadExistence, placeholder: 'Student name' })}</Field>
                                <Field label="Date of birth" icon="🎂">{input('dob', { type: 'date' })}</Field>
                                <Chips label="Gender" value={formData.gender} onPick={(v) => set('gender', v)} list={[['Female', 'Female'], ['Male', 'Male'], ['Other', 'Other']]} />
                                <Field label="Aadhaar number" icon="🪪" ok={digits(formData.aadhar).length === 12} hint="12 digits">{input('aadhar', { inputMode: 'numeric', maxLength: 12, placeholder: '12-digit number', onChange: (e) => set('aadhar', digits(e.target.value).slice(0, 12)) })}</Field>
                                <Field label="School or college" icon="🏫">{input('previousSchool', { placeholder: 'School name' })}</Field>
                                <Chips label="Board" value={formData.board} onPick={(v) => set('board', v)} list={[['CBSE', 'CBSE'], ['State', 'State'], ['ICSE', 'ICSE']]} />
                                <Field label="Class 10 marks" icon="📈" hint="Used for the merit discount">{input('marks10', { placeholder: 'e.g. 92%' })}</Field>
                                <Chips label="Studying in" value={formData.currentGrade} onPick={(v) => set('currentGrade', v)} list={['8th', '9th', '10th', '11th', '12th', 'Repeater'].map(x => [x, x])} />
                                <Field label="Email" icon="✉️">{input('email', { type: 'email', placeholder: 'student@example.com' })}</Field>
                                <label className="block"><span className="block text-[12.5px] font-bold mb-1.5">Caste category<span style={{ color: 'var(--late)' }}> *</span></span>
                                    <select name="caste" value={formData.caste} onChange={handleChange} required aria-required="true" aria-invalid={!formData.caste} className="jb-input" aria-label="Caste category" style={formData.caste ? undefined : { boxShadow: 'inset 0 0 0 1.5px var(--late)' }}>
                                        <option value="">Pick one</option>{CASTES.map(c => <option key={c}>{ic(c)}</option>)}</select></label>
                                {!leadData?.id && <Chips label="How did they hear of us? (no enquiry was opened)" value={formData.leadSource} onPick={(v) => set('leadSource', v)} list={LEAD_SOURCES} />}
                            </div>
                        )}

                        {step === 1 && (
                            <div className="grid sm:grid-cols-2 gap-4">
                                <Field label="Father's name" req icon="👨" ok={!!formData.fatherName.trim()}>{input('fatherName', { placeholder: 'Father\'s full name' })}</Field>
                                <Field label="Father's phone" icon="📞" ok={!!cleanPhone(formData.parentPhone)}>{input('parentPhone', { inputMode: 'tel', placeholder: '10-digit number', onBlur: checkLeadExistence })}</Field>
                                <Field label="Mother's name" req icon="👩" ok={!!formData.motherName.trim()}>{input('motherName', { placeholder: 'Mother\'s full name' })}</Field>
                                <Field label="Student's phone" req icon="📱" ok={!!cleanPhone(formData.phone)} hint="One admission per student number">{input('phone', { inputMode: 'tel', placeholder: '10-digit number', onBlur: checkLeadExistence })}</Field>
                                <Field label="City" icon="📍">{input('city', { placeholder: 'City' })}</Field>
                                <Field label="Pincode" icon="🏷️">{input('pincode', { inputMode: 'numeric', placeholder: '422001' })}</Field>
                                <label className="block sm:col-span-2"><span className="block text-[12.5px] font-bold mb-1.5">Home address</span>
                                    <textarea name="address" rows={2} value={formData.address} onChange={handleChange} placeholder="House, street, area" className="jb-input" /></label>
                            </div>
                        )}

                        {step === 2 && (
                            <div className="grid sm:grid-cols-2 gap-4">
                                <label className="block"><span className="block text-[12.5px] font-bold mb-1.5">Centre <span className="font-medium" style={{ color: 'var(--muted)' }}>· where the student studies</span></span>
                                    <select value={selectedCenterId} onChange={(e) => setSelectedCenterId(e.target.value)} className="jb-input">{Object.entries(CENTERS).filter(([id]) => id !== 'PRAYAS' || selectedCenterId === 'PRAYAS').map(([id, info]) => <option key={id} value={id}>{ic(info.name)}</option>)}</select></label>
                                <Chips label="Mode" value={formData.admissionMode} onPick={(v) => set('admissionMode', v)} list={[['OFFLINE', '🏫 Classroom'], ['ONLINE', '💻 Online']]} />
                                <label className="block sm:col-span-2"><span className="block text-[12.5px] font-bold mb-1.5">Course <span style={{ color: 'var(--late)' }}>*</span></span>
                                    <select value={optValue} onChange={(e) => pickCourse(e.target.value)} className="jb-input">
                                        <option value="">Pick the course</option>
                                        {COURSE_GROUPS.map(g => { const list = options.filter(o => o.group === g); return list.length ? <optgroup key={g} label={g}>{list.map(o => <option key={o.value} value={o.value}>{ic(o.label)}</option>)}</optgroup> : null; })}
                                    </select></label>
                                {formData.standard && (
                                    <div className="sm:col-span-2">
                                        <span className="block text-[12.5px] font-bold mb-1.5">Batch <span className="font-medium" style={{ color: 'var(--muted)' }}>· optional, can be set later</span></span>
                                        <div className="flex flex-wrap gap-2">
                                            <button type="button" onClick={() => { set('batch', ''); set('batchName', ''); setSelectedBatchObj(null); }} aria-pressed={!formData.batch} className="rounded-full px-3.5 py-[9px] text-[13px] font-semibold" style={!formData.batch ? { background: 'var(--ink)', color: 'var(--on-ink)' } : { background: 'var(--panel)', boxShadow: '0 0 0 1px var(--line)' }}>Set later</button>
                                            {filteredBatches.map(b => (
                                                <button key={b.id} type="button" aria-pressed={formData.batch === b.id} onClick={() => { setFormData(prev => ({ ...prev, batch: b.id, batchName: b.name || '', enrollmentDate: batchStart(b, prev.enrollmentDate) })); setSelectedBatchObj(b); }}
                                                    className="rounded-full px-3.5 py-[9px] text-[13px] font-semibold" style={formData.batch === b.id ? { background: 'var(--ink)', color: 'var(--on-ink)' } : { background: 'var(--panel)', boxShadow: '0 0 0 1px var(--line)' }}>
                                                    {ic(b.name)}{ic(b.startDate ? ` · ${new Date(b.startDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : '')}
                                                </button>
                                            ))}
                                            {filteredBatches.length === 0 && <span className="text-[13px] py-2" style={{ color: 'var(--muted)' }}>No batch made for this course at this centre yet.</span>}
                                        </div>
                                        {selectedBatchObj?.faculty?.length > 0 && (
                                            <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">{selectedBatchObj.faculty.map((f, i) => <div key={i} className="rounded-xl px-3 py-2 text-[12.5px]" style={{ background: 'var(--cream)' }}><b className="block">{ic(f.subject)}</b>{ic(f.name)}</div>)}</div>
                                        )}
                                    </div>
                                )}
                                <div className="sm:col-span-2 rounded-2xl p-4" style={{ background: 'var(--t-lilac)' }}>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <b className="text-[14px] mr-auto"><Ico e="🏠" /> Hosteller?</b>
                                        {[[false, 'Day scholar'], [true, 'Hosteller']].map(([val, label]) => (
                                            <button key={label} type="button" aria-pressed={formData.hosteller === val} onClick={() => set('hosteller', val)} className="rounded-full px-3.5 py-2 text-[13px] font-semibold" style={formData.hosteller === val ? { background: 'var(--ink)', color: 'var(--on-ink)' } : { background: 'var(--panel)' }}>{ic(label)}</button>
                                        ))}
                                        <button type="button" onClick={() => setShowHostel(true)} className="text-[13px] font-bold underline px-2">See hostel fees</button>
                                    </div>
                                    {formData.hosteller && (
                                        <div className="flex flex-wrap items-center gap-2 mt-3">
                                            <select name="hostelPlan" aria-label="Hostel" value={formData.hostelPlan || hostel.plans[0]?.id} onChange={handleChange} className="jb-input !w-auto">{hostel.plans.map(p => <option key={p.id} value={p.id}>{ic(p.name)}</option>)}</select>
                                            <select name="hostelBilling" aria-label="Hostel billing" value={formData.hostelBilling || 'YEARLY'} onChange={handleChange} className="jb-input !w-auto">{HOSTEL_BILLING.map(b => <option key={b.value} value={b.value}>{ic(b.label)}</option>)}</select>
                                            <b className="text-[13.5px]">{inr(hostelAmount(hostel, formData.hostelPlan || hostel.plans[0]?.id, formData.hostelBilling))}{ic(formData.hostelBilling === 'MONTHLY' ? '/month' : '/year')} + {inr(hostel.deposit)} deposit</b>
                                        </div>
                                    )}
                                    <p className="text-[12px] mt-2" style={{ color: 'var(--muted)' }}>Hostel fee is kept separate from the course fee.</p>
                                </div>
                                <label className="block"><span className="block text-[12.5px] font-bold mb-1.5">How they heard of us</span>
                                    <select name="source" value={formData.source} onChange={handleChange} className="jb-input">{['Walk-in', 'Social Media', 'UNSAT / Scholarship Exam', 'Referral', 'Google / Website', 'Seminar / Event', 'Telecalling', 'Other'].map(x => <option key={x}>{ic(x)}</option>)}</select></label>
                                {(formData.source === 'Referral' || formData.source === 'Other') ? <Field label="Referred by" icon="🤝">{input('referrer', { placeholder: 'Who referred?' })}</Field> : <Field label="Tie-up college" icon="🏛️">{input('tieUpCollege', { placeholder: 'If any' })}</Field>}
                            </div>
                        )}

                        {step === 3 && (
                            <div className="grid sm:grid-cols-2 gap-4">
                                <div className="sm:col-span-2"><Field label="Agreed fee" req icon="🧾" ok={Number(formData.totalFee) > 0}
                                    hint={formData.quoteDiscount ? `Includes the ${formData.quoteDiscount}% ${String(formData.discountReason || '').toLowerCase()} discount from the quote${formData.discountNote ? `: ${formData.discountNote}` : ''}.` : ''}>
                                    <span className="font-bold">₹</span>{input('totalFee', { inputMode: 'numeric', placeholder: 'Total fee', onChange: (e) => set('totalFee', digits(e.target.value)) })}</Field></div>
                                <Chips label="Plan" value={formData.paymentPlan} onPick={(mode) => setFormData(prev => ({ ...prev, paymentPlan: mode, loanAmount: mode === 'LOAN' ? Number(prev.totalFee) * 0.75 : '', downPayment: mode === 'LOAN' ? Number(prev.totalFee) * 0.25 : '', tokenAmount: mode === 'LOAN' ? Number(prev.totalFee) * 0.25 : prev.tokenAmount }))}
                                    list={[['INSTALLMENT', '🗓️ Instalments'], ['LOAN', '🏦 Education loan']]} />
                                {formData.paymentPlan === 'LOAN' ? (
                                    <div className="grid grid-cols-2 gap-3">
                                        <Field label="Down payment (25%)" icon="💵">{input('downPayment', { inputMode: 'numeric', onChange: (e) => { const dp = Number(digits(e.target.value)); setFormData(prev => ({ ...prev, downPayment: dp, tokenAmount: dp, loanAmount: Number(prev.totalFee) - dp })); } })}</Field>
                                        <Field label="Loan amount (75%)" icon="🏦">{input('loanAmount', { inputMode: 'numeric', onChange: (e) => set('loanAmount', digits(e.target.value)) })}</Field>
                                    </div>
                                ) : <div />}
                                <div>
                                    <span className="block text-[12.5px] font-bold mb-1.5">Token paid now <span style={{ color: 'var(--late)' }}>*</span></span>
                                    <div className="flex flex-wrap gap-2 mb-2">{[5000, 10000, 15000, 20000].map(v => (
                                        <button key={v} type="button" aria-pressed={Number(formData.tokenAmount) === v} onClick={() => set('tokenAmount', v)} className="rounded-full px-3.5 py-[9px] text-[13px] font-semibold" style={Number(formData.tokenAmount) === v ? { background: 'var(--ink)', color: 'var(--on-ink)' } : { background: 'var(--panel)', boxShadow: '0 0 0 1px var(--line)' }}>{inr(v)}</button>
                                    ))}</div>
                                    <Field label="" icon="₹">{input('tokenAmount', { inputMode: 'numeric', placeholder: 'Or type the amount', onChange: (e) => set('tokenAmount', digits(e.target.value)) })}</Field>
                                </div>
                                <label className="block"><span className="block text-[12.5px] font-bold mb-1.5">Into account <span style={{ color: 'var(--late)' }}>*</span></span>
                                    <select name="paymentMode" value={formData.paymentMode} onChange={handleChange} required aria-invalid={!formData.paymentMode} className="jb-input" style={formData.paymentMode ? undefined : { boxShadow: 'inset 0 0 0 1.5px var(--late)' }}>
                                        <option value="" disabled>Pick the account</option>
                                        {['KAP Online (RTGS/NEFT)', 'Cash', 'Cheque', 'KAP QR (AXIS)', 'Ujjivan QR', 'POS - SHS', 'SHS Online (RTGS/NEFT)'].map(x => <option key={x} value={x}>{ic(x)}</option>)}</select></label>
                                <div className="sm:col-span-2">
                                    <span className="block text-[12.5px] font-bold mb-1.5">Payment proof <span style={{ color: 'var(--late)' }}>*</span></span>
                                    <label className="flex items-center gap-3 rounded-[14px] px-3.5 py-3 cursor-pointer" style={{ background: 'var(--cream)', boxShadow: 'inset 0 0 0 1.5px var(--line)' }}>
                                        {formData.proofImage ? <img src={formData.proofImage} alt="Proof" className="w-10 h-10 object-cover rounded-lg" /> : <span aria-hidden="true" className="text-[22px]"><Ico e="📎" /></span>}
                                        <span className="flex-1 min-w-0"><b className="block text-[13.5px]">{ic(formData.proofImage ? 'Proof added' : 'Add a screenshot or photo of the receipt')}</b><span className="text-[12px]" style={{ color: 'var(--muted)' }}>JPG or PNG</span></span>
                                        {formData.proofImage && <span className="font-bold" style={{ color: 'var(--ok)' }}><Ico e="✓" /></span>}
                                        <input type="file" accept="image/*" className="sr-only" onChange={(e) => { const file = e.target.files[0]; if (file) shrinkImage(file).then(url => set('proofImage', url)).catch(() => alert('Could not read this photo. Try another one.')); }} />
                                    </label>
                                </div>
                                <div className="sm:col-span-2"><Field label="Enrolment date (first instalment from here)" req icon="📆" ok={!!formData.enrollmentDate && !enrolDateProblem(formData.enrollmentDate)} hint={enrolLimits().note}>
                                    {input('enrollmentDate', { type: 'date', min: enrolLimits().min, max: enrolLimits().max })}</Field></div>
                                {instalPlan.length > 0 && <div className="sm:col-span-2"><InstalList plan={instalPlan} token={Number(formData.tokenAmount) || 0} /></div>}
                            </div>
                        )}

                        {step === 4 && (
                            <div className="grid sm:grid-cols-2 gap-4">
                                <Row label="Student" icon="🧑‍🎓" text={[formData.studentName, formData.currentGrade && `Class ${formData.currentGrade}`, formData.phone && `+91 ${cleanPhone(formData.phone) || formData.phone}`].filter(Boolean).join(' · ')} />
                                <Row label="Parents" icon="👨‍👩‍👧" text={[formData.fatherName, formData.motherName, formData.parentPhone && `+91 ${cleanPhone(formData.parentPhone) || formData.parentPhone}`].filter(Boolean).join(' · ')} />
                                <Row label="Course" icon="📚" text={[courseName, formData.batchName || 'batch later', CENTERS[selectedCenterId]?.name, formData.admissionMode === 'ONLINE' ? 'Online' : 'Classroom', formData.hosteller ? 'Hosteller' : ''].filter(Boolean).join(' · ')} />
                                <Row label="Fee" icon="🧾" text={`${inr(formData.totalFee)} · ${formData.paymentPlan === 'LOAN' ? 'education loan' : 'instalments'} · from ${formData.enrollmentDate || '—'}`} />
 {instalPlan.length > 0 && <div className="sm:col-span-2"><InstalList plan={instalPlan} token={Number(formData.tokenAmount) || 0} /></div>}
                                <div className="sm:col-span-2"><Row label="Token" icon="💳" text={`${inr(formData.tokenAmount)} into ${formData.paymentMode}${formData.proofImage ? ' · proof attached' : ''}`} /></div>
                            </div>
                        )}

                        {stepErr && <p role="alert" className="mt-4 text-[13px] font-semibold px-3.5 py-2.5 rounded-xl" style={{ background: 'var(--t-coral)' }}>{ic(stepErr)}</p>}
                    </div>

                    <div className="flex items-center justify-between gap-3 mt-6 pt-5" style={{ borderTop: '1px solid var(--track)' }}>
                        <button type="button" onClick={() => { setStepErr(''); if (step === 0) navigate(-1); else setStep(step - 1); }} className="jb-act jb-act-soft !py-3 !px-5">← {ic(step === 0 ? 'Cancel' : 'Back')}</button>
                        <span className="text-[12.5px] hidden sm:inline" style={{ color: 'var(--muted)' }}>Step {step + 1} of 5</span>
                        {step < 4
                            ? <button key="next" type="button" onClick={next} className="jb-act jb-act-ink !py-3 !px-5">Next →</button>
                              : <button key="send" type="submit" disabled={loading || problems.some(Boolean)} className="jb-act jb-act-ink !py-3 !px-5 disabled:opacity-50">{ic(loading ? 'Sending…' : 'Send to Accounts ✓')}</button>}
                    </div>
                </form>

                <aside className="flex flex-col gap-4 min-w-0 lg:sticky lg:top-4">
                    <Card delay={60}>
                        <div className="flex items-center gap-3">
                            {photo?.url ? <img src={photo.url} alt="" className="w-12 h-12 rounded-full object-cover shrink-0" /> : <Avatar name={formData.studentName || '?'} size={48} />}
                            <div className="min-w-0"><b className="block text-[16px] truncate">{ic(formData.studentName || 'New student')}</b><span className="block text-[12.5px] truncate" style={{ color: 'var(--muted)' }}>{ic([courseName, formData.batchName].filter(Boolean).join(' · ') || 'Course not picked yet')}</span></div>
                        </div>
                        <div className="grid grid-cols-2 gap-2.5 mt-4">
                            <div className="rounded-2xl p-3" style={{ background: 'var(--t-sage)' }}><span className="block text-[12px] font-bold">Final fee</span><b className="text-[20px] font-extrabold">{inr(formData.totalFee)}</b></div>
                            <div className="rounded-2xl p-3" style={{ background: 'var(--t-butter)' }}><span className="block text-[12px] font-bold">Token today</span><b className="text-[20px] font-extrabold">{inr(formData.tokenAmount)}</b></div>
                        </div>
                        <div className="flex items-center gap-3 mt-2.5 rounded-2xl px-3 py-2.5" style={{ background: 'var(--cream)' }}>
                            <span aria-hidden="true"><Ico e="🎫" /></span>
                            <span className="flex-1"><span className="block text-[12px]" style={{ color: 'var(--muted)' }}>Roll number</span><b className="tracking-wider">{ic(rollPreview)}</b></span>
                            <span className="text-[11.5px] text-right" style={{ color: 'var(--muted)' }}>given after<br />Accounts verifies</span>
                        </div>
                    </Card>
                    <Card title="Checklist" delay={100}>
                        <ul className="flex flex-col gap-2.5">
                            {['Student details', 'Parents and address', 'Course and batch', 'Fees and token', 'Sent to Accounts'].map((l, i) => {
                                const ok = i < 4 && done[i];
                                return (
                                    <li key={l} className="flex items-center gap-3 text-[14px]">
                                        <span className="w-6 h-6 rounded-md flex items-center justify-center text-[12px] font-bold" style={{ background: ok ? 'var(--ok)' : 'var(--cream2)', color: '#FFFFFF', transition: 'background .3s ease' }}>{ic(ok ? '✓' : '')}</span>{ic(l)}
                                    </li>
                                );
                            })}
                        </ul>
                    </Card>
                </aside>
            </div>
        </div>
    );
};

// Admission order (Aditya, 14 Dec 2026): enquiry first, then a fee quote
// saved on it, then the admission form. No role takes an admission
// directly, Director, Manager and Accounts included.
const AdmissionForm = (props) => {
    const location = useLocation();
    const navigate = useNavigate();
    const lead = location.state?.lead;
    const gated = true;
    const [check, setCheck] = useState(gated ? { state: 'loading' } : { state: 'ok' });

    useEffect(() => {
        if (!gated) return undefined;
        if (!lead?.id) { setCheck({ state: 'no-lead' }); return undefined; }
        let live = true;
        getDoc(doc(db, 'leads', lead.id))
            .then(d => { if (live) setCheck(d.exists() && hasSavedQuote(d.data()) ? { state: 'ok', quote: d.data().lastQuote } : { state: 'no-quote', lead: d.exists() ? { id: d.id, ...d.data() } : lead }); })
            .catch(() => { if (live) setCheck(hasSavedQuote(lead) ? { state: 'ok', quote: lead.lastQuote } : { state: 'no-quote', lead }); });
        return () => { live = false; };
    }, [gated, lead?.id]); // eslint-disable-line react-hooks/exhaustive-deps

    if (check.state === 'loading') return <div className="flex flex-col gap-4">{[0, 1].map(i => <div key={i} className="j-sk h-40" />)}</div>;
    if (check.state === 'ok') {
        // A fresh quote from the calculator is already in the route state; only fill it in from the enquiry when it is the short one.
        const passed = location.state?.quote;
        const fromLead = check.quote && !(passed && passed.plan) ? check.quote : null;
        return <AdmissionFormBody {...props} savedQuote={fromLead} />;
    }
    const noLead = check.state === 'no-lead';
    const l = check.lead || {};
    return (
        <div className="flex flex-col gap-4 max-w-xl">
            <Card>
                <div className="flex items-start gap-3">
                    <span aria-hidden="true" className="w-11 h-11 rounded-2xl flex items-center justify-center text-[22px] shrink-0" style={{ background: 'var(--t-butter)' }}><Ico e={noLead ? '🔎' : '🧾'} /></span>
                    <div className="min-w-0">
                        <h1 className="text-[20px] font-extrabold leading-tight">{ic(noLead ? 'Start from the enquiry' : 'Save the fee quote first')}</h1>
                        <p className="text-[13.5px] mt-1" style={{ color: 'var(--muted)' }}>{ic(noLead
                            ? 'An admission follows three steps: the enquiry, a saved fee quote, then this form. Open the enquiry (or add it), make the quote and save it.'
                            : `${l.studentName || 'This enquiry'} has no saved fee quote yet. Make the quote, save it, then start the admission from there.`)}</p>
                    </div>
                </div>
                <ol className="flex flex-col gap-2 mt-4 text-[13.5px]">
                    {[['Enquiry', !noLead], ['Fee quote saved', false], ['Admission form', false]].map(([t, ok], i) => (
                        <li key={t} className="flex items-center gap-3">
                            <span className="w-6 h-6 rounded-full flex items-center justify-center text-[12px] font-bold" style={{ background: ok ? 'var(--ok)' : 'var(--cream2)', color: ok ? '#FFFFFF' : 'var(--ink)' }}>{ic(ok ? '✓' : String(i + 1))}</span>{ic(t)}
                        </li>
                    ))}
                </ol>
                <div className="flex flex-wrap gap-2 mt-5">
                    {noLead
                        ? <><button type="button" className="jb-act jb-act-ink" onClick={() => navigate('/staff/leads')}>Open my enquiries</button>
                            <button type="button" className="jb-act jb-act-soft" onClick={() => navigate('/staff/calculator')}>Go to fee quote</button></>
                        : <button type="button" className="jb-act jb-act-ink" onClick={() => navigate('/staff/calculator', { state: { leadId: l.id, prefillName: l.studentName || '', prefillPhone: l.parentPhone || l.phone || '', prefillCourse: l.courseInterest || '', id: l.id, studentName: l.studentName || '', parentPhone: l.parentPhone || '', phone: l.phone || '', courseInterest: l.courseInterest || '' } })}>Make the fee quote</button>}
                    <button type="button" className="jb-act jb-act-soft" onClick={() => navigate(-1)}>Back</button>
                </div>
            </Card>
        </div>
    );
};

export default AdmissionForm;
