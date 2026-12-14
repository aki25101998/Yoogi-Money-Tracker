import { supabase } from '../config/supabase';


// ============================================================
// GENERIC HELPERS
// ============================================================
// --- MAPPING HELPERS ---
const toCamelCase = (str) => {
    if (str === 'fb_id') return 'fb_id';
    if (str === 'person_id') return 'personId';
    if (str === 'person_name') return 'personName';
    if (str === 'wallet_id') return 'walletId';
    if (str === 'to_wallet_id') return 'transferTo'; // Maps to transferTo for legacy compatibility
    if (str === 'category_id') return 'categoryId';
    if (str === 'subcategory_id') return 'subcategoryId';
    if (str === 'payer_id') return 'payerId';
    if (str === 'debtor_id') return 'debtorId';
    if (str === 'lender_id') return 'lenderId';
    if (str === 'ai_categorized') return 'aiCategorized';
    if (str === 'is_debt_payment') return 'isDebtPayment';
    if (str === 'is_default') return 'isDefault';
    if (str === 'month_start_day') return 'monthStartDay';
    if (str === 'remaining_amount') return 'remainingAmount';
    if (str === 'full_text') return 'longForm';
    if (str === 'short') return 'shortForm';
    if (str === 'context') return 'keyword';
    if (str === 'installment_months') return 'installmentMonths';
    if (str === 'interest_rate') return 'interestRate';
    if (str === 'is_recurring') return 'isRecurring';
    if (str === 'next_date') return 'nextDate';
    return str.replace(/_([a-z])/g, (g) => g[1].toUpperCase());
};

const toSnakeCase = (str) => {
    if (str === 'fb_id') return 'fb_id';
    if (str === 'personId') return 'person_id';
    if (str === 'personName') return 'person_name';
    if (str === 'walletId') return 'wallet_id';
    if (str === 'transferTo') return 'to_wallet_id'; // Maps transferTo to to_wallet_id
    if (str === 'toWalletId') return 'to_wallet_id'; // Just in case
    if (str === 'categoryId') return 'category_id';
    if (str === 'subcategoryId') return 'subcategory_id';
    if (str === 'payerId') return 'payer_id';
    if (str === 'debtorId') return 'debtor_id';
    if (str === 'lenderId') return 'lender_id';
    if (str === 'aiCategorized') return 'ai_categorized';
    if (str === 'isDebtPayment') return 'is_debt_payment';
    if (str === 'isDefault') return 'is_default';
    if (str === 'monthStartDay') return 'month_start_day';
    if (str === 'remainingAmount') return 'remaining_amount';
    if (str === 'longForm') return 'full_text';
    if (str === 'shortForm') return 'short';
    if (str === 'keyword') return 'context';
    if (str === 'installmentMonths') return 'installment_months';
    if (str === 'interestRate') return 'interest_rate';
    if (str === 'isRecurring') return 'is_recurring';
    if (str === 'nextDate') return 'next_date';
    return str.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
};

export const mapToCamelCase = (obj) => {
    if (Array.isArray(obj)) return obj.map(mapToCamelCase);
    if (obj !== null && typeof obj === 'object') {
        const newObj = {};
        for (const key in obj) {
            newObj[toCamelCase(key)] = obj[key];
        }
        // Backward compatibility: old debt transactions saved debt_id in installment_id
        if (newObj.type && ['loan_given', 'loan_repaid', 'debt'].includes(newObj.type)) {
            if (newObj.installmentId && !newObj.debtId && newObj.type !== 'loan_repaid') {
                newObj.debtId = newObj.installmentId;
                delete newObj.installmentId;
            }
        }
        return newObj;
    }
    return obj;
};

export const mapToSnakeCase = (obj) => {
    if (Array.isArray(obj)) return obj.map(mapToSnakeCase);
    if (obj !== null && typeof obj === 'object') {
        const newObj = {};
        for (const key in obj) {
            newObj[toSnakeCase(key)] = obj[key];
        }
        return newObj;
    }
    return obj;
};

// ============================================================

