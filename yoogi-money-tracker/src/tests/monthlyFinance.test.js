import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { calculateDailyDiscipline } from '../hooks/useDailyDiscipline';
import NetWorthPage from '../pages/NetWorthPage';
import NetWorthEditor from '../components/net-worth/NetWorthEditor';
import { deleteNetWorthSnapshot, getMonthlyBudgetConfig, loadNetWorthMarketPrices, saveMonthlyDailyBudget, saveNetWorthSnapshot } from '../services/monthlyFinanceService';
import { filterNetWorthSnapshots, getLinkedWalletCash, getNetWorthDate, getNetWorthTotals, isEmptyNetWorthSnapshot, validateNetWorth } from '../utils/netWorth';
import { calculateWalletBalances } from '../utils/walletBalances';
import { getPageFromLocation, getPageTitle } from '../utils/routes';

vi.mock('../config/supabase', () => ({ supabase: {} }));

function monthlyClient(expectedTable) {
    const rows = new Map();
    const client = {
        from(table) {
            expect(table).toBe(expectedTable);
            return {
                upsert(row, options) {
                    expect(options.onConflict).toBe('user_id,month');
                    rows.set(`${row.user_id}/${row.month}`, row);
                    return { select: () => ({ single: async () => ({ data: row }) }) };
                }
            };
        }
    };
    return { client, rows };
}

