export const NET_WORTH_FIELDS = [
    { key: 'cash', label: 'Tiền mặt và số dư ngân hàng', hint: 'Phần tiền ngoài quỹ khẩn cấp và các khoản đầu tư.' },
    { key: 'emergencyFund', label: 'Quỹ khẩn cấp', hint: 'Số tiền đang để riêng cho tình huống khẩn cấp.' },
    { key: 'crypto', label: 'Đầu tư coin', hint: 'Tổng giá trị theo giá thị trường quy đổi sang VNĐ tại thời điểm ghi nhận.' },
    { key: 'otherAssets', label: 'Tài sản khác', hint: 'Tiền gửi, đầu tư khác hoặc khoản phải thu có thể thu hồi.' },
    { key: 'installmentDebt', label: 'Dư nợ trả góp', hint: 'Tổng số tiền còn phải trả của các khoản trả góp của bạn.' },
    { key: 'otherDebt', label: 'Nợ khác', hint: 'Dư nợ thẻ tín dụng và các khoản vay ngoài phần trả góp.' }
];

const MAX_AMOUNT = 999_999_999_999_999;

export const getNetWorthTotals = ({ cash, emergencyFund, crypto, otherAssets, installmentDebt, otherDebt }) => {
    const assets = Number(cash || 0) + Number(emergencyFund || 0) + Number(crypto || 0) + Number(otherAssets || 0);
    const debt = Number(installmentDebt || 0) + Number(otherDebt || 0);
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
    if (note?.length > 2000) throw new Error('Ghi chú tối đa 2.000 ký tự.');
    return { ...amounts, note };
};
