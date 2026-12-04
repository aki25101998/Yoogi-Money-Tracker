import { supabase } from '../config/supabase';
import { mapToSnakeCase, createSubscription, saveDisplayOrder } from './coreService';

// WALLETS
// ============================================================
export const subscribeWallets = (userId, callback) => createSubscription('wallets', userId, callback, 'order', true);
export const addWallet = async (userId, data) => {
    const { error } = await supabase.from('wallets').insert([mapToSnakeCase({ ...data, user_id: userId })]);
    if (error) throw error;
    window.dispatchEvent(new CustomEvent('supabase_mutate', { detail: 'wallets' }));
};
export const updateWallet = async (userId, id, updates) => {
    const { error } = await supabase.from('wallets').update(mapToSnakeCase(updates)).eq('id', id).eq('user_id', userId);
    if (error) throw error;
    window.dispatchEvent(new CustomEvent('supabase_mutate', { detail: 'wallets' }));
};
export const deleteWallet = async (userId, id) => {
    const { error } = await supabase.rpc('delete_wallet_safely', {
        p_user_id: userId,
        p_wallet_id: id
    });
    if (error) throw error;
    window.dispatchEvent(new CustomEvent('supabase_mutate', { detail: 'wallets' }));
    window.dispatchEvent(new CustomEvent('supabase_mutate', { detail: 'transactions' }));
};

// ============================================================
export const updateWalletOrder = (userId, orderedIds) => saveDisplayOrder(userId, 'wallets', orderedIds);
export const applyDefaultWallets = async (userId) => {};
