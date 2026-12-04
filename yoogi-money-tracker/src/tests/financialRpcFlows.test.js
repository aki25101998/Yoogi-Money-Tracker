import { beforeEach, describe, expect, it, vi } from 'vitest';
import { recordRecurringOccurrences, updateTransaction } from '../services/transactionService';
import { getRecurringBatch } from '../utils/recurrence';

const client = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));

vi.mock('../config/supabase', () => ({ supabase: client }));

describe('financial writes', () => {
    beforeEach(() => vi.resetAllMocks());

    it('edits a payment and its installment totals through one atomic request', async () => {
        const saved = { id: 'payment', amount: 70, installment_id: 'plan' };
        client.rpc.mockResolvedValue({ data: saved, error: null });

        await expect(updateTransaction('user', 'payment', {
            amount: 70, description: 'Payment for December'
        })).resolves.toEqual(saved);

        expect(client.rpc).toHaveBeenCalledExactlyOnceWith('update_transaction_atomic', {
            p_user_id: 'user', p_id: 'payment',
            p_updates: { amount: 70, note: 'Payment for December' },
            p_time_zone: expect.any(String)
        });
        expect(client.from).not.toHaveBeenCalled();
    });

    it('sends all due recurring occurrences and the next date in a single request', async () => {
        const now = new Date(2026, 11, 4, 12);
        const dates = [2, 3, 4].map(day => new Date(2026, 11, day, 10).toISOString());
        const next = new Date(2026, 11, 5, 10).toISOString();
        const batch = getRecurringBatch({ nextDate: dates[0], intervalUnit: 'Ngày', intervalValue: 1 }, now);
        client.rpc.mockResolvedValue({ data: 3, error: null });

        await expect(recordRecurringOccurrences('user', 'schedule', batch)).resolves.toBe(3);

        expect(client.rpc).toHaveBeenCalledExactlyOnceWith('record_recurring_occurrences', {
            p_user_id: 'user', p_schedule_id: 'schedule', p_dates: dates,
            p_next_date: next, p_anchor_day: 2
        });
        expect(client.from).not.toHaveBeenCalled();
    });
});
