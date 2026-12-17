import { COIN_ID_PATTERN, netWorthCoinAsset } from '../utils/netWorth';

const coinGecko = 'https://api.coingecko.com/api/v3';

async function readQuoteJson(url, signal) {
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error('Chưa lấy được dữ liệu giá.');
    return response.json();
}

export async function searchNetWorthCoins(query, signal) {
    const data = await readQuoteJson(coinGecko + '/search?query=' + encodeURIComponent(query), signal);
    return data.coins.filter(({ id }) => COIN_ID_PATTERN.test(id)).slice(0, 30)
        .map(({ id, name, symbol, thumb }) => ({
            id,
            name,
            symbol: symbol.toUpperCase(),
            logo: thumb?.startsWith('https://coin-images.coingecko.com/') ? thumb : null
        }));
}

export async function previewNetWorthCoinPrices(ids, signal) {
    const params = new URLSearchParams({ ids: ids.join(','), vs_currencies: 'vnd', include_last_updated_at: 'true', precision: 'full' });
    const data = await readQuoteJson(coinGecko + '/simple/price?' + params, signal);
    const quotes = {};
    for (const id of ids) {
        const price = data[id];
        if (price?.vnd > 0 && price.last_updated_at > 0) {
            quotes[netWorthCoinAsset(id)] = { priceVnd: price.vnd, quotedAt: new Date(price.last_updated_at * 1000).toISOString() };
        }
    }
    return quotes;
}

export async function previewNetWorthGoldPrice(signal) {
    const data = await readQuoteJson('https://api.igoldvn.com/api/v1/public/prices/latest?products=sjc-gold-bar-1l-hcm', signal);
    const price = data.data?.prices?.[0];
    if (!(price?.buy > 0) || !Number.isFinite(Date.parse(price.publishedAt))) return {};
    return { gold: { priceVnd: price.buy / 10, quotedAt: price.publishedAt } };
}
