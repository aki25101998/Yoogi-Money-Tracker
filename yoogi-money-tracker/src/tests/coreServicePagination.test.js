import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { fromMock, channelMock, removeChannelMock } = vi.hoisted(() => ({
    fromMock: vi.fn(),
    channelMock: vi.fn(),
    removeChannelMock: vi.fn(),
}));

vi.mock('../config/supabase', () => ({
    supabase: {
        from: fromMock,
        channel: channelMock,
        removeChannel: removeChannelMock,
    },
}));

import { createSubscription } from '../services/coreService';

const mockQuery = (range) => {
    const query = { select: vi.fn(), eq: vi.fn(), order: vi.fn(), range };
    query.select.mockReturnValue(query);
    query.eq.mockReturnValue(query);
    query.order.mockReturnValue(query);
    fromMock.mockReturnValue(query);
};

describe('coreService createSubscription pagination', () => {
    beforeEach(() => {
        vi.stubGlobal('window', {
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            dispatchEvent: vi.fn(),
        });
        vi.stubGlobal('document', {
            visibilityState: 'visible',
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
        });

        channelMock.mockReturnValue({
            on: vi.fn().mockReturnThis(),
            subscribe: vi.fn().mockReturnValue({}),
        });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('fetches all pages when table has more than 1000 rows', async () => {
        const firstBatch = Array.from({ length: 1000 }, (_, i) => ({
            id: `txn-${i}`,
            type: 'expense',
            amount: 1000,
        }));
        const secondBatch = Array.from({ length: 250 }, (_, i) => ({
            id: `txn-${1000 + i}`,
            type: 'income',
            amount: 2000,
        }));

        const rangeMock = vi.fn()
            .mockResolvedValueOnce({ data: firstBatch, error: null })
            .mockResolvedValueOnce({ data: secondBatch, error: null });

        mockQuery(rangeMock);

        const received = await new Promise((resolve) => {
            const unsubscribe = createSubscription('transactions', 'user-1', (rows) => {
                resolve({ rows, unsubscribe });
            }, 'date', false);
        });

        expect(rangeMock).toHaveBeenCalledTimes(2);
        expect(rangeMock).toHaveBeenNthCalledWith(1, 0, 999);
        expect(rangeMock).toHaveBeenNthCalledWith(2, 1000, 1999);
        expect(received.rows).toHaveLength(1250);
        expect(received.rows[0].id).toBe('txn-0');
        expect(received.rows[1249].id).toBe('txn-1249');
        received.unsubscribe();
    });
    it('keeps the previous data when a refresh fails', async () => {
        const callback = vi.fn();
        mockQuery(vi.fn()
            .mockResolvedValueOnce({ data: [{ id: 'saved' }], error: null })
            .mockResolvedValueOnce({ data: null, error: new Error('offline') }));
        const stop = createSubscription('transactions', 'user-1', callback);
        try {
            await vi.waitFor(() => expect(callback).toHaveBeenCalledWith([{ id: 'saved' }]));
            const onMutation = window.addEventListener.mock.calls.find(([name]) => name === 'supabase_mutate')[1];
            onMutation({ detail: 'transactions' });
            await vi.waitFor(() => expect(window.dispatchEvent).toHaveBeenCalledTimes(1));
            expect(callback).toHaveBeenCalledTimes(1);
        } finally {
            stop();
        }
    });

    it('ignores out-of-order responses and responses after unsubscribe', async () => {
        const requests = [];
        mockQuery(vi.fn(() => new Promise(resolve => requests.push(resolve))));
        const callback = vi.fn();
        const stop = createSubscription('transactions', 'user-1', callback);
        const onMutation = window.addEventListener.mock.calls.find(([name]) => name === 'supabase_mutate')[1];
        onMutation({ detail: 'transactions' });
        requests[1]({ data: [{ id: 'new' }] });
        await vi.waitFor(() => expect(callback).toHaveBeenCalledWith([{ id: 'new' }]));
        requests[0]({ data: [{ id: 'old' }] });
        onMutation({ detail: 'transactions' });
        stop();
        requests[2]({ data: [{ id: 'after-stop' }] });
        await Promise.resolve();
        expect(callback).toHaveBeenCalledTimes(1);
    });

});
