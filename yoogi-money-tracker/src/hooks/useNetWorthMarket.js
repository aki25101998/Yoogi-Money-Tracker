import { useEffect, useState } from 'react';
import { loadNetWorthMarketPrices } from '../services/monthlyFinanceService';
import { getCacheItem, setCacheItem } from '../services/offlineStorage';
import { getNetWorthDate } from '../utils/netWorth';

const cacheKey = 'net_worth_market_prices';

export function useNetWorthMarket(isOffline) {
    const [prices, setPrices] = useState(null);
    const [today, setToday] = useState(getNetWorthDate);

    useEffect(() => {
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
    }, [isOffline]);

    return { prices, today };
}
