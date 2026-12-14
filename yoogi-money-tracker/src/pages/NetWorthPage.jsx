import { useMemo, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import NetWorthEditor from '../components/net-worth/NetWorthEditor';
import NetWorthHistory from '../components/net-worth/NetWorthHistory';
import NetWorthOverview from '../components/net-worth/NetWorthOverview';
import { NetWorthBreakdown, NetWorthNote } from '../components/net-worth/NetWorthDetails';
import { panelClass } from '../components/net-worth/netWorthStyles';
import { formatMonth, getLocalDateStr, isMonthKey } from '../utils/dates';
import { getNetWorthTotals } from '../utils/netWorth';
import { calculateItemStats } from '../utils/calculations';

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

    const openEditor = (focusNote = false) => {
        setEditing({ snapshot, previous, focusNote });
        setSavedMonth(null);
    };

    return (
        <div className="space-y-5 pb-12">
            <NetWorthOverview month={month} currentMonth={currentMonth} snapshot={snapshot} previous={previous}
                isReady={isReady} isOffline={isOffline} isEditing={Boolean(editing)}
                onSelectMonth={selectMonth} onEdit={() => openEditor()} />

            {savedMonth === month && (
                <p role="status" className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-200">
                    <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" /> Đã lưu tài sản ròng tháng {formatMonth(month)}.
                </p>
            )}
            {!isReady ? (
                <p role="status" className={`${panelClass} p-4 text-sm text-slate-500 dark:text-slate-400`}>
                    {isOffline ? 'Chưa có dữ liệu tài sản ròng trên thiết bị này.' : 'Đang tải dữ liệu tài sản ròng…'}
                </p>
            ) : editing ? (
                <NetWorthEditor month={month} snapshot={editing.snapshot} previous={editing.previous}
                    estimatedInstallmentDebt={estimatedInstallmentDebt} focusNote={editing.focusNote}
                    onSave={save} onCancel={() => setEditing(null)} />
            ) : (
                <div className={`grid items-start gap-5 ${snapshot ? 'xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]' : ''}`}>
                    {snapshot && (
                        <div className="min-w-0 space-y-5">
                            <NetWorthNote note={snapshot.note} isOffline={isOffline} onEdit={() => openEditor(true)} />
                            <NetWorthBreakdown snapshot={snapshot} />
                        </div>
                    )}
                    <NetWorthHistory snapshots={history} currentMonth={currentMonth} selectedMonth={month} onSelectMonth={selectMonth} />
                </div>
            )}
        </div>
    );
}
