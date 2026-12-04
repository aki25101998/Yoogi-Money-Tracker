import { supabase } from '../config/supabase';
import { mapToCamelCase, mapToSnakeCase, createSubscription } from './coreService';

const notifyTransactionChange = (action, relatedTables = []) => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent('supabase_mutate', { detail: { table: 'transactions', action } }));
    relatedTables.forEach(table => window.dispatchEvent(new CustomEvent('supabase_mutate', { detail: table })));
};

const validateTransfer = ({ type, walletId, transferTo, amount }) => {
    if (type === 'transfer' && (!walletId || !transferTo || walletId === transferTo
        || !Number.isFinite(Number(amount)) || Number(amount) <= 0)) {
        throw new Error('Chọn hai ví khác nhau và nhập số tiền lớn hơn 0.');
    }
};

const validateAmount = (amount) => {
    if (amount == null || amount === '' || !Number.isFinite(Number(amount)) || Number(amount) < 0) {
        throw new Error('Số tiền giao dịch phải là số hữu hạn và không được âm.');
    }
};

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

// TRANSACTIONS
// ============================================================
export const subscribeTransactions = (userId, callback) => createSubscription('transactions', userId, (data) => {
    callback(data.map(t => {
        let time = t.time;
        if (!time) {
            if (t.date && t.date.includes('T')) {
                const d = new Date(t.date);
                const isUtcMidnight = (d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0);
                if (!isUtcMidnight) {
                    time = d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false });
                }
            }
            if (!time && (t.createdAt || t.created_at)) {
                time = new Date(t.createdAt || t.created_at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false });
            }
        }
        return {
            ...t,
            time,
            description: t.note || t.description || '',
        };
    }));
}, 'date', false);

