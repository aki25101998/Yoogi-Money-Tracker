import { isDateKey } from './dates';

export const NET_WORTH_FIELDS = [
    { key: 'cash', label: 'Tiền mặt và ATM' },
    { key: 'emergencyFund', label: 'Quỹ khẩn cấp', hint: 'Số tiền đang để riêng cho tình huống khẩn cấp.' },
    { key: 'crypto', label: 'Coin' },
    { key: 'goldValue', label: 'Vàng' },
    { key: 'otherAssets', label: 'Tài sản khác', hint: 'Tiền gửi, khoản phải thu và các tài sản khác.' },
    { key: 'installmentDebt', label: 'Dư nợ trả góp', hint: 'Tổng số tiền còn phải trả của các khoản trả góp của bạn.' },
    { key: 'otherDebt', label: 'Nợ khác', hint: 'Dư nợ thẻ tín dụng và các khoản vay ngoài phần trả góp.' }
];

const MAX_AMOUNT = 999_999_999_999_999;
const MAX_QUANTITY = 100_000;
const QUOTE_DECIMALS = 18;
const quoteDecimal = new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits: QUOTE_DECIMALS });
const COIN_INTEGER_DIGITS = 15;
export const COIN_QUANTITY_DECIMALS = 18;
const coinQuantityPattern = new RegExp(`^\\d{1,${COIN_INTEGER_DIGITS}}(\\.\\d{1,${COIN_QUANTITY_DECIMALS}})?$`);
const coinQuantityDecimal = new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits: COIN_QUANTITY_DECIMALS });
export const MAX_NET_WORTH_COINS = 30;
export const COIN_ID_PATTERN = /^[a-z0-9_-]{1,128}$/;
const vietnamDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short' });

export const NET_WORTH_GOLD_TYPES = [
    { id: 'gold', label: 'Vàng miếng SJC', source: 'iGold', url: 'https://igoldvn.com/', buyLabel: 'Giá mua vào SJC tại TP.HCM' },
    ...[
        ['ring', 'Nhẫn Trơn PNJ 999.9'],
        ['9999', 'Vàng nữ trang 999.9'],
        ['916', 'Vàng 916 (22K)'],
        ['750', 'Vàng 750 (18K)'],
        ['680', 'Vàng 680 (16.3K)'],
        ['650', 'Vàng 650 (15.6K)'],
        ['610', 'Vàng 610 (14.6K)'],
        ['585', 'Vàng 585 (14K)'],
        ['416', 'Vàng 416 (10K)'],
    ].map(([type, label]) => ({
        id: `gold:pnj-${type}`, label, source: 'PNJ', url: 'https://giavang.pnj.com.vn/', buyLabel: 'Giá mua vào PNJ'
    }))
];

export const getNetWorthGoldType = id => NET_WORTH_GOLD_TYPES.find(type => type.id === id) ?? NET_WORTH_GOLD_TYPES[0];

const LEGACY_MARKET_ASSETS = [
    { key: 'goldChi', label: 'Số chỉ vàng', unit: 'chỉ', decimals: 4 },
    { key: 'bitcoin', asset: 'bitcoin', label: 'Bitcoin', unit: 'BTC', decimals: 8, source: 'CoinGecko', url: 'https://www.coingecko.com/vi/ty_gia/bitcoin/vnd' }
];

export const getNetWorthDate = (date = new Date()) => vietnamDate.format(date);
export const netWorthCoinAsset = (id) => id === 'bitcoin' ? 'bitcoin' : `coin:${id}`;
export const hasNetWorthField = (values, key) => !values.disabledFields?.includes(key);

