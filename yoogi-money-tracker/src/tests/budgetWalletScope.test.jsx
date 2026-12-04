import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import BudgetProgressWidget from '../components/dashboard/BudgetProgressWidget';

describe('budget wallet scope', () => {
    const transactions = [
        { type: 'income', walletId: 'tracked', categoryId: 'salary', amount: 1000000 },
        { type: 'income', walletId: 'other', categoryId: 'salary', amount: 2000000 },
        { type: 'expense', walletId: 'tracked', categoryId: 'food', amount: 150000 },
        { type: 'expense', walletId: 'other', categoryId: 'food', amount: 250000 }
    ];
    const budgetPortfolios = [{ id: 'food-fund', name: 'Ăn uống', percentage: 50, expenseCategoryIds: ['food'] }];
    const render = walletIds => renderToStaticMarkup(<BudgetProgressWidget
        transactions={transactions} wallets={[]} categories={[]} budgetPortfolios={budgetPortfolios}
        budgetSettings={{ incomeCategoryIds: ['salary'], walletIds }}
    />);

    it('counts only the selected wallets for base income and portfolio expenses', () => {
        const html = render(['tracked']);
        expect(html).toContain('1.000.000');
        expect(html).toContain('150.000');
        expect(html).not.toContain('400.000');
    });

    it('counts all wallets when none are selected', () => {
        const html = render([]);
        expect(html).toContain('3.000.000');
        expect(html).toContain('400.000');
    });
});
