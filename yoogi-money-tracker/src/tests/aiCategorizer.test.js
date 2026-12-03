import { describe, it, expect, vi, beforeEach } from 'vitest';

const { invokeMock } = vi.hoisted(() => ({
    invokeMock: vi.fn(),
}));

vi.mock('../config/supabase', () => ({
    supabase: {
        functions: {
            invoke: invokeMock,
        },
    },
}));

import { categorizeTransaction, guessTransactionType } from '../utils/aiCategorizer';

const SAMPLE_CATEGORIES = [
    {
        id: 'cat_expense_social',
        name: 'Giao tế & Nghĩa vụ',
        type: 'expense',
        subcategories: [
            { id: 'giao_te', name: 'Giao tế' },
        ],
    },
    {
        id: 'cat_income_other',
        name: 'Thu nhập Khác',
        type: 'income',
        subcategories: [
            { id: 'duoc_tang', name: 'Được tặng' },
        ],
    },
    {
        id: 'uncategorized_expense',
        name: 'Chưa phân loại',
        type: 'expense',
        subcategories: [],
    },
    {
        id: 'uncategorized_income',
        name: 'Chưa phân loại',
        type: 'income',
        subcategories: [],
    },
    {
        id: 'cat_transfer',
        name: 'Chuyển tiền',
        type: 'transfer',
        subcategories: [],
    },
];

describe('aiCategorizer', () => {
    beforeEach(() => {
        invokeMock.mockReset();
    });

    describe('guessTransactionType', () => {
        it('recognizes family/person giving money phrases as income', () => {
            expect(guessTransactionType('Phụ Huynh Cho')).toBe('income');
            expect(guessTransactionType('Mẹ Cho')).toBe('income');
            expect(guessTransactionType('Được Cho')).toBe('income');
        });

        it('keeps normal giving/spending phrases without recipient-as-user as expense', () => {
            expect(guessTransactionType('Cho Em Gái')).toBe('expense');
            expect(guessTransactionType('Ăn Sáng')).toBe('expense');
        });
    });

    describe('categorizeTransaction - AI Memory sync', () => {
        it('uses matched income category type even if description lacks income keywords', async () => {
            const memories = [
                {
                    id: 'mem-1',
                    keyword: 'tiền lì xì',
                    categoryId: 'cat_income_other',
                    subcategoryId: 'duoc_tang',
                },
            ];

            const result = await categorizeTransaction(
                'tiền lì xì 200k',
                SAMPLE_CATEGORIES,
                memories,
                [],
                [],
                []
            );

            expect(result.aiSource).toBe('memory');
            expect(result.type).toBe('income');
            expect(result.categoryId).toBe('cat_income_other');
            expect(result.subcategoryId).toBe('duoc_tang');
            expect(result.amount).toBe(200000);
            expect(invokeMock).not.toHaveBeenCalled();
        });

        it('uses matched expense category type even if description contains an income keyword', async () => {
            const memories = [
                {
                    id: 'mem-2',
                    keyword: 'lương khô',
                    categoryId: 'cat_expense_social',
                    subcategoryId: 'giao_te',
                },
            ];

            const result = await categorizeTransaction(
                'lương khô 50k',
                SAMPLE_CATEGORIES,
                memories,
                [],
                [],
                []
            );

            expect(result.aiSource).toBe('memory');
            expect(result.type).toBe('expense');
            expect(result.categoryId).toBe('cat_expense_social');
        });
    });

    describe('categorizeTransaction - Gemini category/type sync', () => {
        it('corrects mismatched expense type to income when Gemini picks an income category', async () => {
            invokeMock.mockResolvedValue({
                data: {
                    candidates: [{
                        content: {
                            parts: [{
                                text: JSON.stringify({
                                    type: 'expense',
                                    categoryId: 'cat_income_other',
                                    subcategoryId: 'duoc_tang',
                                    formattedDescription: 'Phụ Huynh Cho',
                                    confidence: 0.95,
                                }),
                            }],
                        },
                    }],
                },
                error: null,
            });

            const result = await categorizeTransaction(
                'Phụ huynh cho 200k',
                SAMPLE_CATEGORIES,
                [],
                [],
                [],
                []
            );

            expect(result.aiSource).toBe('gemini');
            expect(result.type).toBe('income');
            expect(result.categoryId).toBe('cat_income_other');
            expect(result.subcategoryId).toBe('duoc_tang');
            expect(result.amount).toBe(200000);
        });

        it('corrects mismatched income type to expense and clears invalid subcategory', async () => {
            invokeMock.mockResolvedValue({
                data: {
                    candidates: [{
                        content: {
                            parts: [{
                                text: JSON.stringify({
                                    type: 'income',
                                    categoryId: 'cat_expense_social',
                                    subcategoryId: 'duoc_tang',
                                    formattedDescription: 'Mừng Cưới',
                                    confidence: 0.9,
                                }),
                            }],
                        },
                    }],
                },
                error: null,
            });

            const result = await categorizeTransaction(
                'mừng cưới 500k',
                SAMPLE_CATEGORIES,
                [],
                [],
                [],
                []
            );

            expect(result.type).toBe('expense');
            expect(result.categoryId).toBe('cat_expense_social');
            expect(result.subcategoryId).toBe('');
        });

        it('falls back to default uncategorized when Gemini returns unknown categoryId', async () => {
            invokeMock.mockResolvedValue({
                data: {
                    candidates: [{
                        content: {
                            parts: [{
                                text: JSON.stringify({
                                    type: 'expense',
                                    categoryId: 'non_existent',
                                    subcategoryId: 'unknown',
                                    formattedDescription: 'Chi Khác',
                                    confidence: 0.85,
                                }),
                            }],
                        },
                    }],
                },
                error: null,
            });

            const result = await categorizeTransaction(
                'chi khác 100k',
                SAMPLE_CATEGORIES,
                [],
                [],
                [],
                []
            );

            expect(result.type).toBe('expense');
            expect(result.categoryId).toBe('uncategorized_expense');
            expect(result.subcategoryId).toBe('');
        });

        it('preserves transfer type without forcing income/expense category fallback', async () => {
            invokeMock.mockResolvedValue({
                data: {
                    candidates: [{
                        content: {
                            parts: [{
                                text: JSON.stringify({
                                    type: 'transfer',
                                    categoryId: '',
                                    subcategoryId: '',
                                    walletId: 'w1',
                                    transferTo: 'w2',
                                    formattedDescription: 'Chuyển Ví',
                                    confidence: 0.95,
                                }),
                            }],
                        },
                    }],
                },
                error: null,
            });

            const result = await categorizeTransaction(
                'chuyển 300k từ ví 1 sang ví 2',
                SAMPLE_CATEGORIES,
                [],
                [],
                [],
                []
            );

            expect(result.type).toBe('transfer');
            expect(result.walletId).toBe('w1');
            expect(result.transferTo).toBe('w2');
        });
    });
});
