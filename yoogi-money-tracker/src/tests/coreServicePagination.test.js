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

describe('coreService createSubscription pagination', () => {
    beforeEach(() => {
        vi.stubGlobal('window', {
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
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

        fromMock.mockReturnValue({
            select: () => ({
                eq: () => ({
                    order: () => ({
                        range: rangeMock,
                    }),
                }),
            }),
        });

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
});
