// Rows of a live list, read again only when they change (25 Dec 2026, "the app
// is slow"). Every change to a list used to unpack every record in it: saving
// one call made a phone unpack all 700 leads of the queue again. Make one
// reader per listener and pass it each snapshot.
// includeMetadataChanges must match the listener's own option.
export const rowReader = ({ includeMetadataChanges = false } = {}) => {
    const kept = new Map(); // id -> row
    return (snapshot) => {
        snapshot.docChanges({ includeMetadataChanges }).forEach(({ type, doc }) => {
            if (type === 'removed') kept.delete(doc.id);
            else kept.set(doc.id, { id: doc.id, ...doc.data() });
        });
        return snapshot.docs.map((d) => {
            if (!kept.has(d.id)) kept.set(d.id, { id: d.id, ...d.data() });
            return kept.get(d.id);
        });
    };
};
