import { useEffect, useState } from 'react';
import { loadNetWorthMarketPrices } from '../services/monthlyFinanceService';
import { getCacheItem, setCacheItem } from '../services/offlineStorage';
import { getNetWorthDate } from '../utils/netWorth';
import { previewNetWorthCoinPrices, previewNetWorthGoldPrice } from '../services/netWorthQuotes';

export function useNetWorthMarket(userId, isOffline) {
    const [prices, setPrices] = useState(null);
    const [today, setToday] = useState(getNetWorthDate);

    useEffect(() => {
        if (!userId) return;
        const cacheKey = `net_worth_market_prices_${userId}`;
        let active = true;
        let loading = false;
        const refresh = async () => {
            if (document.visibilityState === 'hidden') return;
            setToday(getNetWorthDate());
            if (isOffline || loading) return;
            loading = true;
            try {
                const latest = await loadNetWorthMarketPrices();
                if (active) {
                    setPrices(latest);
                    void setCacheItem(cacheKey, latest);
                }
            } catch {
                // Keep the last quotes available during a temporary network or provider failure.
            } finally {
                loading = false;
            }
        };

        void getCacheItem(cacheKey).then(cached => {
            if (!active) return;
            if (cached) setPrices(current => current ?? cached);
            void refresh();
        });
        const poll = setInterval(refresh, 60_000);
        document.addEventListener('visibilitychange', refresh);
        return () => {
            active = false;
            clearInterval(poll);
            document.removeEventListener('visibilitychange', refresh);
        };
    }, [userId, isOffline]);

    return { prices, today };
}

export function useNetWorthQuotePreview(month, coinIds, goldAsset, onPreview) {
    const ids = coinIds.join(',');
    useEffect(() => {
        if (!month || (!ids && !goldAsset)) return;
        let request;
        const refresh = async () => {
            request?.abort();
            const current = new AbortController();
            request = current;
            const tasks = [];
            if (ids) tasks.push(previewNetWorthCoinPrices(ids.split(','), current.signal));
            if (goldAsset) tasks.push(previewNetWorthGoldPrice(goldAsset, current.signal));
            const results = await Promise.allSettled(tasks);
            if (current.signal.aborted) return;
            const quotes = Object.assign({}, ...results.filter(result => result.status === 'fulfilled').map(result => result.value));
            onPreview(month, quotes);
        };
        void refresh();
        const interval = setInterval(refresh, 300_000);
        return () => {
            request?.abort();
            clearInterval(interval);
        };
    }, [month, ids, goldAsset, onPreview]);
}