describe('monthly finances', () => {
    it('keeps different calendar limits and classifications when the next month changes', async () => {
        const fallback = { enabled: true, daily_limit: 150_000, category_ids: ['food'], wallet_ids: [] };
        const { client, rows } = monthlyClient('monthly_daily_budget_settings');
        const november = await saveMonthlyDailyBudget('user-1', '2026-11', { ...fallback, daily_limit: 160_000 }, client);
        await saveMonthlyDailyBudget('user-1', '2026-12', { ...fallback, daily_limit: 180_000 }, client);
        const december = await saveMonthlyDailyBudget('user-1', '2026-12', { ...fallback, daily_limit: 200_000 }, client);
        expect(rows.size).toBe(2);
        const saved = [november, december];
        expect(getMonthlyBudgetConfig(saved, '2026-10', fallback)).toBe(fallback);

        const transactions = ['2026-11-01', '2026-12-01'].map(date => ({ date, amount: 175_000, type: 'expense', categoryId: 'food' }));
        const status = (month) => calculateDailyDiscipline({
            config: getMonthlyBudgetConfig(saved, month, fallback),
            currentDateStr: '2027-01-01', selectedMonth: month, transactions
        }).calendarDays[0].status;
        expect(status('2026-11')).toBe('fail');
        expect(status('2026-12')).toBe('pass');
    });

    it('stores net worth balances and notes per month and supports a negative total', async () => {
        const { client, rows } = monthlyClient('net_worth_snapshots');
        const november = await saveNetWorthSnapshot('user-1', '2026-11', {
            cash: '100000', emergencyFund: '500000', crypto: '200000', installmentDebt: '900000', note: '  Chốt tháng 11  '
        }, client);
        const december = await saveNetWorthSnapshot('user-1', '2026-12', { emergencyFund: 600_000, otherDebt: 100_000 }, client);
        expect(rows.size).toBe(2);
        expect(november.note).toBe('Chốt tháng 11');
        expect(december.note).toBeNull();
        expect(getNetWorthTotals(november)).toEqual({ assets: 800_000, debt: 900_000, netWorth: -100_000 });
        expect(getNetWorthTotals(december).netWorth - getNetWorthTotals(november).netWorth).toBe(600_000);
        expect(() => validateNetWorth({ crypto: '-1' })).toThrow('Coin cần là số nguyên');
        expect(() => validateNetWorth({ otherDebt: '123.4' })).toThrow('Nợ khác');
        await expect(saveNetWorthSnapshot('user-1', '2026-13', {}, client)).rejects.toThrow('Tháng ghi nhận');
    });

    it('opens the net worth page through a direct URL', () => {
        expect(getPageFromLocation('/net-worth')).toBe('net-worth');
        expect(getPageTitle('net-worth')).toBe('Tài sản ròng | Yoogi Money Tracker');
    });

    it('stores quantities separately from the manual balances and values fractional holdings in VND', async () => {
        const { client, rows } = monthlyClient('net_worth_snapshots');
        const holdings = await saveNetWorthSnapshot('user-1', '2026-12', { goldChi: '1,5', bitcoin: '0.00000001' }, client);
        expect(rows.get('user-1/2026-12-01')).toMatchObject({ gold_chi: 1.5, bitcoin: 0.00000001, crypto: 0 });
        expect(isEmptyNetWorthSnapshot(holdings)).toBe(false);
        const quotes = { gold: { priceVnd: 13_500_000 }, bitcoin: { priceVnd: 2_500_000_050 } };
        expect(getNetWorthTotals({ ...holdings, crypto: 100 }, quotes)).toEqual({ assets: 20_250_125, debt: 0, netWorth: 20_250_125 });
        expect(getNetWorthTotals({ ...holdings, otherDebt: 10 }, { gold: quotes.gold })).toEqual({ assets: null, debt: 10, netWorth: null });
        expect(() => validateNetWorth({ bitcoin: '0.000000001' })).toThrow('Bitcoin');
        expect(() => validateNetWorth({ goldChi: '-1' })).toThrow('Số chỉ vàng');
        expect(validateNetWorth({ bitcoin: '' }).bitcoin).toBe(0);
    });

    it('keeps a closed month tied to its own quotes after the next month starts in Vietnam', async () => {
        expect(getNetWorthDate(new Date('2026-12-31T16:59:59Z'))).toBe('2026-12-31');
        expect(getNetWorthDate(new Date('2026-12-31T17:00:00Z'))).toBe('2027-01-01');
        const december = { month: '2026-12-01', asset: 'bitcoin', price_vnd: 2_000_000_000, closed_at: '2026-12-31T17:12:00Z' };
        const january = { month: '2027-01-01', asset: 'bitcoin', price_vnd: 2_300_000_000 };
        const query = { select: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), range: vi.fn().mockResolvedValue({ data: [december, january] }) };
        const quotes = await loadNetWorthMarketPrices({ from: () => query });
        expect(quotes['2026-12-01'].bitcoin.closedAt).toBe(december.closed_at);
        const snapshot = { bitcoin: 1, cash: 100 };
        expect(getNetWorthTotals(snapshot, quotes['2026-12-01']).netWorth).toBe(2_000_000_100);
        expect(getNetWorthTotals(snapshot, quotes['2027-01-01']).netWorth).toBe(2_300_000_100);
    });

    it('saves the full Binance balance and only rounds the converted VND amount', async () => {
        const { client, rows } = monthlyClient('net_worth_snapshots');
        const coin = { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' };
        const holdings = (quantity) => ({ coinMode: 'quantity', coinHoldings: [{ ...coin, quantity }] });
        const saved = await saveNetWorthSnapshot('user-1', '2026-12', holdings('0,0075650377'), client);
        expect(rows.get('user-1/2026-12-01').coin_holdings[0].quantity).toBe('0.0075650377');
        expect(getNetWorthTotals(saved, { bitcoin: { priceVnd: '1174388100.4514766' } }).netWorth).toBe(8_884_290);
        expect(validateNetWorth(holdings('0.123456789012345678')).coinHoldings[0].quantity).toBe('0.123456789012345678');
        expect(validateNetWorth(holdings(0.1)).coinHoldings[0].quantity).toBe('0.1');
        expect(() => validateNetWorth(holdings('0.1234567890123456789'))).toThrow('18 chữ số thập phân');
    });

    it('keeps manual coin and gold values fixed and values only the quantities in automatic mode', async () => {
        const { client, rows } = monthlyClient('net_worth_snapshots');
        const values = { crypto: '9000', goldValue: '30000', goldChi: '1,5', coinHoldings: [
            { id: 'ethereum', symbol: 'ETH', name: 'Ethereum', quantity: '0,02' },
            { id: 'shiba-inu', symbol: 'SHIB', name: 'Shiba Inu', quantity: '1000000' }
        ] };
        const first = { gold: { priceVnd: 14_000_000 }, 'coin:ethereum': { priceVnd: 37_500_000 }, 'coin:shiba-inu': { priceVnd: '0.082079' } };
        const manual = await saveNetWorthSnapshot('user-1', '2026-11', { ...values, coinMode: 'vnd', goldMode: 'vnd' }, client);
        const tracked = await saveNetWorthSnapshot('user-1', '2026-12', { ...values, coinMode: 'quantity', goldMode: 'quantity' }, client);
        expect(getNetWorthTotals(manual, {}).netWorth).toBe(39_000);
        expect(getNetWorthTotals(manual, first).netWorth).toBe(39_000);
        expect(getNetWorthTotals(tracked, first).netWorth).toBe(21_832_079);
        expect(getNetWorthTotals(tracked, { ...first, gold: { priceVnd: 15_000_000 } }).netWorth).toBe(23_332_079);
        expect(rows.get('user-1/2026-12-01').coin_holdings[0].quantity).toBe('0.02');
        expect(() => validateNetWorth({ coinHoldings: [values.coinHoldings[0], values.coinHoldings[0]] })).toThrow('chỉ được thêm một lần');
    });

    it('saves the selected type and values 610 gold with its own quote', async () => {
        const { client, rows } = monthlyClient('net_worth_snapshots');
        const quantities = { goldMode: 'quantity', goldChi: '1,938' };
        const legacy = await saveNetWorthSnapshot('user-1', '2026-11', quantities, client);
        const selected = await saveNetWorthSnapshot('user-1', '2026-12', { ...quantities, goldType: 'gold:pnj-610' }, client);
        const quotes = { gold: { priceVnd: 13_150_000 }, 'gold:pnj-610': { priceVnd: 7_249_000 } };

        expect(rows.get('user-1/2026-12-01').gold_type).toBe('gold:pnj-610');
        expect(getNetWorthTotals(legacy, quotes).netWorth).toBe(25_484_700);
        expect(getNetWorthTotals(selected, quotes).netWorth).toBe(14_048_562);
        expect(getNetWorthTotals(selected, { gold: quotes.gold }).netWorth).toBeNull();
        expect(getNetWorthTotals({ ...selected, goldMode: 'vnd', goldValue: 10_000 }, {}).netWorth).toBe(10_000);
        expect(() => validateNetWorth({ ...quantities, goldType: 'unlisted' })).toThrow('Loại vàng không hợp lệ');
    });

    it('sums only the selected wallets, preserves month-end cash and excludes disabled fields', async () => {
        const wallets = [{ id: 'atm', initialBalance: 1_000 }, { id: 'cash', initialBalance: 100 }, { id: 'other', initialBalance: 10_000 }];
        const txns = [
            { type: 'transfer', walletId: 'atm', transferTo: 'cash', amount: 100 },
            { type: 'transfer', walletId: 'other', transferTo: 'atm', amount: 200 },
            { type: 'expense', walletId: 'cash', amount: 50 }
        ];
        const { client } = monthlyClient('net_worth_snapshots');
        const saved = await saveNetWorthSnapshot('user-1', '2026-12', {
            cash: '888', cashMode: 'wallets', cashWalletIds: ['atm', 'cash'], emergencyFund: 999, disabledFields: ['emergencyFund']
        }, client);
        const balances = calculateWalletBalances(wallets, txns);
        expect(getLinkedWalletCash(saved, balances, false)).toBe(1_250);
        expect(getNetWorthTotals(saved, {}, getLinkedWalletCash(saved, balances, false)).netWorth).toBe(1_250);
        const closed = { ...saved, cashClosedAt: '2026-12-31T17:00:00Z', linkedCashVnd: 990 };
        expect(getLinkedWalletCash(closed, balances, true)).toBe(990);
        expect(getNetWorthTotals({ ...saved, disabledFields: ['cash', 'emergencyFund'] }, {}, null).netWorth).toBe(0);
        expect(() => validateNetWorth({ cashMode: 'wallets', cashWalletIds: [] })).toThrow('chọn ít nhất một ví');
    });

    it('offers gold, coin modes and category customization on the editor before a quote is available', () => {
        const html = renderToString(createElement(NetWorthEditor, {
            month: '2026-12', today: '2026-12-17', wallets: [], snapshot: { goldMode: 'quantity', coinMode: 'quantity' }
        }));
        expect(html).toContain('Tùy chỉnh danh sách');
        expect(html).toContain('Nhập theo số lượng');
        expect(html).toContain('Chọn coin để thêm');
        expect(html).toContain('Số chỉ vàng');
        expect(html).toContain('Vàng 610 (14.6K)');
        expect(html).toContain('Liên kết ví');
    });

    it('stores the recording date independently of the snapshot month', async () => {
        const { client, rows } = monthlyClient('net_worth_snapshots');
        const november = await saveNetWorthSnapshot('user-1', '2025-11', { cash: 0, recordedOn: '2026-01-07' }, client);
        const december = await saveNetWorthSnapshot('user-1', '2025-12', { note: 'Chốt muộn', recordedOn: '2026-01-07' }, client);
        const legacy = await saveNetWorthSnapshot('user-1', '2026-01', { cash: 100 }, client);

        expect(rows.get('user-1/2025-11-01').recorded_on).toBe('2026-01-07');
        expect(november.recordedOn).toBe('2026-01-07');
        expect(legacy.recordedOn).toBeUndefined();
        expect(filterNetWorthSnapshots([november, december, legacy], 'day', '2026-01-07')).toEqual([november, december]);
        expect(filterNetWorthSnapshots([november, december, legacy], 'year', '2026')).toEqual([legacy]);
        expect(validateNetWorth({ recordedOn: '' }).recordedOn).toBeNull();
        expect(validateNetWorth({ recordedOn: '2024-02-29' }).recordedOn).toBe('2024-02-29');
        expect(() => validateNetWorth({ recordedOn: '2025-02-29' })).toThrow('Ngày ghi nhận');
        expect(() => validateNetWorth({ recordedOn: '9999-01-01' })).toThrow('Ngày ghi nhận');
    });

    it('skips cleared months in the history and comparison, while keeping real zero totals', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 11, 14, 12));
        try {
            const zeroWithBalances = { month: '2026-09-01', cash: 500_000, otherDebt: 500_000 };
            const zeroWithDate = { month: '2026-08-01', cash: 0, recordedOn: '2026-08-31' };
            const cleared = { cash: 0, crypto: '0', installmentDebt: 0, note: '  ', recordedOn: null };
            expect(isEmptyNetWorthSnapshot(cleared)).toBe(true);
            expect(isEmptyNetWorthSnapshot({ ...cleared, note: 'Đã tất toán' })).toBe(false);
            const html = renderToString(createElement(NetWorthPage, {
                isReady: true,
                snapshots: [
                    zeroWithBalances, zeroWithDate,
                    { ...cleared, month: '2026-10-01' }, { ...cleared, month: '2026-11-01' },
                    { month: '2026-12-01', installmentDebt: 12_618_999 }
                ]
            }));
            expect(html.replaceAll('<!-- -->', '')).toContain('so với tháng 09/2026');
            expect(html).toContain('>08/2026</button>');
            expect(html).not.toContain('31/08/2026');
            expect(html).not.toContain('10/2026');
            expect(html).not.toContain('11/2026');
        } finally {
            vi.useRealTimers();
        }
    });

    it('rejects saving a blank form while allowing a dated zero balance', async () => {
        const { client, rows } = monthlyClient('net_worth_snapshots');
        await expect(saveNetWorthSnapshot('user-1', '2026-11', { cash: '', recordedOn: '2025-11-15' }, client)).rejects.toThrow('Hãy nhập số dư');
        await expect(saveNetWorthSnapshot('user-1', '2026-11', { cash: 0 }, client)).rejects.toThrow('Hãy nhập số dư');
        expect(rows.size).toBe(0);
        await saveNetWorthSnapshot('user-1', '2026-11', { cash: '0', recordedOn: '2025-11-15' }, client);
        expect(rows.size).toBe(1);
    });

    it('deletes only the account, month and revision selected by the user', async () => {
        const timestamp = '2026-12-14T09:00:00Z';
        const query = {
            eq: vi.fn().mockReturnThis(),
            select: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValueOnce({ data: { month: '2026-11-01' } })
                .mockResolvedValueOnce({ data: null }).mockResolvedValueOnce({ data: { month: '2026-11-01' } })
        };
        const table = { delete: vi.fn(() => query), select: vi.fn(() => query) };
        const client = { from: vi.fn(() => table) };
        await deleteNetWorthSnapshot('user-1', '2026-11', timestamp, client);
        expect(client.from).toHaveBeenCalledWith('net_worth_snapshots');
        expect(query.eq.mock.calls).toEqual([['user_id', 'user-1'], ['month', '2026-11-01'], ['updated_at', timestamp]]);
        await expect(deleteNetWorthSnapshot('user-1', '2026-11', timestamp, client)).rejects.toThrow('Bản ghi đã được cập nhật');
    });
});
