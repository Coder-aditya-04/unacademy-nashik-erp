// Read and save the score scholarship scale (settings/score_scale).
import { doc, onSnapshot, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { cleanScale, DEFAULT_SCALE } from '../utils/scoreScale';

export const subscribeScale = (cb) => onSnapshot(doc(db, 'settings', 'score_scale'),
    (s) => cb(cleanScale(s.exists() ? s.data() : DEFAULT_SCALE)), () => cb(cleanScale(DEFAULT_SCALE)));
export const saveScale = (scale, user) => setDoc(doc(db, 'settings', 'score_scale'), { ...cleanScale(scale), updatedBy: user?.name || 'Manager', updatedAt: serverTimestamp() });
