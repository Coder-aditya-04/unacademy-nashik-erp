import { db } from '../firebase';
import { collection, addDoc, doc, updateDoc, serverTimestamp, arrayUnion } from 'firebase/firestore';
import { getCachedAdmissions, clearAdmissionsCache } from './cacheService';
import { sessionFor } from '../utils/academicYear';
import { upcomingDues } from '../utils/upcomingDues';

// RECORD TOKEN & CONVERT LEAD
export const processTokenPayment = async (paymentData, userProfile) => {
    try {
        // LOGIC FIX:
        // amount = The TOTAL FEE (e.g., 1,00,000)
        // totalPaid = The TOKEN (e.g., 5,000)
        // Balance = 95,000 (Calculated automatically by 100k - 5k)

        const totalFee = parseFloat(paymentData.finalTotalFee) || parseFloat(paymentData.amount);
        const tokenAmount = parseFloat(paymentData.amount);

        // 1. Create the Admission Record (The Financial Record)
        const admissionRef = await addDoc(collection(db, "admissions"), {
            leadId: paymentData.leadId || null,
            studentName: paymentData.studentName,
            phone: paymentData.phone,
            program: paymentData.program,
            centerId: userProfile.centerId,
            centerName: userProfile.centerId === 'PRAYAS' ? 'Prayas' : 'Unacademy', // Simplified logic

            // FINANCIALS (FIXED)
            amount: totalFee, // This is the TOTAL DEBT
            totalPaid: tokenAmount, // This is what they paid NOW

            paymentMode: paymentData.paymentMode,
            proofImage: paymentData.proofImage || null,

            // Meta
            status: "TOKEN_PAID", // Initial Status
            bookedBy: userProfile?.name || "Accounts",
            bookedById: userProfile?.uid || "unknown",
            enrollmentDate: paymentData.enrollmentDate || null, // SAVE DATE
            academicYear: sessionFor(paymentData.enrollmentDate || new Date()).key,
            createdAt: serverTimestamp(),

            // Initialize Payment History Array
            payments: [{
                amount: tokenAmount,
                mode: paymentData.paymentMode,
                date: new Date(), // Storing as object for easier PDF generation later
                type: "TOKEN"
            }]
        });

        clearAdmissionsCache();

        // 2. If this came from a Lead, update the Lead Status
        if (paymentData.leadId) {
            const leadRef = doc(db, "leads", paymentData.leadId);
            await updateDoc(leadRef, {
                status: "CONVERTED", // Mark as Won
                admissionId: admissionRef.id, // Link to the money record
                lastUpdated: serverTimestamp(),
                timeline: arrayUnion({
                    type: "PAYMENT",
                    result: "Token Received",
                    note: `Amount: ₹${paymentData.amount} (${paymentData.paymentMode})`,
                    date: new Date(),
                    by: userProfile?.name || "Accounts"
                })
            });
        }

        return { success: true, id: admissionRef.id };

    } catch (error) {
        console.error("Payment Error:", error);
        return { success: false, error: error.message };
    }
};

// SET PAYMENT REMINDER (New)
export const updatePaymentReminder = async (admissionId, dateStr, userProfile) => {
    try {
        const adRef = doc(db, "admissions", admissionId);
        await updateDoc(adRef, {
            nextPaymentDate: dateStr, // YYYY-MM-DD
            lastUpdated: serverTimestamp(),
            // Optional: Log who set the reminder
            reminderSetBy: userProfile?.name || "Team"
        });
        clearAdmissionsCache();
        return { success: true };
    } catch (error) {
        console.error("Error setting reminder:", error);
        return { success: false, error: error.message };
    }
};

// FETCH PENDING DUES (dashboard reminder and the bell)
export const fetchUpcomingInstallments = async (userProfileOrUid) => {
    try {
        // Handle both full profile (New) and just UID (Legacy calls)
        const user = typeof userProfileOrUid === 'object' ? userProfileOrUid : { uid: userProfileOrUid };
        const admissions = await getCachedAdmissions(user.centerId, false, { allSessions: true });
        return upcomingDues(admissions, user);
    } catch (error) {
        console.error("Error fetching dues:", error);
        return [];
    }
};
