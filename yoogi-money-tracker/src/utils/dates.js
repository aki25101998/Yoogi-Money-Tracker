/**
 * Extracts local date string 'YYYY-MM-DD' from any date representation,
 * preventing UTC offset shifts.
 */
export const getLocalDateStr = (dateInput) => {
    if (!dateInput) return '';
    if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
        return dateInput;
    }
    const d = new Date(dateInput);
    if (isNaN(d.getTime())) return '';
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().split('T')[0];
};

export const isMonthKey = (month) => /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month);

export const isDateKey = (date) => {
    if (typeof date !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(date)) return false;
    const parsed = new Date(`${date}T00:00:00Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
};

export const shiftMonth = (month, offset) => {
    const [year, number] = month.split('-').map(Number);
    return new Date(Date.UTC(year, number - 1 + offset, 1)).toISOString().slice(0, 7);
};

export const formatMonth = (month) => `${month.slice(5, 7)}/${month.slice(0, 4)}`;
export const formatDateKey = (date) => `${date.slice(8, 10)}/${formatMonth(date)}`;
