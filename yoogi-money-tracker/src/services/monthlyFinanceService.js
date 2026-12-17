import { supabase } from '../config/supabase';
import { createSubscription, mapToCamelCase, mapToSnakeCase } from './coreService';
import { isMonthKey } from '../utils/dates';
import { getNetWorthCoinHoldings, isEmptyNetWorthSnapshot, NET_WORTH_FIELDS, validateNetWorth } from '../utils/netWorth';

const budgetTable = 'monthly_daily_budget_settings';
const netWorthTable = 'net_worth_snapshots';

export const subscribeMonthlyDailyBudgets = (userId, callback) =>
    createSubscription(budgetTable, userId, callback, 'month', true, null);

export const subscribeNetWorthSnapshots = (userId, callback) =>
    createSubscription(netWorthTable, userId, callback, 'month', false, null);

const saveMonth = async (table, userId, month, values, client) => {
    if (!userId || !isMonthKey(month)) throw new Error('Tháng ghi nhận không hợp lệ.');
    const { data, error } = await client.from(table).upsert({
        ...mapToSnakeCase(values),
        user_id: userId,
        month: `${month}-01`,
        updated_at: new Date().toISOString()
    }, { onConflict: 'user_id,month' }).select().single();
    if (error) throw error;
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('supabase_mutate', { detail: table }));
    }
    return mapToCamelCase(data);
};

export const saveMonthlyDailyBudget = (userId, month, config, client = supabase) => {
    const limit = Number(config.daily_limit);
    if (!Number.isFinite(limit) || limit <= 0) throw new Error('Hạn mức mỗi ngày phải lớn hơn 0.');
    return saveMonth(budgetTable, userId, month, {
        enabled: config.enabled,
        daily_limit: limit,
        category_ids: config.category_ids,
        wallet_ids: config.wallet_ids
    }, client);
};

export const saveNetWorthSnapshot = async (userId, month, values, client = supabase) => {
    if (!userId || !isMonthKey(month)) throw new Error('Tháng ghi nhận không hợp lệ.');
    const parsed = validateNetWorth(values);
    const hasAmount = NET_WORTH_FIELDS.some(({ key }) => String(values[key] ?? '').trim() !== '');
    const hasHolding = parsed.goldChi > 0 || getNetWorthCoinHoldings(parsed).some(({ quantity }) => Number(quantity) > 0);
    const hasSettings = parsed.disabledFields?.length || (parsed.cashMode === 'wallets' && parsed.cashWalletIds?.length);
    if (isEmptyNetWorthSnapshot(parsed) || (!hasAmount && !hasHolding && !hasSettings && !parsed.note)) {
        throw new Error('Hãy nhập số dư, số lượng tài sản hoặc ghi chú cho tháng này. Để ghi nhận số dư 0 ₫, hãy nhập 0 và chọn ngày ghi nhận.');
    }
    try {
        return await saveMonth(netWorthTable, userId, month, parsed, client);
    } catch (error) {
        if (error?.code === 'PGRST204') throw new Error('Cần cập nhật cơ sở dữ liệu Supabase để lưu tùy chọn này.');
        if (error?.code === 'P0001' && error.message === 'wallet_link_month_ended') {
            throw new Error('Tháng đã kết thúc. Hãy mở tháng hiện tại để thay đổi ví liên kết.');
        }
        throw error;
    }
};

export const loadNetWorthMarketPrices = async (client = supabase) => {
    const months = {};
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await client.from('net_worth_market_prices')
            .select('month,asset,price_vnd::text,quoted_at,closed_at')
            .order('month').order('asset').range(offset, offset + pageSize - 1);
        if (error) throw error;
        for (const price of mapToCamelCase(data)) {
            (months[price.month] ??= {})[price.asset] = price;
        }
        if (data.length < pageSize) return months;
    }
};

export const deleteNetWorthSnapshot = async (userId, month, updatedAt, client = supabase) => {
    if (!userId || !isMonthKey(month) || !updatedAt) throw new Error('Hãy mở lại bản ghi tháng trước khi xóa.');
    const monthDate = `${month}-01`;
    const { data, error } = await client.from(netWorthTable).delete()
        .eq('user_id', userId).eq('month', monthDate).eq('updated_at', updatedAt)
        .select('month').maybeSingle();
    if (error) throw error;
    if (!data) {
        const { data: current, error: readError } = await client.from(netWorthTable).select('month')
            .eq('user_id', userId).eq('month', monthDate).maybeSingle();
        if (readError) throw readError;
        if (current) throw new Error('Bản ghi đã được cập nhật. Hãy mở lại tháng này để xem dữ liệu mới trước khi xóa.');
        return;
    }
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('supabase_mutate', { detail: netWorthTable }));
    }
};

const getDraftKey = (userId) => `yoogi_monthly_budget_drafts_${userId}`;

export const loadMonthlyBudgetDrafts = (userId) => {
    try {
        return JSON.parse(window.localStorage.getItem(getDraftKey(userId))) || {};
    } catch {
        return {};
    }
};

export const setMonthlyBudgetDraft = (userId, month, config) => {
    const drafts = loadMonthlyBudgetDrafts(userId);
    if (config) drafts[month] = config;
    else delete drafts[month];
    window.localStorage.setItem(getDraftKey(userId), JSON.stringify(drafts));
    return drafts;
};

export const getMonthlyBudgetConfig = (rows, month, fallback) => {
    const row = rows.find(item => item.month === `${month}-01`);
    if (!row) return fallback;
    return {
        enabled: row.enabled,
        daily_limit: Number(row.dailyLimit),
        category_ids: row.categoryIds,
        wallet_ids: row.walletIds
    };
};
