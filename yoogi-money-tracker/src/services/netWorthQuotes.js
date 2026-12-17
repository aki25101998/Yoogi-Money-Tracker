import { COIN_ID_PATTERN, getNetWorthGoldType, netWorthCoinAsset } from '../utils/netWorth';

const coinGecko = 'https://api.coingecko.com/api/v3';
const coinImageOrigin = 'https://coin-images.coingecko.com/';
const coinLogo = url => typeof url === 'string' && url.startsWith(coinImageOrigin) ? url : null;

export const popularNetWorthCoins = [
    ['bitcoin', 'BTC', 'Bitcoin', '1/thumb/bitcoin.png'],
    ['ethereum', 'ETH', 'Ethereum', '279/thumb/ethereum.png'],
    ['tether', 'USDT', 'Tether', '325/thumb/Tether.png'],
    ['binancecoin', 'BNB', 'BNB', '825/thumb/bnb-icon2_2x.png'],
    ['ripple', 'XRP', 'XRP', '44/thumb/xrp-symbol-white-128.png'],
    ['solana', 'SOL', 'Solana', '4128/thumb/solana.png'],
    ['usd-coin', 'USDC', 'USDC', '6319/thumb/USDC.png'],
    ['dogecoin', 'DOGE', 'Dogecoin', '5/thumb/dogecoin.png'],
    ['cardano', 'ADA', 'Cardano', '975/thumb/cardano.png']
].map(([id, symbol, name, path]) => ({ id, symbol, name, logo: `${coinImageOrigin}coins/images/${path}` }));

export const popularNetWorthCoinLogos = new Map(popularNetWorthCoins.map(({ id, logo }) => [id, logo]));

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
            logo: coinLogo(thumb)
        }));
}

export async function loadNetWorthCoinLogos(ids, signal) {
    const params = new URLSearchParams({ ids: ids.join(','), vs_currency: 'usd', per_page: String(ids.length) });
    const coins = await readQuoteJson(coinGecko + '/coins/markets?' + params, signal);
    const logos = new Map(coins.map(({ id, image }) => [id, coinLogo(image)]));
    return new Map(ids.map(id => [id, logos.get(id) ?? null]));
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

export async function previewNetWorthGoldPrice(asset, signal) {
    if (asset !== 'gold') {
        const type = getNetWorthGoldType(asset);
        const data = await readQuoteJson('https://edge-cf-api.pnj.io/ecom-frontend/v3/get-gold-price', signal);
        const jewelry = data.locations?.find(location => location.name === 'Giá vàng nữ trang');
        const quote = jewelry?.gold_type?.find(item => item.name === type.label);
        if (!/^\d{1,3}\.\d{3}$/.test(quote?.gia_mua ?? '')) return {};
        const time = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}:\d{2}:\d{2})$/.exec(quote.updated_at ?? '');
        if (!time) return {};
        const [, day, month, year, hour] = time;
        const quotedAt = new Date(`${year}-${month}-${day}T${hour}+07:00`);
        const priceVnd = Number(quote.gia_mua.replace('.', '')) * 100;
        if (!(priceVnd > 0) || !Number.isFinite(quotedAt.getTime())) return {};
        return { [asset]: { priceVnd, quotedAt: quotedAt.toISOString() } };
    }

    const data = await readQuoteJson('https://api.igoldvn.com/api/v1/public/prices/latest?products=sjc-gold-bar-1l-hcm', signal);
    const price = data.data?.prices?.[0];
    if (!(price?.buy > 0) || !Number.isFinite(Date.parse(price.publishedAt))) return {};
    return { gold: { priceVnd: price.buy / 10, quotedAt: price.publishedAt } };
}
