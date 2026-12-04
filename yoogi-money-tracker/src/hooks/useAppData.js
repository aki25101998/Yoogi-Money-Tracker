import { useState, useEffect } from 'react';
import {
    seedDefaultCategories, ensureRequiredCategories, subscribeCategories, subscribeTransactions,
    subscribeAIMemory, subscribeWallets, subscribePayers, subscribeDebtors, subscribeDebts,
    subscribeRecurringTransactions, subscribeLenders, subscribeUserSettings, subscribeInstallments,
    subscribeAbbreviations, saveVersion, cleanupOldAutoVersions, subscribeBudgetSettings, subscribeBudgetPortfolios
} from '../utils/supabaseHelpers';
import {
    fetchDailyBudgetSettings,
    subscribeDailyBudgetSettings,
    getDefaultDailyBudgetSettings
} from '../services/dailyBudgetService';
import { saveUserAppData, loadUserAppData } from '../services/offlineStorage';

const subscriptions = {
    installments: subscribeInstallments,
    transactions: subscribeTransactions,
    categories: subscribeCategories,
    aiMemories: subscribeAIMemory,
    abbreviations: subscribeAbbreviations,
    wallets: subscribeWallets,
    payers: subscribePayers,
    debtors: subscribeDebtors,
    debts: subscribeDebts,
    recurringTransactions: subscribeRecurringTransactions,
    lenders: subscribeLenders,
    budgetSettings: subscribeBudgetSettings,
    budgetPortfolios: subscribeBudgetPortfolios,
    userSettings: subscribeUserSettings
};

const defaults = {
    ...Object.fromEntries(Object.keys(subscriptions).map(key => [key, []])),
    budgetSettings: { incomeCategoryIds: [] },
    userSettings: { monthStartDay: 1 },
    dailyBudgetSettings: getDefaultDailyBudgetSettings()
};
const initialTables = ['transactions', 'wallets', 'userSettings'];

export const useAppData = (user) => {
    const userId = user?.uid;
    const [session, setSession] = useState(null);
    const current = session?.userId === userId ? session : null;
    const data = current?.data ?? defaults;
    const loadError = Object.values(current?.errors ?? {}).some(Boolean);
    const isDataLoading = Boolean(userId && !loadError && !current?.hasCache
        && !initialTables.every(key => current?.loaded[key]));
    const [isOffline, setIsOffline] = useState(() => typeof navigator !== 'undefined' ? !navigator.onLine : false);

    const setDailyBudgetSettings = (settings) => {
        setSession(prev => prev?.userId === userId
            ? { ...prev, data: { ...prev.data, dailyBudgetSettings: settings } }
            : prev);
    };

    // Track online/offline status
    useEffect(() => {
        const handleOnline = () => setIsOffline(false);
        const handleOffline = () => setIsOffline(true);
        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);
        return () => {
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
        };
    }, []);

    useEffect(() => {
        if (!userId) {
            setSession(null);
            return;
        }

        let active = true;
        let budgetRequest = 0;
        setSession({ userId, data: defaults, loaded: {}, errors: {}, hasCache: false });
        const updateSession = (update) => {
            if (active) setSession(prev => prev?.userId === userId ? update(prev) : prev);
        };

        loadUserAppData(userId).then(cached => {
            if (!cached) return;
            updateSession(prev => {
                const unread = Object.entries(defaults).filter(([key]) => !prev.loaded[key] && cached[key] != null);
                return {
                    ...prev, hasCache: true,
                    data: { ...prev.data, ...Object.fromEntries(unread.map(([key]) => [key, cached[key]])) }
                };
            });
        }).catch(error => console.error('Error loading offline snapshot:', error));

        const onLoadError = ({ detail }) => {
            if (detail.userId !== userId) return;
            updateSession(prev => ({
                ...prev, errors: { ...prev.errors, [detail.table]: true }
            }));
        };
        window.addEventListener('yoogi_data_load_error', onLoadError);

        const setLoaded = (key, value, table) => {
            updateSession(prev => ({
                ...prev,
                data: { ...prev.data, [key]: value },
                loaded: { ...prev.loaded, [key]: true },
                errors: { ...prev.errors, [table]: false }
            }));
        };

        const unsubscribe = Object.entries(subscriptions).map(([key, subscribe]) => {
            const table = ({
                aiMemories: 'ai_memory', recurringTransactions: 'recurring_transactions',
                budgetSettings: 'budget_settings', budgetPortfolios: 'budget_portfolios', userSettings: 'settings'
            })[key] ?? key;
            return subscribe(userId, value => setLoaded(key, value, table));
        });

        const refreshBudget = async (ignoreCache = false) => {
            const request = ++budgetRequest;
            const settings = await fetchDailyBudgetSettings(userId, undefined, {
                ignoreCache,
                isCurrent: () => active && request === budgetRequest
            });
            if (request === budgetRequest) setLoaded('dailyBudgetSettings', settings, 'daily_budget_settings');
        };
        const unsubscribeDailyBudget = subscribeDailyBudgetSettings(userId, (settings) => {
            budgetRequest++;
            setLoaded('dailyBudgetSettings', settings, 'daily_budget_settings');
        });
        refreshBudget();
        const onRestore = (event) => {
            if (event.detail === 'all') refreshBudget(true);
            if (event.detail === 'daily_budget_settings') budgetRequest++;
        };
        window.addEventListener('supabase_mutate', onRestore);

        seedDefaultCategories(userId).then((seeded) => {
            if (active && !seeded) return ensureRequiredCategories(userId);
        }).catch(error => console.error('Error preparing categories:', error));

        return () => {
            active = false;
            unsubscribe.forEach(stop => stop());
            unsubscribeDailyBudget();
            window.removeEventListener('yoogi_data_load_error', onLoadError);
            window.removeEventListener('supabase_mutate', onRestore);
        };
    }, [userId]);

    // Auto Backup & Cleanup
    useEffect(() => {
        if (!userId) return;
        cleanupOldAutoVersions(userId);

        let timeoutId;
        let actionMessages = [];
        const handleMutate = (e) => {
            if (e.detail === 'all') return;
            const action = typeof e.detail === 'string' ? null : e.detail?.action;
            if (action) actionMessages.push(action);

            clearTimeout(timeoutId);
            timeoutId = setTimeout(async () => {
                try {
                    let saveName = 'Tự động lưu';
                    if (actionMessages.length > 0) {
                        const uniqueActions = [...new Set(actionMessages)];
                        saveName = 'Tự động lưu: ' + uniqueActions.join(', ');
                        actionMessages = [];
                    }
                    await saveVersion(userId, saveName);
                    console.log('Auto-saved new version:', saveName);
                } catch (error) {
                    console.error('Failed to auto-save version:', error);
                }
            }, 5000);
        };

        window.addEventListener('supabase_mutate', handleMutate);
        return () => {
            window.removeEventListener('supabase_mutate', handleMutate);
            clearTimeout(timeoutId);
        };
    }, [userId]);

    const hasFullSnapshot = current && Object.keys(defaults).every(key => current.loaded[key]);
    useEffect(() => {
        if (!userId || loadError || !hasFullSnapshot) return;
        const timer = setTimeout(() => saveUserAppData(userId, data), 2000);
        return () => clearTimeout(timer);
    }, [userId, data, loadError, hasFullSnapshot]);

    return { ...data, isDataLoading, loadError, setDailyBudgetSettings, isOffline };
};
