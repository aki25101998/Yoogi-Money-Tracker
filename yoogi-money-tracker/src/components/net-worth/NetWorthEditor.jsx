import React, { useState } from 'react';
import { ClipboardCopy, Save } from 'lucide-react';
import AmountInput from '../ui/AmountInput';
import { formatCurrency } from '../../utils/formatters';
import { formatMonth } from '../../utils/dates';
import { getNetWorthTotals, NET_WORTH_FIELDS } from '../../utils/netWorth';

const sections = [
    { title: 'Tài sản', fields: NET_WORTH_FIELDS.slice(0, 4) },
    { title: 'Các khoản nợ', fields: NET_WORTH_FIELDS.slice(4) }
];

const NetWorthEditor = ({ month, snapshot, previous, estimatedInstallmentDebt, onSave, onCancel }) => {
    const [values, setValues] = useState(snapshot ?? {});
    const [isSaving, setIsSaving] = useState(false);
    const [error, setError] = useState('');
    const totals = getNetWorthTotals(values);

    const save = async (event) => {
        event.preventDefault();
        if (isSaving) return;
        setError('');
        setIsSaving(true);
        try {
            await onSave(values);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Chưa lưu được số liệu. Vui lòng thử lại.');
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <form onSubmit={save} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h2 className="font-bold text-slate-900 dark:text-white">{snapshot ? 'Chỉnh sửa' : 'Ghi nhận'} tháng {formatMonth(month)}</h2>
                    <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Nhập số dư tại thời điểm chốt, tính bằng VNĐ.</p>
                </div>
                {!snapshot && previous && (
                    <button type="button" disabled={isSaving} onClick={() => setValues(current => ({
                        ...current,
                        ...Object.fromEntries(NET_WORTH_FIELDS.map(({ key }) => [key, current[key] ?? previous[key]]))
                    }))} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700">
                        <ClipboardCopy className="h-4 w-4" /> Dùng số dư {formatMonth(previous.month)}
                    </button>
                )}
            </div>

            <div className="grid gap-5 md:grid-cols-2">
                {sections.map(({ title, fields }) => (
                    <fieldset key={title} disabled={isSaving} className="min-w-0 space-y-4 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                        <legend className="px-1 text-sm font-bold text-slate-800 dark:text-slate-200">{title}</legend>
                        {fields.map(({ key, label, hint }) => (
                            <div key={key}>
                                <label htmlFor={`net-worth-${key}`} className="mb-1 block text-sm font-medium text-slate-800 dark:text-slate-200">{label}</label>
                                <AmountInput id={`net-worth-${key}`} value={values[key] ?? ''} placeholder="0" onChange={(value) => setValues(current => ({ ...current, [key]: value }))} />
                                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</p>
                                {key === 'installmentDebt' && estimatedInstallmentDebt != null && (
                                    <button type="button" onClick={() => setValues(current => ({ ...current, installmentDebt: estimatedInstallmentDebt }))}
                                        className="mt-2 rounded-lg bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                                        Dùng số dư từ Trả góp · {formatCurrency(estimatedInstallmentDebt)}
                                    </button>
                                )}
                            </div>
                        ))}
                    </fieldset>
                ))}
            </div>
            <div>
                <label htmlFor="net-worth-note" className="mb-1 block text-sm font-medium text-slate-800 dark:text-slate-200">Ghi chú tháng</label>
                <textarea id="net-worth-note" rows={3} maxLength={2000} disabled={isSaving} value={values.note ?? ''}
                    onChange={(e) => setValues(current => ({ ...current, note: e.target.value }))}
                    placeholder="Ghi lại thay đổi đáng chú ý trong tháng"
                    className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
            </div>
            {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-700">
                <p className="break-words text-sm text-slate-600 dark:text-slate-300">Tài sản ròng <strong className="ml-1 text-slate-900 dark:text-white">{formatCurrency(totals.netWorth)}</strong></p>
                <div className="flex gap-2">
                    <button type="button" disabled={isSaving} onClick={onCancel} className="rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700">Hủy</button>
                    <button type="submit" disabled={isSaving} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60">
                        <Save className="h-4 w-4" /> {isSaving ? 'Đang lưu…' : 'Lưu tháng'}
                    </button>
                </div>
            </div>
        </form>
    );
};

export default NetWorthEditor;
