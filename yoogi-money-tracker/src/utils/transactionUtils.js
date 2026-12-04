import { getLocalDateStr } from './dates';

/**
 * Centralized transaction taxonomy and helper functions.
 */

export const isExpenseTransaction = (t) => {
    if (!t) return false;
    return t.type === 'expense' || t.type === 'installment_repaid';
};

export const isIncomeTransaction = (t) => {
    if (!t) return false;
    return t.type === 'income';
};

export const isInstallmentPayment = (t) => {
    if (!t) return false;
    return t.type === 'installment_repaid';
};

export const isTransferTransaction = (t) => {
    if (!t) return false;
    return t.type === 'transfer';
};

export const isLoanTransaction = (t) => {
    if (!t) return false;
    return t.type === 'loan_given' || t.type === 'loan_repaid';
};

/**
 * Standardize getting the payment month string ('YYYY-MM') from a transaction.
 * Follows the same logic as the rest of the application.
 * Priority: description T(MM/YYYY) -> T(MM) -> date.
 */
export const getInstallmentPaymentMonth = (txn) => {
    if (!txn) return null;
    if (txn.paymentMonth) return txn.paymentMonth;
    const keyMonth = txn.installmentPaymentKey?.match(/(\d{4}-\d{2})$/)?.[1];
    if (keyMonth) return keyMonth;

    const note = txn.description || txn.note || '';
    const explicitMonth = note.match(/\(T(\d{2})\/(\d{4})\)$/);
    if (explicitMonth) return explicitMonth[2] + '-' + explicitMonth[1];

    const dateMonth = getLocalDateStr(txn.date).slice(0, 7);
    const month = note.match(/\(T(\d{2})\)$/)?.[1];
    return dateMonth && month ? dateMonth.slice(0, 5) + month : dateMonth || null;
};
