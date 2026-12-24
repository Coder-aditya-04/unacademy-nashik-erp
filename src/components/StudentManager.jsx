import React, { useState, useEffect } from 'react';
import { db } from '../firebase';
import { doc, updateDoc, arrayUnion, Timestamp, runTransaction, collection, query, getDocs, where, getDoc, limit, deleteDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { clearAdmissionsCache } from '../services/cacheService';
import { uploadProof, proofUrlFor, hasProof, checkProofFile, newPaymentId, PROOF_ACCEPT, tokenProofUrl, hasTokenProof } from '../services/proofService';
import { FileText, CheckCircle, Printer, CreditCard, X, Paperclip, Image as ImageIcon, Calendar, TrendingUp, Mail, Briefcase, School, Edit2, Trash2, GraduationCap, Tag, UserRound, Undo2, Settings2, Banknote, QrCode, Landmark } from 'lucide-react';
import { CENTERS } from '../utils/centers';
import { PROGRAMS } from '../utils/feeData';
import { estimateSchedule } from '../utils/feeSchedule';
import { downloadOfficialReceipt, downloadDepositReceipt } from '../utils/receipt';
import { paymentParts } from '../utils/depositSplit';
import { recordPayment } from '../services/recordPayment';
import { useFeeStructure } from '../hooks/useFeeStructure';
import { ic } from './Ico';
import { Layer, Avatar, Contact, Count, Seg } from './j';

const StudentManager = ({ student, onClose, refreshData, userProfile }) => {
    const { feeStructures } = useFeeStructure();
    const [payAmount, setPayAmount] = useState('');
    const [paymentMode, setPaymentMode] = useState('Cash');
    const [transactionType, setTransactionType] = useState('PAYMENT'); // 'PAYMENT' or 'REFUND'
    const [refundRemarks, setRefundRemarks] = useState('');
    const [loading, setLoading] = useState(false);
    const [showProof, setShowProof] = useState(false); // Proof Modal State: false or the image URL
    const [proofView, setProofView] = useState(null); // { url, isPdf } for an instalment proof
    const [proofFile, setProofFile] = useState(null); // proof for the payment being recorded
    const [attachingIdx, setAttachingIdx] = useState(null);

    // Edit Fee State (Director only)
    const [editFee, setEditFee] = useState(String(student.amount || ''));
    const [editFeeLoading, setEditFeeLoading] = useState(false);

    // Transfer Center State (Director only)
    const [editCenter, setEditCenter] = useState(student.centerId || '');
    const [transferLoading, setTransferLoading] = useState(false);

    // Course Correction State (Director only)
    const [editCourse, setEditCourse] = useState(student.standard || student.program || '');
    const [courseLoading, setCourseLoading] = useState(false);
    const [recoveredCourse, setRecoveredCourse] = useState('');

    // Payment Plan Correction State (Director only)
    const [editPaymentPlan, setEditPaymentPlan] = useState(student.paymentPlan || 'INSTALLMENT');
    const [planLoading, setPlanLoading] = useState(false);

    // Edit Transaction State (Director only)
    const [editingPayIdx, setEditingPayIdx] = useState(null);
    const [editPayAmt, setEditPayAmt] = useState('');
    const [editPayMode, setEditPayMode] = useState('Cash');
    const [editPayType, setEditPayType] = useState('Installment/Balance');
    const [editPayRemarks, setEditPayRemarks] = useState('');

    // Batch Management State
    const [batchAssigned, setBatchAssigned] = useState(student.batchAssigned || student.batchName || '');
    const [savingBatch, setSavingBatch] = useState(false);

    // Counsellor Name Recovery State
    const [counsellorName, setCounsellorName] = useState(student.counsellorName || student.bookedBy || student.counselorName || student.counsellor || student.enteredBy || student.createdBy || 'Team');

    // DEEP FETCH: Recover Missing Counsellor Name
    useEffect(() => {
        const fetchDeepInfo = async () => {
            // Check if current name is actually a UID (no spaces, long string, 20+ chars)
            const isUid = (name) => name && name.length > 20 && !name.includes(' ');

            if (counsellorName !== 'Team' && !isUid(counsellorName)) return; // Already has a valid name

            let recoveredName = null;
            try {
                // Strategy 1: Fetch by Lead ID
                if (student.leadId) {
                    const leadRef = doc(db, 'leads', student.leadId);
                    const leadSnap = await getDoc(leadRef);
                    if (leadSnap.exists()) {
                        const leadData = leadSnap.data();
                        recoveredName = leadData.assignedByName || leadData.assignedTo || leadData.sourceDetails?.enteredBy;
                    }
                }

                // Strategy 2: Fetch by Phone (Fallback)
                if ((!recoveredName || isUid(recoveredName)) && student.phone) {
                    try {
                        const q = query(collection(db, 'leads'), where('phone', '==', student.phone), limit(1));
                        const querySnap = await getDocs(q);
                        if (!querySnap.empty) {
                            const leadData = querySnap.docs[0].data();
                            recoveredName = leadData.assignedByName || leadData.assignedTo || leadData.sourceDetails?.enteredBy;
                        }
                    } catch (e) { console.error(e); }
                }

                // Strategy 3: Resolve UID to Name (if we found a UID)
                if (recoveredName && isUid(recoveredName)) {
                    try {
                        const userRef = doc(db, 'users', recoveredName);
                        // We need to fetch user doc. Note: 'users' collection access might require permission.
                        // Assuming 'users' collection stores user profiles by UID.
                        const userSnap = await getDoc(userRef);
                        if (userSnap.exists()) {
                            const userData = userSnap.data();
                            recoveredName = userData.name || userData.displayName || userData.email || 'Team';
                        }
                    } catch (uidErr) {
                        console.error("UID Resolve Error (Manager):", uidErr);
                    }
                }

                if (recoveredName && !isUid(recoveredName)) setCounsellorName(recoveredName);
            } catch (err) {
                console.error("Deep Fetch Error (Manager):", err);
            }
        };
        fetchDeepInfo();
    }, [student]);

    // RECOVER COURSE INTEREST FROM LEAD
    useEffect(() => {
        const recoverCourse = async () => {
            // Only attempt if standard looks generic (no "NEET" or "JEE" keyword)
            const std = (student.standard || student.program || '').toUpperCase();
            const isGeneric = std.includes('NEET_JEE') || std.includes('MHT_CET');
            if (!isGeneric) return;

            try {
                if (student.leadId) {
                    const leadSnap = await getDoc(doc(db, 'leads', student.leadId));
                    if (leadSnap.exists()) {
                        const interest = leadSnap.data().courseInterest;
                        if (interest) {
                            setRecoveredCourse(interest);
                            return;
                        }
                    }
                }
                // Fallback: search by phone
                if (student.phone) {
                    const q = query(collection(db, 'leads'), where('phone', '==', student.phone), limit(1));
                    const snap = await getDocs(q);
                    if (!snap.empty) {
                        const interest = snap.docs[0].data().courseInterest;
                        if (interest) setRecoveredCourse(interest);
                    }
                }
            } catch (e) {
                console.error('Course recovery failed:', e);
            }
        };
        recoverCourse();
    }, [student]);

    // FETCH BATCHES
    const [batchList, setBatchList] = useState([]);
    useEffect(() => {
        const fetchBatches = async () => {
            try {
                // Fetch batches for this center
                const q = query(collection(db, "batches"), where("centerId", "==", student.centerId));
                const snap = await getDocs(q);
                const list = snap.docs.map(d => d.data().name);
                setBatchList(list);
            } catch (e) {
                console.error("Failed to load batches", e);
            }
        };
        fetchBatches();
    }, [student.centerId]);

    // Helper: Auto-Recreate or Update Lead CRM Timeline
    const syncLeadTimeline = async (payload) => {
        if (!student.leadId) return;
        try {
            const leadRef = doc(db, "leads", student.leadId);
            await setDoc(leadRef, {
                ...payload,
                studentName: student.studentName || "Unknown",
                phone: student.phone || "",
                status: payload.status || "CONVERTED",
                centerId: student.centerId || null,
                admissionId: student.id,
                lastUpdated: serverTimestamp()
            }, { merge: true });
        } catch (leadErr) {
            console.warn("Could not sync to lead timeline:", leadErr);
        }
    };

    const handleUpdateBatch = async () => {
        if (!batchAssigned) return;
        setSavingBatch(true);
        try {
            const docRef = doc(db, "admissions", student.id);
            await updateDoc(docRef, { batchAssigned: batchAssigned });
            clearAdmissionsCache();

            // Sync to CRM Lead Timeline
            await syncLeadTimeline({
                batchAssigned: batchAssigned,
                timeline: arrayUnion({
                    type: "BATCH_UPDATE",
                    result: "Batch Assigned",
                    note: `Batch assigned: ${batchAssigned}`,
                    date: new Date(),
                    by: userProfile?.name || "Team"
                })
            });

            if (refreshData) refreshData();
            alert("Batch Updated Successfully!");
        } catch (error) {
            console.error(error);
            alert("Error updating batch");
        }
        setSavingBatch(false);
    };

    // Helper: WhatsApp Share

    // Schedule estimate lives in utils/feeSchedule (shared with the receipt page).
    const getEstimatedSchedule = (total, paid, startDate, programName = "", paymentPlan = "") => estimateSchedule(total, paid, startDate, programName, paymentPlan, feeStructures);

    // Derived State
    // A missing or zero totalPaid means nothing has been paid yet. Falling back
    // to `amount` here used to show unpaid students as fully paid, and made the
    // next payment add on top of the full fee.
    const totalPaid = Number(student.totalPaid) || 0;
    const balanceDue = (student.status === 'REFUNDED' || student.refundAmount > 0) ? 0 : Math.max(0, (student.amount || 0) - totalPaid);
    const isFullyPaid = balanceDue <= 0;

    // Resolve Schedule: Use Real or Estimate
    let displaySchedule = student.paymentSchedule || [];
    if (student.status === 'REFUNDED' || student.refundAmount > 0) {
        displaySchedule = [];
    } else if (displaySchedule.length === 0 && !isFullyPaid) {
        // Fix: Use Custom Enrollment Date if available, else CreatedAt, else Today
        const startDate = student.enrollmentDate
            ? new Date(student.enrollmentDate)
            : (student.createdAt?.seconds ? new Date(student.createdAt.seconds * 1000) : new Date());

        displaySchedule = getEstimatedSchedule(student.amount || 0, totalPaid, startDate, student.program || student.standard, student.paymentPlan);
    }

    // 2. RECORD NEW PAYMENT / REFUND
    const handleAddPayment = async () => {
        if (!payAmount) return;
        setLoading(true);
        try {
            const isRefund = transactionType === 'REFUND';
            await recordPayment({ student, refund: isRefund, amount: payAmount, mode: paymentMode, remarks: refundRemarks, proofFile, userProfile });
            alert(isRefund ? "Refund Recorded Successfully!" : "Payment Recorded Successfully!");
            setPayAmount('');
            setProofFile(null);
            setRefundRemarks('');
            setTransactionType('PAYMENT');
            if (refreshData) refreshData();
            onClose();
        } catch (error) {
            console.error(error);
            alert("Error: " + error.message);
        }
        setLoading(false);
    };

    // Permission Check
    const canRecordPayment = ['DIRECTOR', 'ACCOUNTANT', 'ADMIN'].includes(userProfile?.role);
    const isDirector = userProfile?.role === 'DIRECTOR';

    // EDIT & DELETE INDIVIDUAL TRANSACTIONS (Director Only)

    // Loads the latest payments for this admission inside a transaction and
    // checks that entry `idx` is still the one shown on screen, so an edit or
    // delete never lands on the wrong transaction after someone else changed
    // the list.
    const loadFreshPayments = async (tx, studentRef, idx) => {
        const snap = await tx.get(studentRef);
        if (!snap.exists()) throw new Error("Admission record not found.");
        const fresh = snap.data();
        const freshPayments = [...(fresh.payments || [])];
        const shown = (student.payments || [])[idx];
        const current = freshPayments[idx];
        const sameEntry = shown && current
            && Number(shown.amount) === Number(current.amount)
            && (shown.date?.seconds ?? null) === (current.date?.seconds ?? null);
        if (!sameEntry) {
            throw new Error("This payment list was changed by someone else. Close and reopen the student, then try again.");
        }
        return { fresh, freshPayments };
    };

    const openProof = async (pay) => {
        try {
            const url = await proofUrlFor(pay, student);
            if (!url) return;
            const isPdf = /\.pdf($|\?)|application%2Fpdf|^data:application\/pdf/i.test(url) || pay?.proofType === 'application/pdf';
            setProofView({ url, isPdf });
        } catch (err) {
            console.error(err);
            alert("Could not open the proof: " + err.message);
        }
    };

    // Attach a proof to a payment already recorded (Director / Accounts).
    const handleAttachProof = async (idx, file) => {
        if (!file) return;
        const problem = checkProofFile(file);
        if (problem) { alert(problem); return; }
        setAttachingIdx(idx);
        try {
            const shown = (student.payments || [])[idx];
            const paymentId = shown?.id || newPaymentId();
            const proofPath = await uploadProof(student.id, paymentId, file);
            const studentRef = doc(db, "admissions", student.id);
            await runTransaction(db, async (tx) => {
                const { freshPayments } = await loadFreshPayments(tx, studentRef, idx);
                freshPayments[idx] = { ...freshPayments[idx], id: paymentId, proofPath, proofType: file.type };
                tx.update(studentRef, { payments: freshPayments });
            });
            clearAdmissionsCache();
            alert("Proof attached.");
            if (refreshData) refreshData();
        } catch (err) {
            console.error(err);
            alert("Could not attach the proof: " + err.message);
        }
        setAttachingIdx(null);
    };

    const recomputeTotals = (fresh, originalPayments, currentPayments) => {
        const newPaymentsSum = currentPayments.reduce((acc, curr) => acc + Number(curr.amount || 0), 0);
        const originalAllPaymentsSum = originalPayments.reduce((acc, curr) => acc + Number(curr.amount || 0), 0);
        const legacyInitial = Math.max(0, (Number(fresh.totalPaid) || 0) - originalAllPaymentsSum);
        const newTotalPaid = legacyInitial + newPaymentsSum;
        const newRefundAmount = currentPayments.reduce((acc, curr) => acc + (Number(curr.amount || 0) < 0 ? Math.abs(Number(curr.amount)) : 0), 0);
        return {
            payments: currentPayments,
            totalPaid: newTotalPaid,
            refundAmount: newRefundAmount,
            status: newTotalPaid <= 0 ? 'REFUNDED' : (fresh.status === 'REFUNDED' ? 'ACTIVE' : fresh.status)
        };
    };
    const handleDeletePayment = async (idx) => {
        const payItem = student.payments[idx];
        const confirmed = window.confirm(
            `⚠️ DELETE TRANSACTION\n\nType: ${payItem.type || 'Installment'}\nAmount: ₹${Math.abs(payItem.amount).toLocaleString()}\nDate: ${payItem.date?.seconds ? new Date(payItem.date.seconds * 1000).toLocaleDateString('en-IN') : 'Recent'}\n\nAre you absolutely sure you want to delete this payment transaction? This will update the total paid amount.`
        );
        if (!confirmed) return;

        setLoading(true);
        try {
            const studentRef = doc(db, "admissions", student.id);
            const updatePayload = await runTransaction(db, async (tx) => {
                const { fresh, freshPayments } = await loadFreshPayments(tx, studentRef, idx);
                const currentPayments = [...freshPayments];
                currentPayments.splice(idx, 1);
                const payload = recomputeTotals(fresh, freshPayments, currentPayments);
                tx.update(studentRef, payload);
                return payload;
            });
            const newRefundAmount = updatePayload.refundAmount;
            clearAdmissionsCache();

            // SYNC TO CRM TIMELINE
            const leadPayload = {
                timeline: arrayUnion({
                    type: "PAYMENT_DELETED",
                    result: "Transaction Deleted",
                    note: `Deleted transaction: ₹${Math.abs(payItem.amount).toLocaleString()} (${payItem.mode || 'N/A'}). Action by Director.`,
                    date: new Date(),
                    by: userProfile?.name || "Team"
                }),
                status: updatePayload.status === 'REFUNDED' || newRefundAmount > 0 ? 'REFUNDED' : 'CONVERTED'
            };
            await syncLeadTimeline(leadPayload);

            alert("Transaction deleted successfully!");
            if (refreshData) refreshData();
            onClose();
        } catch (error) {
            console.error(error);
            alert("Error deleting transaction: " + error.message);
        }
        setLoading(false);
    };

    const handleEditPayment = async (idx) => {
        if (!editPayAmt) return;
        setLoading(true);
        try {
            const studentRef = doc(db, "admissions", student.id);
            const originalPayItem = (student.payments || [])[idx];
            const newAmountVal = Number(editPayAmt);
            const isRefund = editPayType === 'REFUND';
            
            const updatedPayItem = {
                ...originalPayItem,
                amount: isRefund ? -Math.abs(newAmountVal) : Math.abs(newAmountVal),
                mode: editPayMode,
                type: editPayType,
                ...(isRefund && editPayRemarks ? { remarks: editPayRemarks } : {})
            };
            
            if (!isRefund && updatedPayItem.remarks) {
                delete updatedPayItem.remarks;
            }

            const updatePayload = await runTransaction(db, async (tx) => {
                const { fresh, freshPayments } = await loadFreshPayments(tx, studentRef, idx);
                const currentPayments = [...freshPayments];
                currentPayments[idx] = updatedPayItem;
                const payload = recomputeTotals(fresh, freshPayments, currentPayments);
                tx.update(studentRef, payload);
                return payload;
            });
            const newRefundAmount = updatePayload.refundAmount;
            clearAdmissionsCache();

            // SYNC TO CRM TIMELINE
            const leadPayload = {
                timeline: arrayUnion({
                    type: "PAYMENT_EDITED",
                    result: "Transaction Edited",
                    note: `Edited transaction: Original ₹${Math.abs(originalPayItem.amount).toLocaleString()} -> New ₹${Math.abs(updatedPayItem.amount).toLocaleString()} (${editPayMode}). Action by Director.`,
                    date: new Date(),
                    by: userProfile?.name || "Team"
                }),
                status: updatePayload.status === 'REFUNDED' || newRefundAmount > 0 ? 'REFUNDED' : 'CONVERTED'
            };
            await syncLeadTimeline(leadPayload);

            alert("Transaction edited successfully!");
            setEditingPayIdx(null);
            if (refreshData) refreshData();
            onClose();
        } catch (error) {
            console.error(error);
            alert("Error editing transaction: " + error.message);
        }
        setLoading(false);
    };

    // DELETE ADMISSION (Director/Accountant Only)
    const handleDeleteAdmission = async () => {
        const confirmed = window.confirm(
            `⚠️ DELETE ADMISSION\n\nStudent: ${student.studentName}\nAmount: ₹${student.amount?.toLocaleString()}\n\nThis will PERMANENTLY delete this record. Are you absolutely sure?`
        );
        if (!confirmed) return;
        const doubleConfirm = window.confirm(`FINAL CONFIRMATION: Delete admission for "${student.studentName}"?`);
        if (!doubleConfirm) return;

        try {
            if (student.leadId) {
                if (window.confirm(`Do you ALSO want to permanently delete the associated CRM Lead Record?\n\n- Click OK to delete the Lead completely.\n- Click Cancel to keep the lead but revert its status to 'FOLLOW_UP'.`)) {
                    await deleteDoc(doc(db, 'leads', student.leadId));
                } else {
                    await updateDoc(doc(db, 'leads', student.leadId), {
                        status: 'FOLLOW_UP',
                        admissionId: null,
                        updatedAt: new Date()
                    });
                }
            }

            await deleteDoc(doc(db, 'admissions', student.id));
            clearAdmissionsCache();
            alert('Admission deleted successfully.');
            onClose();
            if (refreshData) refreshData();
        } catch (err) {
            console.error(err);
            alert('Error deleting admission: ' + err.message);
        }
    };

    // EDIT TOTAL FEE (Director Only)
    const handleUpdateFee = async () => {
        const newFee = Number(editFee);
        if (!newFee) return;
        const isSameFee = newFee === student.amount;
        const confirmMsg = isSameFee
            ? `Re-sync loan fields for ₹${newFee.toLocaleString()} fee?\n\nThis will recalculate Down Payment & Loan Amount so the student appears in Loan Verification.`
            : `Update total fee from ₹${student.amount?.toLocaleString()} to ₹${newFee.toLocaleString()}?\n\nThis will also recalculate loan fields if applicable.`;
        if (!window.confirm(confirmMsg)) return;

        setEditFeeLoading(true);
        try {
            const updateData = { amount: newFee };

            if (student.paymentPlan === 'LOAN') {
                const newDownPayment = Math.round(newFee * 0.25);
                const newLoanAmount = newFee - newDownPayment;
                updateData.downPayment = newDownPayment;
                updateData.loanAmount = newLoanAmount;
            }

            await updateDoc(doc(db, 'admissions', student.id), updateData);
            clearAdmissionsCache();

            // Sync to CRM Lead Timeline
            await syncLeadTimeline({
                timeline: arrayUnion({
                    type: "FEE_UPDATE",
                    result: "Fee Updated",
                    note: `Total Fee corrected from ₹${student.amount?.toLocaleString()} to ₹${newFee.toLocaleString()}`,
                    date: new Date(),
                    by: userProfile?.name || "Team"
                })
            });

            alert('Total fee updated successfully!' + (student.paymentPlan === 'LOAN' ? '\n\nDown Payment & Loan Amount recalculated automatically.' : ''));
            onClose();
            if (refreshData) refreshData();
        } catch (err) {
            console.error(err);
            alert('Error updating fee: ' + err.message);
        }
        setEditFeeLoading(false);
    };

    // TRANSFER ACADEMIC CENTER (Director Only)
    const handleTransferCenter = async () => {
        if (!editCenter || editCenter === student.centerId) return;
        const targetCenterName = CENTERS[editCenter]?.name || editCenter;
        
        if (!window.confirm(`Transfer student to ${targetCenterName}?\n\nTheir roll number stays the same. They will be removed from their current batch and moved to the target center.`)) return;
        
        setTransferLoading(true);
        try {
            // 1. Move the admission. The roll number stays the same: it is the
            //    student's KAP Connect enrollment number, so it never changes.
            await updateDoc(doc(db, 'admissions', student.id), {
                centerId: editCenter,
                centerName: targetCenterName,
                batchAssigned: null,
                batchId: null,
                batchName: null
            });

            // 3. Update Lead Document
            await syncLeadTimeline({
                centerId: editCenter,
                batchAssigned: null,
                timeline: arrayUnion({
                    type: "CENTER_TRANSFER",
                    result: "Center Transferred",
                    note: `Student transferred to ${targetCenterName}. Roll No unchanged: ${student.rollNumber || 'not assigned'}. Batch unassigned.`,
                    date: new Date(),
                    by: userProfile?.name || "Team"
                })
            });

            clearAdmissionsCache();
            alert(`Student successfully transferred to ${targetCenterName}!\nRoll number unchanged.\nBatch has been cleared.`);
            if (refreshData) refreshData();
            onClose(); 
        } catch (err) {
            console.error(err);
            alert('Error transferring center: ' + err.message);
        }
        setTransferLoading(false);
    };

    // UPDATE COURSE/STANDARD (Director Only)
    const handleUpdateCourse = async () => {
        if (!editCourse || editCourse === student.standard) return;
        if (!window.confirm(`Change course from "${student.standard || student.program}" to "${editCourse}"?`)) return;
        setCourseLoading(true);
        try {
            await updateDoc(doc(db, 'admissions', student.id), { standard: editCourse });
            clearAdmissionsCache();

            // Sync to CRM Lead Timeline
            await syncLeadTimeline({
                timeline: arrayUnion({
                    type: "COURSE_UPDATE",
                    result: "Course Updated",
                    note: `Course changed from "${student.standard || student.program}" to "${editCourse}"`,
                    date: new Date(),
                    by: userProfile?.name || "Team"
                })
            });

            // Mutate local object so UI updates immediately if modal stays open
            student.standard = editCourse; 
            alert('Course updated successfully! Batch options will now match this course.');
            if (refreshData) refreshData();
            // Don't auto-close so they can immediately assign the batch
            // onClose(); 
        } catch (err) {
            console.error(err);
            alert('Error: ' + err.message);
        }
        setCourseLoading(false);
    };

    // UPDATE PAYMENT PLAN (Director Only)
    const handleUpdatePaymentPlan = async () => {
        if (!editPaymentPlan || editPaymentPlan === (student.paymentPlan || 'INSTALLMENT')) return;
        if (!window.confirm(`Change Payment Plan from "${student.paymentPlan || 'INSTALLMENT'}" to "${editPaymentPlan}"?\n\nIf changing to LOAN, default downpayment (25%) will be calculated.`)) return;
        setPlanLoading(true);
        try {
            let updateData = { paymentPlan: editPaymentPlan };
            
            if (editPaymentPlan === 'LOAN') {
                updateData.downPayment = (student.amount || 0) * 0.25;
                updateData.loanAmount = (student.amount || 0) * 0.75;
            } else {
                updateData.downPayment = null;
                updateData.loanAmount = null;
                updateData.loanDisbursed = null;
            }

            await updateDoc(doc(db, 'admissions', student.id), updateData);
            clearAdmissionsCache();

            // Sync to CRM Lead Timeline
            await syncLeadTimeline({
                timeline: arrayUnion({
                    type: "PLAN_UPDATE",
                    result: "Payment Plan Updated",
                    note: `Payment Plan changed to ${editPaymentPlan}.`,
                    date: new Date(),
                    by: userProfile?.name || "Team"
                })
            });

            student.paymentPlan = editPaymentPlan; // mutate locally
            alert(`Payment Plan successfully updated to ${editPaymentPlan}!`);
            if (refreshData) refreshData();
            // onClose();
        } catch (err) {
            console.error(err);
            alert('Error updating payment plan: ' + err.message);
        }
        setPlanLoading(false);
    };


    // The payment that holds a new student's deposit gives two receipts.
    const handleGenerateReceipt = async (pay, idx) => {
        await downloadOfficialReceipt(student, idx, feeStructures);
        const parts = paymentParts(student, idx);
        if (parts.deposit > 0 && parts.fee > 0) await downloadDepositReceipt(student);
    };

    const PAY_MODES = ['KAP Online (RTGS/NEFT)', 'Cash', 'Cheque', 'KAP QR (AXIS)', 'Ujjivan QR', 'POS - SHS', 'SHS Online (RTGS/NEFT)'];
    const COURSE_GROUPS = [
        ['JEE (Engineering)', ['11th JEE (2 Year)', '11th JEE (1 Year)', '12th JEE (1 Year)', 'Repeater JEE (1 Year)']],
        ['NEET (Medical)', ['11th NEET (2 Year)', '11th NEET (1 Year)', '12th NEET (1 Year)', 'Repeater NEET (1 Year)']],
        ['MHT-CET', ['MHT CET (1 Year)', 'MHT CET (2 Year)']],
        ['Foundation', ['Class 8 Foundation', 'Class 9 Foundation', 'Class 10 Foundation', 'Foundation (2 Year)', 'Foundation (3 Year)']],
    ];
    const isRefund = transactionType === 'REFUND';
    const paidPct = student.amount ? Math.min(100, Math.round((totalPaid / student.amount) * 100)) : 0;
    const nextInst = displaySchedule.find(i => !i.paid && new Date(i.date) > new Date());
    const money = (n) => `₹${Math.abs(Number(n) || 0).toLocaleString('en-IN')}`;
    const fmtDate = (d) => d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    const emailReceipt = async (pay, idx) => {
        try {
            await handleGenerateReceipt(pay, idx);
            if (student.email) {
                const subject = encodeURIComponent(`Fee Receipt - ${student.studentName}`);
                const body = encodeURIComponent(`Dear ${student.studentName},\n\nPlease find attached the fee receipt for your recent payment of Rs. ${Number(Math.abs(pay.amount)).toLocaleString()}.\n\nRegards,\nAccounts Team\nUnacademy Nashik`);
                window.location.href = `mailto:${student.email}?subject=${subject}&body=${body}`;
                setTimeout(() => alert("Receipt downloaded!\n\nEmail client opened. Please ATTACH the downloaded PDF file to the email before sending."), 1000);
            } else {
                alert("Receipt downloaded! (Student has no email address on file)");
            }
        } catch (err) {
            console.error(err);
            alert("Error: " + err.message);
        }
    };
    const printReceipt = async (pay, idx) => {
        try { await handleGenerateReceipt(pay, idx); } catch (err) { console.error(err); alert("Error generating receipt: " + err.message); }
    };
    const modeTone = (m = '') => /cash/i.test(m) ? 'sage' : /cheque/i.test(m) ? 'lilac' : /qr|ujjivan/i.test(m) ? 'coral' : /pos|shs/i.test(m) ? 'butter' : 'blue';

    return (
        <Layer>
        <div className="sm-wrap" role="dialog" aria-modal="true" aria-label={`${student.studentName}: fees and payments`} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
            <div className="sm-backdrop" onClick={onClose} />
            <div className="sm-sheet">

                {/* 1. Header: who the student is */}
                <header className="sm-head">
                    <Avatar name={student.studentName} size={58} />
                    <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                                <p className="text-[12.5px] font-semibold" style={{ color: 'var(--muted)' }}>Fees and payments{student.rollNumber ? <> · Roll <b className="tabular-nums" style={{ color: 'var(--ink)' }}>{ic(student.rollNumber)}</b></> : null}</p>
                                <h2 className="text-[24px] sm:text-[28px] font-extrabold tracking-[-0.025em] leading-tight truncate">{ic(student.studentName)}</h2>
                            </div>
                            <button type="button" onClick={onClose} className="sm-x" aria-label="Close"><X className="w-5 h-5" /></button>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 mt-2.5">
                            <span className="sm-chip kap-tone-blue"><GraduationCap style={{ width: 14, height: 14 }} /> {ic(student.standard || student.program)}</span>
                            <span className="sm-chip kap-tone-lilac"><Tag style={{ width: 14, height: 14 }} /> {ic(student.category || 'General')}</span>
                            <span className="sm-chip kap-tone-butter"><UserRound style={{ width: 14, height: 14 }} /> {ic(counsellorName)}</span>
                            {recoveredCourse && <span className="sm-chip kap-tone-teal"><School className="w-3.5 h-3.5" /> Lead course: {ic(recoveredCourse)}</span>}
                            {hasTokenProof(student) && (
                                <button type="button" onClick={() => tokenProofUrl(student).then(u => u && setShowProof(u)).catch(e => { console.error(e); alert('Could not open the proof.'); })} className="sm-chip kap-tone-sage sm-chip-btn" title="View admission token proof">
                                    <FileText className="w-3.5 h-3.5" /> Token proof
                                </button>
                            )}
                            {student.phone && <span className="inline-flex items-center gap-2 ml-0.5"><span className="text-[13px] font-semibold tabular-nums" style={{ color: 'var(--sub)' }}>+91 {ic(student.phone)}</span><Contact name={student.studentName} phone={student.phone} who="student" size="sm" /></span>}
                        </div>
                        <div className="sm-batch mt-3">
                            <Briefcase className="w-4 h-4 shrink-0" style={{ color: 'var(--muted)' }} />
                            <input type="text" list="batchOptions" placeholder="Assign a batch" aria-label="Batch"
                                value={batchAssigned} onChange={(e) => setBatchAssigned(e.target.value)} />
                            <datalist id="batchOptions">{batchList.map((b, i) => <option key={i} value={b} />)}</datalist>
                            {batchAssigned !== (student.batchAssigned || '') && (
                                <button type="button" onClick={handleUpdateBatch} disabled={savingBatch} className="jb-act jb-act-ink !py-1.5 jb-pop">
                                    {savingBatch ? 'Saving…' : <><CheckCircle className="w-3.5 h-3.5 inline -mt-0.5" /> Save batch</>}
                                </button>
                            )}
                        </div>
                    </div>
                </header>

                {/* 2. Body */}
                <div className="sm-body jb-scroll">
                    {/* Money at a glance */}
                    <div className="sm-kpis">
                        <div className="sm-kpi" style={{ background: 'var(--t-blue)' }}>
                            <span>Total fee</span><b><Count value={student.amount || 0} format={(v) => money(v)} /></b>
                        </div>
                        <div className="sm-kpi" style={{ background: 'var(--t-sage)' }}>
                            <span>{student.refundAmount > 0 ? 'Net paid' : 'Paid so far'}</span><b><Count value={totalPaid} format={(v) => money(v)} /></b>
                        </div>
                        <div className="sm-kpi" style={{ background: balanceDue > 0 ? 'var(--t-coral)' : 'var(--cream2)' }}>
                            <span>Still to pay</span><b><Count value={balanceDue} format={(v) => money(v)} /></b>
                        </div>
                        {student.refundAmount > 0 ? (
                            <div className="sm-kpi" style={{ background: 'var(--t-lilac)' }}><span>Refunded</span><b>{money(student.refundAmount)}</b></div>
                        ) : (
                            <div className="sm-kpi" style={{ background: 'var(--t-butter)' }}>
                                <span>Next due</span>
                                {nextInst ? <b>{new Date(nextInst.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}<small> · {money(nextInst.amount)}</small></b> : <b>Nothing due</b>}
                            </div>
                        )}
                    </div>
                    <div className="sm-progress" aria-label={`${paidPct}% of the fee paid`}>
                        <div className="sm-progress-bar"><i style={{ width: `${paidPct}%` }} /></div>
                        <span>{paidPct}% paid</span>
                    </div>

                    <div className={`grid grid-cols-1 ${canRecordPayment ? 'lg:grid-cols-12' : 'md:grid-cols-2'} gap-4 mt-4`}>
                        <div className={canRecordPayment ? 'lg:col-span-7 flex flex-col gap-4' : 'contents'}>

                            {/* Instalments */}
                            <section className="sm-card">
                                <h3 className="sm-h"><span className="jb-tico kap-tone-coral" style={{ background: 'var(--tb)', color: 'var(--tf)' }}><Calendar className="w-4 h-4" /></span> Instalments</h3>
                                {displaySchedule.length === 0 ? (
                                    <p className="sm-empty"><CheckCircle className="w-5 h-5" style={{ color: 'var(--ok)' }} /> Full fee received. Nothing left to pay.</p>
                                ) : (
                                    <ol className="sm-steps">
                                        {displaySchedule.map((inst, i) => {
                                            const isPaid = inst.paid;
                                            const late = !isPaid && new Date(inst.date) < new Date();
                                            const state = isPaid ? 'paid' : late ? 'late' : 'next';
                                            return (
                                                <li key={i} className={`sm-step is-${state}`}>
                                                    <span className="sm-dot">{isPaid ? <CheckCircle className="w-3.5 h-3.5" /> : i + 1}</span>
                                                    <div className="min-w-0 flex-1">
                                                        <p className="text-[14px] font-bold leading-tight">{ic(inst.name)}{inst.isEstimate && <span className="sm-est">estimate</span>}</p>
                                                        <p className="text-[12.5px] mt-0.5" style={{ color: 'var(--muted)' }}>Due {ic(inst.label || fmtDate(inst.date))}</p>
                                                    </div>
                                                    <div className="text-right">
                                                        <p className="text-[15px] font-extrabold tabular-nums">{money(inst.amount)}</p>
                                                        <span className={`jb-tag ${isPaid ? 'jb-tag-ok' : late ? 'jb-tag-late' : 'jb-tag-next'} !text-[11px] !py-0.5 mt-1`}>{isPaid ? 'Paid' : late ? 'Overdue' : 'Upcoming'}</span>
                                                    </div>
                                                </li>
                                            );
                                        })}
                                    </ol>
                                )}
                            </section>

                            {/* Payment history */}
                            <section className="sm-card">
                                <h3 className="sm-h"><span className="jb-tico kap-tone-sage" style={{ background: 'var(--tb)', color: 'var(--tf)' }}><TrendingUp className="w-4 h-4" /></span> Payments received</h3>
                                <div className="flex flex-col gap-1.5">
                                    {(!student.payments || student.payments.length === 0) && totalPaid > 0 && (
                                        <div className="sm-pay">
                                            <span className="sm-pay-ico kap-tone-sage"><CheckCircle className="w-4 h-4" /></span>
                                            <div className="min-w-0 flex-1"><p className="text-[14px] font-bold">First payment</p><p className="text-[12px]" style={{ color: 'var(--muted)' }}>Old record</p></div>
                                            <b className="text-[15px] tabular-nums" style={{ color: 'var(--ok)' }}>{money(totalPaid)}</b>
                                        </div>
                                    )}
                                    {student.payments?.map((pay, idx) => {
                                        const isEditing = editingPayIdx === idx;
                                        const neg = pay.amount < 0;
                                        if (isEditing) return (
                                            <div key={idx} className="sm-pay-edit jb-rise">
                                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                                    <label className="sm-lab">Amount<input type="number" className="jb-input" value={editPayAmt} onChange={(e) => setEditPayAmt(e.target.value)} /></label>
                                                    <label className="sm-lab">Mode<select className="jb-input" value={editPayMode} onChange={(e) => setEditPayMode(e.target.value)}>{PAY_MODES.map(m => <option key={m}>{m}</option>)}</select></label>
                                                    <label className="sm-lab">Type<select className="jb-input" value={editPayType} onChange={(e) => setEditPayType(e.target.value)}>
                                                        <option value="Installment/Balance">Installment/Balance</option><option value="Token/Booking">Token/Booking</option><option value="REFUND">REFUND</option>
                                                    </select></label>
                                                </div>
                                                {editPayType === 'REFUND' && (
                                                    <label className="sm-lab mt-2">Reason for refund<input type="text" className="jb-input" value={editPayRemarks} onChange={(e) => setEditPayRemarks(e.target.value)} placeholder="Why is the money going back?" /></label>
                                                )}
                                                <div className="flex justify-end gap-2 mt-3">
                                                    <button type="button" onClick={() => setEditingPayIdx(null)} className="jb-act jb-act-soft" disabled={loading}>Cancel</button>
                                                    <button type="button" onClick={() => handleEditPayment(idx)} className="jb-act jb-act-ink" disabled={loading}>Save change</button>
                                                </div>
                                            </div>
                                        );
                                        return (
                                            <div key={idx} className="sm-pay jb-row">
                                                <span className={`sm-pay-ico kap-tone-${neg ? 'pink' : modeTone(pay.mode)}`}>{neg ? <Undo2 style={{ width: 16, height: 16 }} /> : <CreditCard className="w-4 h-4" />}</span>
                                                <div className="min-w-0 flex-1">
                                                    <p className="text-[14px] font-bold leading-tight">{ic(pay.type || 'Installment')}</p>
                                                    <p className="text-[12px] mt-0.5 truncate" style={{ color: 'var(--muted)' }}>
                                                        {ic(pay.date?.seconds ? new Date(pay.date.seconds * 1000).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Recent')} · {ic(pay.mode)}{ic(pay.remarks ? ` · ${pay.remarks}` : '')}
                                                    </p>
                                                </div>
                                                <b className="text-[15px] tabular-nums mr-1" style={{ color: neg ? 'var(--late)' : 'var(--ok)' }}>{neg ? '−' : ''}{money(pay.amount)}</b>
                                                <div className="sm-tools">
                                                    {hasProof(pay, student) ? (
                                                        <button type="button" onClick={() => openProof(pay)} className="sm-ib kap-tone-sage" title="View payment proof" aria-label="View payment proof"><ImageIcon className="w-4 h-4" /></button>
                                                    ) : canRecordPayment && (
                                                        <label className="sm-ib kap-tone-butter cursor-pointer" title="Attach payment proof">
                                                            {attachingIdx === idx ? <span className="text-[10px] font-bold">…</span> : <Paperclip className="w-4 h-4" />}
                                                            <input type="file" accept={PROOF_ACCEPT} className="sr-only" aria-label="Attach payment proof" disabled={attachingIdx !== null}
                                                                onChange={(e) => { handleAttachProof(idx, e.target.files?.[0]); e.target.value = ''; }} />
                                                        </label>
                                                    )}
                                                    <button type="button" onClick={() => emailReceipt(pay, idx)} className="sm-ib kap-tone-blue" title="Email receipt (download and attach)" aria-label="Email receipt"><Mail className="w-4 h-4" /></button>
                                                    <button type="button" onClick={() => printReceipt(pay, idx)} className="sm-ib kap-tone-lilac" title="Print receipt" aria-label="Print receipt"><Printer className="w-4 h-4" /></button>
                                                    {isDirector && (
                                                        <>
                                                            <button type="button" onClick={() => { setEditPayAmt(String(Math.abs(pay.amount))); setEditPayMode(pay.mode || 'Cash'); setEditPayType(pay.type || 'Installment/Balance'); setEditPayRemarks(pay.remarks || ''); setEditingPayIdx(idx); }}
                                                                className="sm-ib kap-tone-butter" title="Edit payment" aria-label="Edit payment"><Edit2 className="w-4 h-4" /></button>
                                                            <button type="button" onClick={() => handleDeletePayment(idx)} className="sm-ib kap-tone-coral" title="Delete payment" aria-label="Delete payment"><Trash2 className="w-4 h-4" /></button>
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                    {totalPaid === 0 && (!student.payments || student.payments.length === 0) && (
                                        <p className="sm-empty">No payments yet.</p>
                                    )}
                                </div>
                            </section>
                        </div>

                        {/* Right: take a payment, director tools */}
                        {canRecordPayment && (
                            <div className="lg:col-span-5 flex flex-col gap-4">
                                <section className={`sm-card sm-collect ${isRefund ? 'is-refund' : ''}`}>
                                    <div className="flex items-center justify-between gap-3 mb-4">
                                        <h3 className="sm-h !mb-0">
                                            <span className={`jb-tico kap-tone-${isRefund ? 'pink' : 'blue'}`} style={{ background: 'var(--tb)', color: 'var(--tf)' }}>{isRefund ? <Undo2 style={{ width: 16, height: 16 }} /> : <CreditCard className="w-4 h-4" />}</span>
                                            {isRefund ? 'Give a refund' : 'Take a payment'}
                                        </h3>
                                        <Seg size="sm" label="Payment or refund" value={transactionType}
                                            onChange={(v) => { setTransactionType(v); if (v === 'REFUND') setPaymentMode('Cash'); }}
                                            options={[{ value: 'PAYMENT', label: 'Payment' }, { value: 'REFUND', label: 'Refund' }]} />
                                    </div>

                                    <label className="sm-lab">Amount
                                        <span className="sm-amount">
                                            <i>₹</i>
                                            <input type="number" inputMode="numeric" placeholder="0" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
                                        </span>
                                    </label>
                                    {!isRefund && balanceDue > 0 && (
                                        <div className="flex flex-wrap gap-1.5 mt-2">
                                            {nextInst && <button type="button" className="sm-quick" onClick={() => setPayAmount(String(nextInst.amount || ''))}>Next instalment {money(nextInst.amount)}</button>}
                                            <button type="button" className="sm-quick" onClick={() => setPayAmount(String(balanceDue))}>Full balance {money(balanceDue)}</button>
                                        </div>
                                    )}

                                    <p className="sm-lab mt-4 !mb-2">Paid by</p>
                                    <div className="sm-modes" role="radiogroup" aria-label="Payment method">
                                        {PAY_MODES.map(m => (
                                            <button type="button" key={m} role="radio" aria-checked={paymentMode === m} onClick={() => setPaymentMode(m)} className={`sm-mode kap-tone-${modeTone(m)}`}>
                                                {(() => { const M = /cash/i.test(m) ? Banknote : /cheque/i.test(m) ? FileText : /qr|ujjivan/i.test(m) ? QrCode : /pos/i.test(m) ? CreditCard : Landmark; return <M style={{ width: 15, height: 15 }} />; })()}
                                                {m.replace(' (RTGS/NEFT)', '').replace('KAP QR (AXIS)', 'KAP QR')}
                                            </button>
                                        ))}
                                    </div>

                                    <label className="sm-drop mt-4" htmlFor="pay-proof">
                                        <span className="sm-pay-ico kap-tone-butter"><Paperclip className="w-4 h-4" /></span>
                                        <span className="min-w-0 flex-1">
                                            <b className="block text-[13.5px] truncate">{proofFile ? proofFile.name : 'Add payment proof'}</b>
                                            <span className="text-[12px]" style={{ color: 'var(--muted)' }}>{proofFile ? 'Tap to change' : 'Screenshot, cheque photo or PDF, up to 5 MB (optional)'}</span>
                                        </span>
                                        <input id="pay-proof" type="file" accept={PROOF_ACCEPT} className="sr-only"
                                            onChange={(e) => {
                                                const f = e.target.files?.[0] || null;
                                                const problem = checkProofFile(f);
                                                if (problem) { alert(problem); e.target.value = ''; setProofFile(null); return; }
                                                setProofFile(f);
                                            }} />
                                    </label>

                                    {isRefund && (
                                        <label className="sm-lab mt-4">Reason for refund
                                            <input type="text" className="jb-input" placeholder="Why is the money going back?" value={refundRemarks} onChange={(e) => setRefundRemarks(e.target.value)} />
                                        </label>
                                    )}

                                    <button type="button" onClick={handleAddPayment} disabled={!payAmount || loading} className={`sm-go mt-5 ${isRefund ? 'is-refund' : ''}`}>
                                        {loading ? 'Saving…' : isRefund ? <>Confirm refund {payAmount ? money(payAmount) : ''}</> : <><Printer className="w-4 h-4" /> Receive {payAmount ? money(payAmount) : 'payment'} and print receipt</>}
                                    </button>
                                    <p className="text-[12px] text-center mt-2" style={{ color: isRefund ? 'var(--late)' : 'var(--muted)' }}>
                                        {isRefund ? 'This lowers the paid amount and is noted in the student timeline.' : 'The receipt is saved in the payment list above.'}
                                    </p>
                                </section>

                                {isDirector && (
                                    <details className="sm-card sm-dir">
                                        <summary className="sm-h !mb-0 cursor-pointer select-none">
                                            <span className="jb-tico kap-tone-lilac" style={{ background: 'var(--tb)', color: 'var(--tf)' }}><Settings2 style={{ width: 16, height: 16 }} /></span>
                                            Director tools
                                            <span className="ml-auto text-[12px] font-semibold" style={{ color: 'var(--muted)' }}>Fix course, plan, centre, fee</span>
                                        </summary>
                                        <div className="flex flex-col gap-3 mt-4">
                                            <div className="sm-fix">
                                                <span className="sm-lab">Course</span>
                                                <div className="flex gap-2">
                                                    <select className="jb-input" value={editCourse} onChange={(e) => setEditCourse(e.target.value)} aria-label="Course">
                                                        <option value="">Pick a course</option>
                                                        {COURSE_GROUPS.map(([g, list]) => <optgroup key={g} label={g}>{list.map(c => <option key={c} value={c}>{c}</option>)}</optgroup>)}
                                                    </select>
                                                    <button type="button" onClick={handleUpdateCourse} disabled={courseLoading || editCourse === student.standard} className="jb-act jb-act-line">{courseLoading ? '…' : 'Fix'}</button>
                                                </div>
                                            </div>
                                            <div className="sm-fix">
                                                <span className="sm-lab">Payment plan</span>
                                                <div className="flex gap-2">
                                                    <select className="jb-input" value={editPaymentPlan} onChange={(e) => setEditPaymentPlan(e.target.value)} aria-label="Payment plan">
                                                        <option value="INSTALLMENT">Standard instalments</option><option value="LOAN">Education loan (finance)</option>
                                                    </select>
                                                    <button type="button" onClick={handleUpdatePaymentPlan} disabled={planLoading || editPaymentPlan === (student.paymentPlan || 'INSTALLMENT')} className="jb-act jb-act-line">{planLoading ? '…' : 'Fix'}</button>
                                                </div>
                                            </div>
                                            <div className="sm-fix">
                                                <span className="sm-lab">Move to another centre</span>
                                                <div className="flex gap-2">
                                                    <select className="jb-input" value={editCenter} onChange={(e) => setEditCenter(e.target.value)} aria-label="Centre">
                                                        <option value="">Pick a centre</option>
                                                        {Object.entries(CENTERS).map(([id, info]) => <option key={id} value={id}>{info.name}</option>)}
                                                    </select>
                                                    <button type="button" onClick={handleTransferCenter} disabled={transferLoading || !editCenter || editCenter === student.centerId} className="jb-act jb-act-line">{transferLoading ? '…' : 'Move'}</button>
                                                </div>
                                            </div>
                                            <div className="sm-fix">
                                                <span className="sm-lab">Correct the total fee</span>
                                                <div className="flex gap-2">
                                                    <span className="sm-amount sm-amount-sm flex-1"><i>₹</i><input type="number" value={editFee} onChange={(e) => setEditFee(e.target.value)} aria-label="Total fee" /></span>
                                                    <button type="button" onClick={handleUpdateFee} disabled={editFeeLoading || !editFee} className="jb-act jb-act-line">{editFeeLoading ? '…' : 'Correct'}</button>
                                                </div>
                                            </div>
                                            <div className="sm-danger">
                                                <div className="min-w-0 flex-1">
                                                    <b className="block text-[13.5px]">Delete this admission</b>
                                                    <span className="text-[12px]">Removes the record for good. You will be asked to confirm.</span>
                                                </div>
                                                <button type="button" onClick={handleDeleteAdmission} className="jb-act" style={{ background: 'var(--late)', color: '#fff' }}><Trash2 className="w-3.5 h-3.5 inline -mt-0.5" /> Delete</button>
                                            </div>
                                        </div>
                                    </details>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* INSTALMENT PROOF VIEWER */}
            {proofView && (
                <div className="fixed inset-0 z-[100] bg-black/90 backdrop-blur-sm flex justify-center items-center p-4" onClick={() => setProofView(null)} role="dialog" aria-label="Payment proof">
                    <button className="absolute top-6 right-6 text-white/60 hover:text-white transition p-2 bg-white/10 rounded-full" aria-label="Close proof">
                        <X className="w-8 h-8" />
                    </button>
                    {proofView.isPdf ? (
                        <iframe title="Payment proof" src={proofView.url} className="w-full max-w-3xl h-[85vh] bg-white rounded-lg" onClick={(e) => e.stopPropagation()} />
                    ) : (
                        <img src={proofView.url} alt="Payment proof" className="max-w-full max-h-[85vh] object-contain rounded-lg shadow-2xl border border-white/20" onClick={(e) => e.stopPropagation()} />
                    )}
                    <a href={proofView.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="absolute bottom-6 left-1/2 -translate-x-1/2 bg-white/10 text-white px-4 py-2 rounded-full text-xs font-bold border border-white/20">
                        Open in new tab
                    </a>
                </div>
            )}

            {/* TOKEN PROOF VIEWER */}
            {showProof && (
                <div className="fixed inset-0 z-[100] bg-black/90 backdrop-blur-sm flex justify-center items-center p-4" onClick={() => setShowProof(false)}>
                    <button className="absolute top-6 right-6 text-white/50 hover:text-white transition p-2 bg-white/10 rounded-full" aria-label="Close proof">
                        <X className="w-8 h-8" />
                    </button>
                    <img src={showProof} alt="Payment proof" className="max-w-full max-h-[85vh] object-contain rounded-lg shadow-2xl border border-white/20" onClick={(e) => e.stopPropagation()} />
                </div>
            )}
        </div>
        </Layer>
    );
};

export default StudentManager;
