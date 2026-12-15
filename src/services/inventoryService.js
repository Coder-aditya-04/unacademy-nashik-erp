// Inventory desk (Aditya, 7 Dec 2026): stock of T-shirts, books, ID cards and
// other items per centre, and what each student was given.
//   inventory_items/{id}: { name, kind, size, centerId, stock, minStock, active }
//   inventory_moves/{id}: { itemId, itemName, kind, centerId, qty (+ in / - out),
//       type: IN | ISSUE | RETURN | ADJUST, admissionId?, studentName?, rollNumber?, note, by, byUid, at }
// Stock changes and the move are written in one transaction.
import { collection, doc, onSnapshot, query, where, runTransaction, serverTimestamp, Timestamp, addDoc, updateDoc, getDocs, orderBy, limit } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, storage } from '../firebase';
import { centreIds } from './scope';

const ITEMS = 'inventory_items';
const MOVES = 'inventory_moves';
const rows = (s) => s.docs.map(d => ({ id: d.id, ...d.data() }));
const ms = (t) => (t?.seconds ? t.seconds * 1000 : t ? new Date(t).getTime() : 0);

export const canRunInventory = (role) => ['INVENTORY', 'DIRECTOR', 'MANAGER'].includes(String(role || '').toUpperCase());

export const subscribeItems = (centerId, cb) => onSnapshot(
    query(collection(db, ITEMS), where('centerId', '==', centerId)),
    (s) => cb(rows(s).filter(i => i.active !== false).sort((a, b) => String(a.kind).localeCompare(String(b.kind)) || String(a.name).localeCompare(String(b.name)))),
    (e) => { console.error(e); cb([]); });

export const subscribeMoves = (centerId, cb, n = 300) => onSnapshot(
    query(collection(db, MOVES), where('centerId', '==', centerId), orderBy('at', 'desc'), limit(n)),
    (s) => cb(rows(s).map(m => ({ ...m, atMs: ms(m.at) }))),
    (e) => { console.error(e); cb([]); });

// Every kit hand-out and take-back of a centre, to show who already got what.
export const subscribeKitMoves = (centerId, cb) => onSnapshot(
    query(collection(db, MOVES), where('centerId', '==', centerId), where('type', 'in', ['ISSUE', 'RETURN'])),
    (s) => cb(rows(s).map(m => ({ ...m, atMs: ms(m.at) }))),
    (e) => { console.error(e); cb([]); });

// centerId is part of the query so the security rules can allow it.
export const fetchStudentMoves = async (admissionId, centerId) => rows(await getDocs(query(collection(db, MOVES), where('centerId', '==', centerId), where('admissionId', '==', admissionId))))
    .map(m => ({ ...m, atMs: ms(m.at) }));

export const addItem = async ({ name, kind, size = '', centerId, stock = 0, minStock = 5 }, user) => {
    const n = String(name || '').trim();
    if (!n) throw new Error('Give the item a name.');
    const ref = await addDoc(collection(db, ITEMS), {
        name: n.slice(0, 60), kind: kind || 'OTHER', size: String(size || '').trim().slice(0, 12), centerId,
        stock: 0, minStock: Math.max(0, Number(minStock) || 0), active: true, createdAt: serverTimestamp(), by: user?.name || '',
    });
    if (Number(stock) > 0) await moveStock({ item: { id: ref.id, name: n, kind, centerId }, qty: Number(stock), type: 'IN', note: 'Opening stock' }, user);
    return ref.id;
};

export const updateItem = (id, data) => updateDoc(doc(db, ITEMS, id), {
    ...(data.name != null ? { name: String(data.name).trim().slice(0, 60) } : {}),
    ...(data.minStock != null ? { minStock: Math.max(0, Number(data.minStock) || 0) } : {}),
    ...(data.active != null ? { active: !!data.active } : {}),
});

// qty > 0 adds stock, < 0 takes it out. ISSUE needs a student and stock left.
export const moveStock = async ({ item, qty, type, note = '', student = null }, user) => {
    const q = Math.round(Number(qty));
    if (!q) throw new Error('Enter a quantity.');
    const itemRef = doc(db, ITEMS, item.id);
    const moveRef = doc(collection(db, MOVES));
    await runTransaction(db, async (tx) => {
        const snap = await tx.get(itemRef);
        if (!snap.exists()) throw new Error('Item not found.');
        const left = (Number(snap.data().stock) || 0) + q;
        if (left < 0) throw new Error(`Only ${snap.data().stock || 0} left of ${snap.data().name}.`);
        tx.update(itemRef, { stock: left, updatedAt: serverTimestamp() });
        tx.set(moveRef, {
            itemId: item.id, itemName: snap.data().name + (snap.data().size ? ` (${snap.data().size})` : ''), kind: snap.data().kind || 'OTHER',
            centerId: snap.data().centerId, qty: q, type, note: String(note || '').trim().slice(0, 200), stockAfter: left,
            ...(student ? { admissionId: student.id, studentName: student.studentName || '', rollNumber: student.rollNumber || '' } : {}),
            by: user?.name || user?.email || 'Inventory', byUid: user?.uid || '', at: Timestamp.now(),
        });
    });
    return moveRef.id;
};

export const giveToStudent = (item, student, user, note = '') => moveStock({ item, qty: -1, type: 'ISSUE', student, note }, user);
export const takeBack = (item, student, user, note = '') => moveStock({ item, qty: 1, type: 'RETURN', student, note }, user);

// Admissions of the centre (read-only), for the desk's student search.
export const admissionsQuery = (centerId) => query(collection(db, 'admissions'), where('centerId', 'in', centreIds(centerId)));

// Student photo for the ID card: shrunk to 600 px JPEG, saved in Storage and
// linked on the admission as photoUrl (KAP Connect reads the same field).
const shrink = (file, max = 600) => new Promise((res, rej) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        c.toBlob(b => (b ? res(b) : rej(new Error('Could not read the photo'))), 'image/jpeg', 0.85);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('This file is not a photo')); };
    img.src = url;
});
export const saveStudentPhoto = async (admissionId, file) => {
    const blob = await shrink(file);
    const r = ref(storage, `student_photos/${admissionId}.jpg`);
    await uploadBytes(r, blob, { contentType: 'image/jpeg' });
    const url = await getDownloadURL(r);
    await updateDoc(doc(db, 'admissions', admissionId), { photoUrl: url, photoAt: serverTimestamp() });
    return url;
};
