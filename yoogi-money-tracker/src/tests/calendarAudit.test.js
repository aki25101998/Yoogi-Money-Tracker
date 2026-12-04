import { describe, expect, it } from 'vitest';
import { advanceRecurringDate, getRecurringBatch } from '../utils/recurrence';
import { getLocalDateStr } from '../utils/dates';
import { getInstallmentPaymentMonth } from '../utils/transactionUtils';

describe('calendar boundaries', () => {
    it('uses the same local day for an ISO timestamp and a date-only value', () => {
        const localMidnight = new Date(2026, 11, 3, 0, 30);
        expect(getLocalDateStr(localMidnight.toISOString())).toBe(getLocalDateStr('2026-12-03'));
    });

    it('keeps the anchor after a shorter month', () => {
        const january = new Date(2026, 0, 31, 12);
        const february = advanceRecurringDate(january, january, 'Tháng', 1, 31);
        expect(february).toEqual(new Date(2026, 1, 28, 12));
        expect(advanceRecurringDate(february, february, 'Tháng', 1, 31)).toEqual(new Date(2026, 2, 31, 12));
    });

    it('catches up to the next anchored occurrence and rejects invalid intervals', () => {
        const start = new Date(2024, 1, 29, 12);
        expect(advanceRecurringDate(start, new Date(2027, 11, 1), 'Năm', 1, 29)).toEqual(new Date(2028, 1, 29, 12));
        expect(advanceRecurringDate(start, start, 'Tháng', -1, 29)).toBeNull();
        expect(advanceRecurringDate(start, start, 'invalid', 1, 29)).toBeNull();
    });

    it('prefers a saved payment period over the posting date and edited note', () => {
        const txn = { installmentPaymentKey: 'user:plan:2026-02', date: '2026-03-01', description: 'Edited' };
        expect(getInstallmentPaymentMonth(txn)).toBe('2026-02');
        expect(getInstallmentPaymentMonth({ ...txn, paymentMonth: '2026-01' })).toBe('2026-01');
    });
});

describe('recurring catch-up', () => {
    it('returns each missed monthly occurrence with its actual date', () => {
        const january = new Date(2026, 0, 31, 12);
        const batch = getRecurringBatch({ nextDate: january, intervalUnit: 'Tháng', intervalValue: 1 },
            new Date(2026, 2, 31, 13));
        expect(batch.dates).toEqual([january, new Date(2026, 1, 28, 12), new Date(2026, 2, 31, 12)]
            .map(date => date.toISOString()));
        expect(batch.nextDate).toBe(new Date(2026, 3, 30, 12).toISOString());
    });

    it('keeps overdue dates for the next batch after the limit', () => {
        const first = new Date(2026, 0, 1, 12);
        const schedule = { nextDate: first, intervalUnit: 'Ngày', intervalValue: 1 };
        const now = new Date(2026, 5, 1, 12);
        const batch = getRecurringBatch(schedule, now);
        expect(batch.dates).toHaveLength(100);
        const rest = getRecurringBatch({ ...schedule, nextDate: batch.nextDate }, now);
        expect(rest.dates[0]).toBe(batch.nextDate);
        expect(new Date(rest.nextDate) > now).toBe(true);
    });
});
