import { supabase } from '../config/supabase';
import { mapToCamelCase, mapToSnakeCase, createSubscription } from './coreService';

// DEBTS
// ============================================================
export const subscribeDebts = (userId, callback) => createSubscription('debts', userId, (data) => {
    callback(data.map(d => {
        const totalAmount = d.amount || 0;
        const remainingAmount = d.remainingAmount != null ? d.remainingAmount : (d.status === 'paid' ? 0 : totalAmount);
        const repaidAmount = Math.max(0, totalAmount - remainingAmount);
        // Tự động sửa lại status nếu đã trả đủ nhưng trong DB vẫn lưu là 'active' do lỗi migration
        const status = (remainingAmount <= 0 || repaidAmount >= totalAmount) ? 'paid' : (d.status || 'active');
        return {
            ...d,
            totalAmount,
            repaidAmount,
            status,
            notes: d.note
        };
    }));
}, 'date', false);

export const addDebt = async (userId, data) => {
    const toSave = { ...data };
    toSave.type = data.type || 'loan';
    toSave.amount = data.totalAmount;
    toSave.remaining_amount = Math.max(0, (data.totalAmount || 0) - (data.repaidAmount || 0));
    if (data.notes !== undefined) toSave.note = data.notes;
    delete toSave.totalAmount;
    delete toSave.repaidAmount;
    delete toSave.notes;
    const { data: result, error } = await supabase.from('debts').insert([mapToSnakeCase({ ...toSave, user_id: userId })]).select().single();
    if (error) throw error;
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('supabase_mutate', { detail: 'debts' }));
    return mapToCamelCase(result);
};

export const recordDebtRepayment = async (userId, debtIds, payment) => {
    const { data, error } = await supabase.rpc('record_debt_repayment', {
        p_user_id: userId, p_debt_ids: debtIds, p_payment: mapToSnakeCase(payment)
    });
    if (error) throw error;
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('supabase_mutate', {
            detail: { table: 'transactions', action: 'Nhận tiền trả nợ' }
        }));
        window.dispatchEvent(new CustomEvent('supabase_mutate', { detail: 'debts' }));
    }
    return (data || []).map(row => ({ ...mapToCamelCase(row), description: row.note || '' }));
};

export const markDebtPaidAtomic = async (userId, debtId, walletId) => {
    const { data, error } = await supabase.rpc('mark_debt_paid_atomic', {
        p_user_id: userId, p_debt_id: debtId, p_wallet_id: walletId
    });
    if (error) throw error;
    window.dispatchEvent(new CustomEvent('supabase_mutate', { detail: 'transactions' }));
    window.dispatchEvent(new CustomEvent('supabase_mutate', { detail: 'debts' }));
    return data;
};

export const createLoan = async (userId, loan) => {
    const { data, error } = await supabase.rpc('create_loan_atomic', {
        p_user_id: userId, p_loan: mapToSnakeCase(loan)
    });
    if (error) throw error;
    window.dispatchEvent(new CustomEvent('supabase_mutate', { detail: { table: 'transactions', action: 'Cho vay' } }));
    window.dispatchEvent(new CustomEvent('supabase_mutate', { detail: 'debts' }));
    return { ...mapToCamelCase(data), description: data.note || '' };
};

export const renameDebtorGroup = async (userId, oldName, newName, debtorId) => {
    const { error } = await supabase.rpc('rename_debtor_group', {
        p_user_id: userId, p_old_name: oldName, p_new_name: newName, p_debtor_id: debtorId ?? null
    });
    if (error) throw error;
    for (const table of ['debtors', 'debts', 'transactions']) {
        window.dispatchEvent(new CustomEvent('supabase_mutate', { detail: table }));
    }
};

export const updateDebt = async (userId, id, updates) => {
    const toSave = { ...updates };
    if (updates.totalAmount !== undefined) {
        toSave.amount = updates.totalAmount;
        delete toSave.totalAmount;
    }
    if (updates.repaidAmount !== undefined) {
        let amount = toSave.amount;
        if (amount === undefined) {
            const { data: debt, error: fetchErr } = await supabase.from('debts').select('amount').eq('id', id).eq('user_id', userId).single();
            if (fetchErr && fetchErr.code !== 'PGRST116') throw fetchErr;
            amount = debt?.amount || 0;
        }
        toSave.remaining_amount = amount - updates.repaidAmount;
        delete toSave.repaidAmount;
    }
    if (updates.notes !== undefined) {
        toSave.note = updates.notes;
        delete toSave.notes;
    }
    const result = await supabase.from('debts').update(mapToSnakeCase(toSave)).eq('id', id).eq('user_id', userId);
    if (result.error) throw result.error;
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('supabase_mutate', { detail: 'debts' }));
    return result;
};

export const deleteDebt = async (userId, id) => {
    const { error } = await supabase.rpc('delete_debt_atomic', { p_user_id: userId, p_debt_id: id });
    if (error) throw error;
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('supabase_mutate', { detail: 'transactions' }));
        window.dispatchEvent(new CustomEvent('supabase_mutate', { detail: 'debts' }));
    }
};

// ============================================================
// PAYERS, DEBTORS, LENDERS
// ============================================================
