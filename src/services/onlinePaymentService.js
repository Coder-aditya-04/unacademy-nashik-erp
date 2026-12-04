// Fee payments parents make in the KAP Connect app; see onlinePaymentCore.js.
import { db } from '../firebase';
import { clearAdmissionsCache } from './cacheService';
import * as core from './onlinePaymentCore';

export { ONLINE_PAYMENTS, paymentEntryFor } from './onlinePaymentCore';

export const listOnlinePayments = (status) => core.listOnlinePayments(db, status);

export const approveOnlinePayment = async (opId, userProfile) => {
    await core.approveOnlinePayment(db, opId, userProfile);
    clearAdmissionsCache();
};

export const rejectOnlinePayment = (opId, reason, userProfile) => core.rejectOnlinePayment(db, opId, reason, userProfile);
