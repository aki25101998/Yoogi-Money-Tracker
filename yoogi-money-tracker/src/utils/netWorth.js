import { isDateKey } from './dates';

export const NET_WORTH_FIELDS = [
    { key: 'cash', label: 'Tiền mặt và số dư ngân hàng', hint: 'Phần tiền ngoài quỹ khẩn cấp và các khoản đầu tư.' },
    { key: 'emergencyFund', label: 'Quỹ khẩn cấp', hint: 'Số tiền đang để riêng cho tình huống khẩn cấp.' },
    { key: 'crypto', label: 'Đầu tư coin (nhập tay)', hint: 'Giá trị coin tính bằng VNĐ, ngoài số BTC đã nhập ở mục định giá tự động.' },
    { key: 'otherAssets', label: 'Tài sản khác', hint: 'Tiền gửi và các khoản khác, ngoài số vàng đã nhập ở mục định giá tự động.' },
    { key: 'installmentDebt', label: 'Dư nợ trả góp', hint: 'Tổng số tiền còn phải trả của các khoản trả góp của bạn.' },
    { key: 'otherDebt', label: 'Nợ khác', hint: 'Dư nợ thẻ tín dụng và các khoản vay ngoài phần trả góp.' }
];

const MAX_AMOUNT = 999_999_999_999_999;
const MAX_QUANTITY = 100_000;
const vietnamDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short' });

export const NET_WORTH_MARKET_ASSETS = [
    { key: 'goldChi', asset: 'gold', label: 'Vàng miếng SJC', unit: 'chỉ', decimals: 4, source: 'iGold', url: 'https://igoldvn.com/' },
    { key: 'bitcoin', asset: 'bitcoin', label: 'Bitcoin', unit: 'BTC', decimals: 8, source: 'CoinGecko', url: 'https://www.coingecko.com/vi/ty_gia/bitcoin/vnd' }
];

export const getNetWorthDate = (date = new Date()) => vietnamDate.format(date);

const parseQuantity = (value, decimals) => {
    const raw = typeof value === 'number' ? String(value.toFixed(decimals)) : String(value ?? '').trim().replace(',', '.');
    if (raw === '') return 0;
    if (!/^\d+(\.\d+)?$/.test(raw) || raw.split('.')[1]?.length > decimals) return NaN;
    const quantity = Number(raw);
    if (quantity > MAX_QUANTITY || (typeof value === 'number' && quantity !== value)) return NaN;
    return quantity;
};

export const getNetWorthMarketValue = (value, decimals, quote) => {
    const quantity = parseQuantity(value, decimals);
    if (quantity === 0) return 0;
    if (!Number.isFinite(quantity) || !quote) return null;
    const scale = 10 ** decimals;
    const scaledQuantity = BigInt(Math.round(quantity * scale));
    return Number((scaledQuantity * BigInt(quote.priceVnd) + BigInt(scale / 2)) / BigInt(scale));
};

export const isEmptyNetWorthSnapshot = (values) =>
    !values.recordedOn && !values.note?.trim()
    && NET_WORTH_FIELDS.every(({ key }) => Number(values[key] ?? 0) === 0)
    && NET_WORTH_MARKET_ASSETS.every(({ key, decimals }) => parseQuantity(values[key], decimals) === 0);

export const filterNetWorthSnapshots = (snapshots, mode, value) => {
    if (mode === 'day') return snapshots.filter(({ recordedOn }) => recordedOn === value);
    if (mode === 'year') return snapshots.filter(({ month }) => month.slice(0, 4) === value);
    return snapshots;
};

export const getNetWorthTotals = (values, quotes) => {
    const { cash, emergencyFund, crypto, otherAssets, installmentDebt, otherDebt } = values;
    const marketValues = NET_WORTH_MARKET_ASSETS.map(({ key, asset, decimals }) =>
        getNetWorthMarketValue(values[key], decimals, quotes?.[asset]));
    const debt = Number(installmentDebt || 0) + Number(otherDebt || 0);
    if (marketValues.includes(null)) return { assets: null, debt, netWorth: null };
    const assets = Number(cash || 0) + Number(emergencyFund || 0) + Number(crypto || 0) + Number(otherAssets || 0)
        + marketValues.reduce((sum, value) => sum + value, 0);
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
    const note = values.note?.trim() || null;
    const quantities = {};
    for (const { key, label, unit, decimals } of NET_WORTH_MARKET_ASSETS) {
        if (values[key] === undefined || values[key] === null) continue;
        const quantity = parseQuantity(values[key], decimals);
        if (!Number.isFinite(quantity)) {
            throw new Error(`${label} cần từ 0 đến 100.000 ${unit}, tối đa ${decimals} chữ số thập phân.`);
        }
        quantities[key] = quantity;
    }
    if (note?.length > 2000) throw new Error('Ghi chú tối đa 2.000 ký tự.');
    const { recordedOn } = values;
    if (recordedOn && (!isDateKey(recordedOn) || recordedOn > getNetWorthDate())) {
        throw new Error('Ngày ghi nhận phải là một ngày hợp lệ và không được sau hôm nay.');
    }
    return recordedOn === undefined ? { ...amounts, ...quantities, note } : { ...amounts, ...quantities, note, recordedOn: recordedOn || null };
};