export const getNetWorthCoinHoldings = (values) => values.coinHoldings ?? (Number(values.bitcoin) > 0
    ? [{ id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin', quantity: values.bitcoin }] : []);

export const getNetWorthModes = (values) => ({
    cash: values.cashMode ?? 'vnd',
    crypto: values.coinMode ?? (getNetWorthCoinHoldings(values).length ? 'quantity' : 'vnd'),
    goldValue: values.goldMode ?? (Number(values.goldChi) > 0 ? 'quantity' : 'vnd')
});

export const getLinkedWalletCash = (values, walletBalances, isPastMonth) => {
    if (!values.cashWalletIds?.length) return 0;
    if (isPastMonth) return values.cashClosedAt ? Number(values.linkedCashVnd) : null;
    if (!walletBalances) return null;
    const selected = new Set(values.cashWalletIds);
    const amount = walletBalances.reduce((total, wallet) => total + (selected.has(wallet.id) ? wallet.balance : 0), 0);
    return Math.sign(amount) * Math.round(Math.abs(amount));
};

const parseQuantity = (value, decimals) => {
    const raw = typeof value === 'number' ? String(value.toFixed(decimals)) : String(value ?? '').trim().replace(',', '.');
    if (raw === '') return 0;
    if (!/^\d+(\.\d+)?$/.test(raw) || raw.split('.')[1]?.length > decimals) return NaN;
    const quantity = Number(raw);
    if (quantity > MAX_QUANTITY || (typeof value === 'number' && quantity !== value)) return NaN;
    return quantity;
};

const normalizeCoinQuantity = (value) => {
    const raw = typeof value === 'number' ? coinQuantityDecimal.format(value) : String(value ?? '').trim().replace(',', '.');
    if (raw === '') return '0';
    if (!coinQuantityPattern.test(raw)) return null;
    return raw.replace(/^0+(?=\d)/, '');
};

const toUnits = (value, decimals) => {
    const [integer, fraction = ''] = value.split('.');
    return BigInt(integer + fraction.padEnd(decimals, '0'));
};

export const getNetWorthMarketValue = (value, decimals, quote) => {
    const quantity = decimals === COIN_QUANTITY_DECIMALS ? normalizeCoinQuantity(value) : parseQuantity(value, decimals);
    if (quantity === null || Number.isNaN(quantity)) return null;
    if (Number(quantity) === 0) return 0;
    if (!quote) return null;
    const price = typeof quote.priceVnd === 'number' ? quoteDecimal.format(quote.priceVnd) : String(quote.priceVnd);
    if (!/^\d+(\.\d{1,18})?$/.test(price)) return null;
    const units = toUnits(typeof quantity === 'number' ? quantity.toFixed(decimals) : quantity, decimals);
    const scale = 10n ** BigInt(decimals + QUOTE_DECIMALS);
    const total = Number((units * toUnits(price, QUOTE_DECIMALS) + scale / 2n) / scale);
    return Number.isSafeInteger(total) ? total : null;
};

export const isEmptyNetWorthSnapshot = (values) =>
    !values.recordedOn && !values.note?.trim()
    && !values.disabledFields?.length && !(values.cashMode === 'wallets' && values.cashWalletIds?.length)
    && NET_WORTH_FIELDS.every(({ key }) => Number(values[key] ?? 0) === 0)
    && LEGACY_MARKET_ASSETS.every(({ key, decimals }) => parseQuantity(values[key], decimals) === 0)
    && getNetWorthCoinHoldings(values).every(({ quantity }) => /^0(?:\.0+)?$/.test(normalizeCoinQuantity(quantity) ?? ''));

export const filterNetWorthSnapshots = (snapshots, mode, value) => {
    if (mode === 'day') return snapshots.filter(({ recordedOn }) => recordedOn === value);
    if (mode === 'year') return snapshots.filter(({ month }) => month.slice(0, 4) === value);
    return snapshots;
};

export const getNetWorthAmounts = (values, quotes, linkedCash) => {
    const amounts = Object.fromEntries(NET_WORTH_FIELDS.filter(({ key }) => hasNetWorthField(values, key))
        .map(({ key }) => [key, Number(values[key] || 0)]));
    const modes = getNetWorthModes(values);
    if ('cash' in amounts && modes.cash === 'wallets') amounts.cash = linkedCash ?? null;
    if ('goldValue' in amounts && modes.goldValue === 'quantity') {
        amounts.goldValue = getNetWorthMarketValue(values.goldChi, 4, quotes?.[getNetWorthGoldType(values.goldType).id]);
    }
    if ('crypto' in amounts && modes.crypto === 'quantity') {
        const coinAmounts = getNetWorthCoinHoldings(values).map(({ id, quantity }) =>
            getNetWorthMarketValue(quantity, COIN_QUANTITY_DECIMALS, quotes?.[netWorthCoinAsset(id)]));
        const manualLegacyAmount = values.coinMode == null ? amounts.crypto : 0;
        amounts.crypto = coinAmounts.includes(null) ? null : coinAmounts.reduce((sum, amount) => sum + amount, manualLegacyAmount);
    }
    return amounts;
};

export const getNetWorthTotals = (values, quotes, linkedCash) => {
    const { installmentDebt = 0, otherDebt = 0, ...assetsByField } = getNetWorthAmounts(values, quotes, linkedCash);
    const debt = installmentDebt + otherDebt;
    const assetAmounts = Object.values(assetsByField);
    const assets = assetAmounts.reduce((sum, value) => sum + value, 0);
    if (assetAmounts.includes(null) || !Number.isSafeInteger(assets) || !Number.isSafeInteger(assets - debt)) {
        return { assets: null, debt, netWorth: null };
    }
    return { assets, debt, netWorth: assets - debt };
};

export const validateNetWorth = (values) => {
    const amounts = Object.fromEntries(NET_WORTH_FIELDS.map(({ key, label }) => {
        const raw = String(values[key] ?? '').trim();
        const amount = Number(raw);
        if (!/^\d*$/.test(raw) || !Number.isSafeInteger(amount) || amount > MAX_AMOUNT) {
            throw new Error(`${label} cần là số nguyên VNĐ từ 0 đến 999.999.999.999.999.`);
        }
        return [key, amount];
    }));
    if (values.goldValue == null) delete amounts.goldValue;
    const note = values.note?.trim() || null;
    const quantities = {};
    for (const { key, label, unit, decimals } of LEGACY_MARKET_ASSETS) {
        if (values[key] === undefined || values[key] === null) continue;
        const quantity = parseQuantity(values[key], decimals);
        if (!Number.isFinite(quantity)) {
            throw new Error(`${label} cần từ 0 đến 100.000 ${unit}, tối đa ${decimals} chữ số thập phân.`);
        }
        quantities[key] = quantity;
    }
    if (values.coinHoldings != null) {
        if (!Array.isArray(values.coinHoldings) || values.coinHoldings.length > MAX_NET_WORTH_COINS) {
            throw new Error(`Bạn có thể thêm tối đa ${MAX_NET_WORTH_COINS} đồng coin.`);
        }
        const ids = new Set();
        quantities.coinHoldings = values.coinHoldings.map(({ id, name, symbol, quantity }) => {
            if (!COIN_ID_PATTERN.test(id ?? '') || ids.has(id)) throw new Error('Mỗi đồng coin chỉ được thêm một lần.');
            const amount = normalizeCoinQuantity(quantity);
            if (amount === null) {
                throw new Error(`Số lượng ${symbol || id} cần tối đa ${COIN_INTEGER_DIGITS} chữ số nguyên và ${COIN_QUANTITY_DECIMALS} chữ số thập phân.`);
            }
            ids.add(id);
            return { id, name: String(name || id).slice(0, 200), symbol: String(symbol || id).slice(0, 50), quantity: amount };
        });
    }
    if (values.disabledFields != null) {
        quantities.disabledFields = NET_WORTH_FIELDS.map(({ key }) => key).filter(key => values.disabledFields.includes(key));
    }
    if (values.goldType != null) {
        if (!NET_WORTH_GOLD_TYPES.some(({ id }) => id === values.goldType)) throw new Error('Loại vàng không hợp lệ.');
        quantities.goldType = values.goldType;
    }
    for (const [key, option] of [['coinMode', 'quantity'], ['goldMode', 'quantity'], ['cashMode', 'wallets']]) {
        if (values[key] == null) continue;
        if (values[key] !== 'vnd' && values[key] !== option) throw new Error('Cách nhập tài sản không hợp lệ.');
        quantities[key] = values[key];
    }
    if (values.cashWalletIds != null) {
        quantities.cashWalletIds = [...new Set(values.cashWalletIds.filter(id => typeof id === 'string' && id.length > 0))];
    }
    if (values.cashMode === 'wallets' && hasNetWorthField(values, 'cash') && !quantities.cashWalletIds?.length) {
        throw new Error('Hãy chọn ít nhất một ví cho Tiền mặt và ATM.');
    }
    if (note?.length > 2000) throw new Error('Ghi chú tối đa 2.000 ký tự.');
    const { recordedOn } = values;
    if (recordedOn && (!isDateKey(recordedOn) || recordedOn > getNetWorthDate())) {
        throw new Error('Ngày ghi nhận phải là một ngày hợp lệ và không được sau hôm nay.');
    }
    return recordedOn === undefined ? { ...amounts, ...quantities, note } : { ...amounts, ...quantities, note, recordedOn: recordedOn || null };
};
