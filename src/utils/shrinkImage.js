// Payment proofs on the admission form are kept inline in the admission
// (as a data URL), and Firestore refuses any document over 1 MB. A phone
// photo is 2-5 MB, so shrink it first: longest side 1400 px, JPEG.
// A ~3 MB photo becomes ~150-250 KB and stays readable.
const readAsDataUrl = (file) => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
});

export const shrinkImage = async (file, { maxSide = 1400, quality = 0.72 } = {}) => {
    const original = await readAsDataUrl(file);
    if (!/^image\//.test(file?.type || '') || /gif|svg/.test(file.type)) return original;
    try {
        const img = await new Promise((resolve, reject) => {
            const i = new Image();
            i.onload = () => resolve(i);
            i.onerror = reject;
            i.src = original;
        });
        const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const w = Math.max(1, Math.round(img.naturalWidth * scale));
        const h = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const small = canvas.toDataURL('image/jpeg', quality);
        return small.length < original.length ? small : original;
    } catch {
        return original;
    }
};
