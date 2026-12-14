import React, { useMemo, useState } from 'react';
import { LineChart, Pencil, Plus, TrendingDown, TrendingUp } from 'lucide-react';
import NetWorthEditor from '../components/net-worth/NetWorthEditor';
import NetWorthHistory from '../components/net-worth/NetWorthHistory';
import { formatMonth, getLocalDateStr, isMonthKey } from '../utils/dates';
import { formatCurrency } from '../utils/formatters';
import { getNetWorthTotals, NET_WORTH_FIELDS } from '../utils/netWorth';
import { calculateItemStats } from '../utils/calculations';

const panel = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800 sm:p-6';

export default function NetWorthPage({ snapshots, isReady, isOffline, installments, transactions, hasInstallmentTotals, onSave }) {
    const currentMonth = getLocalDateStr(new Date()).slice(0, 7);
    const [month, setMonth] = useState(currentMonth);
    const [editing, setEditing] = useState(null);
    const [savedMonth, setSavedMonth] = useState(null);
    const history = useMemo(() => snapshots.map(item => ({ ...item, ...getNetWorthTotals(item) }))
        .sort((left, right) => right.month.localeCompare(left.month)), [snapshots]);
    const monthDate = `${month}-01`;
    const snapshot = history.find(item => item.month === monthDate);
    const previous = history.find(item => item.month < monthDate);
    const change = snapshot && previous ? snapshot.netWorth - previous.netWorth : null;
    const canEstimateDebt = Boolean(editing) && month === currentMonth && hasInstallmentTotals;
    const estimatedInstallmentDebt = useMemo(() => {
        if (!canEstimateDebt) return null;
        const owned = installments.filter(item => item.owner === 'Tôi');
        const today = new Date();
        const total = owned.reduce((sum, item) => sum + calculateItemStats(item, today, transactions).remainingAmount, 0);
        return Number.isFinite(total) ? Math.round(total) : null;
    }, [canEstimateDebt, installments, transactions]);

    const selectMonth = (value) => {
        if (isMonthKey(value) && value <= currentMonth) {
            setMonth(value);
            setSavedMonth(null);
        }
    };

    const save = async (values) => {
        await onSave(month, values);
        setSavedMonth(month);
        setEditing(null);
    };

    return (
        <div className="space-y-5 pb-12">
            <header className={`${panel} flex flex-wrap items-center justify-between gap-4`}>
                <div className="flex items-center gap-3">
                    <div className="rounded-xl bg-emerald-50 p-2.5 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                        <LineChart className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div>
                        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Tài sản ròng</h1>
                        <p className="text-sm text-slate-500 dark:text-slate-400">Tổng tài sản trừ tổng nợ</p>
                    </div>
                </div>
                <input type="month" aria-label="Chọn tháng tài sản ròng" min="1000-01" max={currentMonth} value={month} disabled={Boolean(editing)}
                    onChange={(event) => selectMonth(event.target.value)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-800 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]" />
            </header>

            {savedMonth === month && <p role="status" className="text-sm font-medium text-emerald-700 dark:text-emerald-300">Đã lưu tài sản ròng tháng {formatMonth(month)}.</p>}
            {!isReady ? (
                <p role="status" className={`${panel} text-sm text-slate-500 dark:text-slate-400`}>
                    {isOffline ? 'Chưa có dữ liệu tài sản ròng trên thiết bị này.' : 'Đang tải dữ liệu tài sản ròng…'}
                </p>
            ) : editing ? (
                <NetWorthEditor month={month} snapshot={editing.snapshot} previous={editing.previous}
                    estimatedInstallmentDebt={estimatedInstallmentDebt}
                    onSave={save} onCancel={() => setEditing(null)} />
            ) : (
                <>
                    <section className={panel}>
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <h2 className="text-sm font-semibold text-slate-600 dark:text-slate-300">Tháng {formatMonth(month)}</h2>
                            <button type="button" disabled={isOffline} onClick={() => { setEditing({ snapshot, previous }); setSavedMonth(null); }}
                                className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
                                {snapshot ? <Pencil className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                                {snapshot ? 'Chỉnh sửa' : 'Ghi nhận tháng'}
                            </button>
                        </div>
                        {isOffline && <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Kết nối mạng để lưu số liệu tài sản ròng.</p>}
                        {snapshot ? (
                            <>
                                <p className="mt-3 break-words text-3xl font-bold tabular-nums text-slate-950 dark:text-white sm:text-4xl">{formatCurrency(snapshot.netWorth)}</p>
                                {change != null && (
                                    <p className={`mt-2 flex items-center gap-1.5 text-sm ${change > 0 ? 'text-emerald-700 dark:text-emerald-300' : change < 0 ? 'text-rose-700 dark:text-rose-300' : 'text-slate-600 dark:text-slate-300'}`}>
                                        {change > 0 && <TrendingUp className="h-4 w-4 shrink-0" aria-hidden="true" />}
                                        {change < 0 && <TrendingDown className="h-4 w-4 shrink-0" aria-hidden="true" />}
                                        {change === 0 ? 'Bằng' : `${change > 0 ? 'Tăng' : 'Giảm'} ${formatCurrency(Math.abs(change))} so với`} tháng {formatMonth(previous.month)}
                                    </p>
                                )}
                                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                                    {[['Tổng tài sản', snapshot.assets], ['Tổng nợ', snapshot.debt]].map(([label, value]) => (
                                        <div key={label} className="rounded-xl bg-slate-50 p-3 dark:bg-slate-900/60">
                                            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</p>
                                            <p className="break-words font-semibold tabular-nums text-slate-900 dark:text-white">{formatCurrency(value)}</p>
                                        </div>
                                    ))}
                                </div>
                            </>
                        ) : <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">Chưa ghi nhận số dư cho tháng này.</p>}
                    </section>

                    {snapshot && (
                        <section className={panel}>
                            <h2 className="font-bold text-slate-900 dark:text-white">Chi tiết tháng {formatMonth(month)}</h2>
                            <dl className="mt-3 grid gap-3 sm:grid-cols-2">
                                {NET_WORTH_FIELDS.map(({ key, label }) => (
                                    <div key={key} className="flex flex-wrap items-center justify-between gap-x-2 border-b border-slate-100 pb-2 dark:border-slate-700">
                                        <dt className="text-sm text-slate-600 dark:text-slate-300">{label}</dt>
                                        <dd className="text-sm font-semibold tabular-nums text-slate-900 dark:text-white">{formatCurrency(snapshot[key])}</dd>
                                    </div>
                                ))}
                            </dl>
                            {snapshot.note && <p className="mt-4 whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-3 text-sm text-slate-700 dark:bg-slate-900/60 dark:text-slate-200">{snapshot.note}</p>}
                        </section>
                    )}
                    <NetWorthHistory snapshots={history} currentMonth={currentMonth} selectedMonth={month} onSelectMonth={selectMonth} />
                </>
            )}
        </div>
    );
}