// ==========================================
// @AI-WARNING: CRITICAL CORE LOGIC
// DO NOT MODIFY THIS FUNCTION WITHOUT EXPLICIT PERMISSION FROM USER.
// HÀM NÀY XỬ LÝ LƯU GIAO DỊCH LÊN DATABASE VÀ KIỂM SOÁT THÊM/SỬA KỲ HẠN, CÔNG NỢ.
// ĐẢM BẢO LUÔN CÓ dispatchEvent('supabase_mutate') SAU KHI THÀNH CÔNG.
// ==========================================
export const addTransaction = async (userId, data) => {
    validateTransfer(data);
    validateAmount(data.amount);
    const toSave = { ...data };
    if (toSave.description !== undefined) {
        toSave.note = toSave.description;
        delete toSave.description;
    }
    if (toSave.date && !toSave.date.includes('T')) {
        try {
            const d = new Date();
            const [year, month, day] = toSave.date.split('-');
            const timeStr = data.time || `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
            const [hours, minutes] = timeStr.split(':');
            d.setFullYear(parseInt(year), parseInt(month) - 1, parseInt(day));
            d.setHours(parseInt(hours), parseInt(minutes), 0, 0);
            toSave.date = d.toISOString();
        } catch (e) {
            console.error('Error combining date and time in addTransaction', e);
        }
    } else if (!toSave.date) {
        toSave.date = new Date().toISOString();
    }
    delete toSave.time;
    delete toSave.personName;
    if (toSave.categoryId === '') toSave.categoryId = null;
    if (toSave.subcategoryId === '') toSave.subcategoryId = null;
    if (toSave.walletId === '') toSave.walletId = null;
    const payload = mapToSnakeCase({ ...toSave, user_id: userId });
    const isInstallmentPayment = payload.installment_id && payload.payment_month
        && ['installment_repaid', 'loan_repaid'].includes(payload.type);
    const { data: result, error } = isInstallmentPayment
        ? await supabase.rpc('create_installment_payment_atomic', {
            p_user_id: userId, p_transaction: payload, p_time_zone: timeZone()
        })
        : await supabase.from('transactions').insert([payload]).select().single();
    if (error) throw error;
    notifyTransactionChange(('Thêm giao dịch ' + (toSave.note || '')).trim(), isInstallmentPayment ? ['installments'] : []);
    return mapToCamelCase(result);
};
export const updateTransaction = async (userId, id, updates) => {
    validateTransfer(updates);
    if (updates.amount !== undefined) validateAmount(updates.amount);
    const toSave = { ...updates };
    if (toSave.description !== undefined) {
        toSave.note = toSave.description;
        delete toSave.description;
    }
    if (toSave.date && !toSave.date.includes('T') && updates.time) {
        try {
            const d = new Date();
            const [year, month, day] = toSave.date.split('-');
            const [hours, minutes] = updates.time.split(':');
            d.setFullYear(parseInt(year), parseInt(month) - 1, parseInt(day));
            d.setHours(parseInt(hours), parseInt(minutes), 0, 0);
            toSave.date = d.toISOString();
        } catch (e) {
            console.error('Error combining date and time in updateTransaction', e);
        }
    }
    delete toSave.time;
    delete toSave.personName;
    if (toSave.categoryId === '') toSave.categoryId = null;
    if (toSave.subcategoryId === '') toSave.subcategoryId = null;
    if (toSave.walletId === '') toSave.walletId = null;
    const { data, error } = await supabase.rpc('update_transaction_atomic', {
        p_user_id: userId, p_id: id, p_updates: mapToSnakeCase(toSave), p_time_zone: timeZone()
    });
    if (error) throw error;
    const relatedTables = [];
    if (data?.installment_id) relatedTables.push('installments', 'debts');
    else if (data?.debt_id) relatedTables.push('debts');
    notifyTransactionChange(('Cập nhật giao dịch ' + (toSave.note || '')).trim(), relatedTables);
    return data;
};

export const deleteTransaction = (userId, id) => deleteMultipleTransactions(userId, [id]);

export const getTransactionByDebtId = async (userId, debtId) => {
    const { data, error } = await supabase.from('transactions')
        .select('*')
        .eq('user_id', userId)
        .or('debt_id.eq.' + debtId + ',installment_id.eq.' + debtId)
        .eq('type', 'loan_given')
        .limit(1);
    if (error) throw error;
    return data?.length ? mapToCamelCase(data[0]) : null;
};
export const deleteMultipleTransactions = async (userId, ids) => {
    if (!ids.length) return;
    const { error } = await supabase.rpc('delete_transactions_atomic', {
        p_user_id: userId, p_ids: ids, p_time_zone: timeZone()
    });
    if (error) throw error;
    notifyTransactionChange('Xóa giao dịch', ['debts', 'installments']);
};

// ============================================================
// RECURRING TRANSACTIONS
// ============================================================
export const subscribeRecurringTransactions = (userId, callback) => createSubscription('recurring_transactions', userId, (data) => {
    callback(data.map(rt => ({
        ...rt,
        description: rt.note || rt.description || '',
        intervalUnit: rt.intervalUnit ?? rt.frequency,
        intervalValue: rt.intervalValue ?? 1,
    })));
}, 'next_date', true);
export const addRecurringTransaction = async (userId, data) => {
    const toSave = { ...data };
    if (toSave.description !== undefined) {
        toSave.note = toSave.description;
        delete toSave.description;
    }
    const { error } = await supabase.from('recurring_transactions').insert([mapToSnakeCase({
        ...toSave, frequency: toSave.intervalUnit, user_id: userId
    })]);
    if (error) throw error;
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('supabase_mutate', { detail: 'recurring_transactions' }));
};

export const updateRecurringTransaction = async (userId, id, updates) => {
    const toSave = { ...updates };
    if (toSave.description !== undefined) {
        toSave.note = toSave.description;
        delete toSave.description;
    }
    return await supabase.from('recurring_transactions').update(mapToSnakeCase(toSave)).eq('id', id).eq('user_id', userId);
};
export const deleteRecurringTransaction = async (userId, id) => {
    const { error } = await supabase.from('recurring_transactions').delete().eq('id', id).eq('user_id', userId);
    if (error) throw error;
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('supabase_mutate', { detail: 'recurring_transactions' }));
};

export const recordRecurringOccurrences = async (userId, scheduleId, batch) => {
    const { data, error } = await supabase.rpc('record_recurring_occurrences', {
        p_user_id: userId, p_schedule_id: scheduleId, p_dates: batch.dates,
        p_next_date: batch.nextDate, p_anchor_day: batch.anchorDay
    });
    if (error) throw error;
    if (data > 0) notifyTransactionChange('Tự động tạo giao dịch định kỳ', ['recurring_transactions']);
    return data;
};

// ============================================================
export const processCorrections = async (userId, data) => { return data; };