export const createSubscription = (table, userId, callback, orderCol = 'created_at', ascending = true, tieBreaker = 'id') => {
    let active = true;
    let requestId = 0;
    const fetchAll = async () => {
        const currentRequest = ++requestId;
        const isCurrent = () => active && currentRequest === requestId;
        const pageSize = 1000;
        const rows = [];
        let batch;
        try {
            do {
                const query = supabase.from(table).select('*').eq('user_id', userId)
                    .order(orderCol, { ascending });
                if (tieBreaker && orderCol !== tieBreaker && table !== 'daily_budget_settings') query.order(tieBreaker);
                const { data, error } = await query.range(rows.length, rows.length + pageSize - 1);
                if (!isCurrent()) return;
                if (error) throw error;
                batch = data || [];
                rows.push(...batch);
            } while (batch.length === pageSize);
        } catch (error) {
            if (isCurrent()) window.dispatchEvent(new CustomEvent('yoogi_data_load_error', {
                detail: { userId, table, error }
            }));
            return;
        }

        callback(mapToCamelCase(rows));
    };
    fetchAll();

    const channel = supabase.channel(`public:${table}:${userId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: table, filter: `user_id=eq.${userId}` }, () => {
            fetchAll();
        })
        .subscribe();

    const handleLocalChange = (e) => {
        const targetTable = typeof e.detail === 'string' ? e.detail : e.detail?.table;
        if (targetTable === table || targetTable === 'all') fetchAll();
    };
    window.addEventListener('supabase_mutate', handleLocalChange);

    // Auto-refresh when tab becomes visible (handles cross-device changes)
    const handleVisibilityChange = () => {
        if (document.visibilityState === 'visible') {
            fetchAll();
        }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Periodic polling every 30s as fallback for Realtime delays (only when tab is visible)
    const pollInterval = setInterval(() => {
        if (document.visibilityState === 'visible') fetchAll();
    }, 30000);

    return () => {
        active = false;
        supabase.removeChannel(channel);
        window.removeEventListener('supabase_mutate', handleLocalChange);
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        clearInterval(pollInterval);
    };
};

// ============================================================
// ABBREVIATIONS
// ============================================================
export const subscribeAbbreviations = (userId, callback) => createSubscription('abbreviations', userId, callback);
export const addAbbreviation = async (userId, data) => {
    const { error } = await supabase.from('abbreviations').insert([mapToSnakeCase({ ...data, user_id: userId })]);
    if (error) throw error;
    window.dispatchEvent(new CustomEvent('supabase_mutate', { detail: 'abbreviations' }));
};
export const deleteAbbreviation = async (userId, id) => {
    const { error } = await supabase.from('abbreviations').delete().eq('id', id).eq('user_id', userId);
    if (error) throw error;
    window.dispatchEvent(new CustomEvent('supabase_mutate', { detail: 'abbreviations' }));
};

// ============================================================
// USER SETTINGS
// ============================================================
export const subscribeUserSettings = (userId, callback) => createSubscription('settings', userId, (data) => {
    callback(data.length > 0 ? data[0] : { monthStartDay: 1 });
});
export const updateUserSettings = async (userId, updates) => await supabase.from('settings').update(mapToSnakeCase(updates)).eq('user_id', userId);

// ============================================================
// OTHER MISSING EXPORTS TO FIX BUILD
// ============================================================
export const updateAbbreviation = async (userId, id, updates) => {
    const { error } = await supabase.from('abbreviations').update(mapToSnakeCase(updates)).eq('id', id).eq('user_id', userId);
    if (error) throw error;
    window.dispatchEvent(new CustomEvent('supabase_mutate', { detail: 'abbreviations' }));
};

export const exportUserData = async (userId) => {
    const { data, error } = await supabase.rpc('export_user_backup', { p_user_id: userId });
    if (error) throw error;
    return data;
};

export const importUserData = async (userId, data) => {
    const { error } = await supabase.rpc('restore_user_data_atomic', {
        p_user_id: userId,
        p_payload: data
    });
    if (error) throw error;

    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('supabase_mutate', { detail: 'all' }));
    }
};

// ============================================================
// VERSION HISTORY
// ============================================================
export const fetchVersions = async (userId) => {
    const { data, error } = await supabase
        .from('version_history')
        .select('id, name, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });
    if (error) throw error;
    return data;
};

export const saveVersion = async (userId, name) => {
    const { error } = await supabase.rpc('create_version_snapshot', {
        p_user_id: userId,
        p_name: name || 'Bản lưu thủ công'
    });
    if (error) throw error;
};

export const cleanupOldAutoVersions = async (userId) => {
    const threeDaysAgo = new Date();
    threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);

    const { error } = await supabase
        .from('version_history')
        .delete()
        .eq('user_id', userId)
        .or('name.eq.Tự động lưu,name.like.Tự động lưu:%')
        .lt('created_at', threeDaysAgo.toISOString());

    if (error) {
        console.error("Error cleaning up old auto versions:", error);
    }
};

export const restoreVersion = async (userId, versionId) => {
    const { data: versionData, error } = await supabase
        .from('version_history')
        .select('data')
        .eq('id', versionId)
        .eq('user_id', userId)
        .single();
    if (error) throw error;

    await importUserData(userId, versionData.data);
};

// --- CATEGORY TEMPLATES (Saved in abbreviations for convenience) ---

export const saveDisplayOrder = async (userId, table, orderedIds) => {
    const { error } = await supabase.rpc('save_display_order', {
        p_user_id: userId, p_table: table, p_ids: orderedIds
    });
    if (error) throw error;
    window.dispatchEvent(new CustomEvent('supabase_mutate', { detail: table }));
};
