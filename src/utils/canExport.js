// Downloading lists (CSV) is for the Director and centre Managers only
// (Aditya, 6 Dec 2026), so leads and fee data don't leave with other staff.
export const canExport = (profile) => ['DIRECTOR', 'MANAGER'].includes(String(profile?.role || '').toUpperCase());
