import { supabase } from '../config/supabase';
import { createSubscription, mapToCamelCase, mapToSnakeCase } from './coreService';
import { isMonthKey } from '../utils/dates';
import { validateNetWorth } from '../utils/netWorth';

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

export const saveNetWorthSnapshot = (userId, month, values, client = supabase) =>
    saveMonth(netWorthTable, userId, month, validateNetWorth(values), client);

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
