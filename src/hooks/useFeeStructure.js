import { useState, useEffect } from 'react';
import { fetchFeeStructures, seedInitialFeeData } from '../services/feeService';
import { PROGRAMS } from '../utils/feeData';

export const useFeeStructure = () => {
    const [feeStructures, setFeeStructures] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    const loadFees = async () => {
        setLoading(true);
        try {
            // 1. Try to fetch
            let data = await fetchFeeStructures();

            // 2. If empty, seed automatically (Self-healing)
            // Only Director or Accounts may write the defaults; anyone else
            // uses the built-in list so the calculator never shows 0 courses.
            if (Object.keys(data).length === 0) {
                try { await seedInitialFeeData(); data = await fetchFeeStructures(); }
                catch { data = {}; }
                if (Object.keys(data).length === 0) data = { ...PROGRAMS };
            }

            setFeeStructures(data);
        } catch (err) {
            console.error("Failed to load fee structures", err);
            setError(err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadFees();
    }, []);

    // Expose reload function for when updates happen
    return { feeStructures, loading, error, reloadFees: loadFees };
};
