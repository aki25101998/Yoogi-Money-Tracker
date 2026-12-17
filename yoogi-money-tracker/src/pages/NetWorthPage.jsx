import { useCallback, useMemo, useState } from 'react';
import { CheckCircle2, Trash2 } from 'lucide-react';
import ConfirmModal from '../components/modals/ConfirmModal';
import NetWorthEditor from '../components/net-worth/NetWorthEditor';
import NetWorthHistory from '../components/net-worth/NetWorthHistory';
import NetWorthOverview from '../components/net-worth/NetWorthOverview';
import NetWorthPeriodFilter from '../components/net-worth/NetWorthPeriodFilter';
import { NetWorthBreakdown, NetWorthNote } from '../components/net-worth/NetWorthDetails';
import { panelClass } from '../components/net-worth/netWorthStyles';
import { formatMonth, isMonthKey } from '../utils/dates';
import { filterNetWorthSnapshots, getLinkedWalletCash, getNetWorthDate, getNetWorthTotals, isEmptyNetWorthSnapshot } from '../utils/netWorth';
import { calculateItemStats } from '../utils/calculations';
import { calculateWalletBalances } from '../utils/walletBalances';
import { useNetWorthMarket } from '../hooks/useNetWorthMarket';

export default function NetWorthPage({ userId, snapshots, isReady, isOffline, installments, transactions, hasInstallmentTotals, wallets = [], hasWalletBalances, onSave, onDelete }) {
    const { today, prices } = useNetWorthMarket(userId, isOffline);
    const currentMonth = today.slice(0, 7);
    const [filter, setFilter] = useState({ mode: 'month' });
    const { mode, year = today.slice(0, 4), day = today } = filter;
    const monthView = mode === 'month';
    const [editing, setEditing] = useState(null);
    const month = editing?.month ?? filter.month ?? currentMonth;
    const selectedPeriod = { month, year, day }[mode];
    const [notice, setNotice] = useState('');
    const [pendingDelete, setPendingDelete] = useState(null);
    const [isDeleting, setIsDeleting] = useState(false);
    const [deleteError, setDeleteError] = useState('');
    const [preview, setPreview] = useState(null);
    const updatePreview = useCallback((previewMonth, quotes) => {
        const validQuotes = Object.fromEntries(Object.entries(quotes).filter(([asset, quote]) =>
            asset === 'gold' || asset.startsWith('gold:') || getNetWorthDate(new Date(quote.quotedAt)).slice(0, 7) === previewMonth));
        if (Object.keys(validQuotes).length) setPreview(current => ({
            month: previewMonth, quotes: { ...(current?.month === previewMonth ? current.quotes : {}), ...validQuotes }
        }));
    }, []);
    const currentMonthDate = `${currentMonth}-01`;
    const activeQuotes = useMemo(() => {
        const stored = prices?.[currentMonthDate];
        if (preview?.month !== currentMonth) return stored;
        const quotes = { ...stored };
        for (const [asset, quote] of Object.entries(preview.quotes)) {
            const saved = stored?.[asset];
            if (!saved || (!saved.closedAt && Date.parse(quote.quotedAt) > Date.parse(saved.quotedAt))) quotes[asset] = quote;
        }
        return quotes;
    }, [prices, preview, currentMonth, currentMonthDate]);
    const walletBalances = useMemo(() => {
        if (!hasWalletBalances) return null;
        const effective = transactions.filter(({ date }) => Number.isFinite(Date.parse(date)) && getNetWorthDate(new Date(date)) <= today);
        return calculateWalletBalances(wallets, effective);
    }, [hasWalletBalances, wallets, transactions, today]);
    const history = useMemo(() => snapshots.filter(item => !isEmptyNetWorthSnapshot(item))
        .map(item => ({ ...item, ...getNetWorthTotals(item, item.month === currentMonthDate ? activeQuotes : prices?.[item.month],
            getLinkedWalletCash(item, walletBalances, item.month < currentMonthDate)) }))
        .sort((left, right) => right.month.localeCompare(left.month)), [snapshots, prices, currentMonthDate, activeQuotes, walletBalances]);
    const monthDate = `${month}-01`;
    const quotes = month === currentMonth ? activeQuotes : prices?.[monthDate];
    const snapshot = monthView ? history.find(item => item.month === monthDate) : null;
    const emptyRecord = monthView && !snapshot ? snapshots.find(item => item.month === monthDate) : null;
    const previous = monthView ? history.find(item => item.month < monthDate) : null;
    const visibleHistory = filterNetWorthSnapshots(history, mode, selectedPeriod);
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
            setFilter(current => ({ ...current, mode: 'month', month: value === currentMonth ? undefined : value, year: value.slice(0, 4) }));
            setNotice('');
        }
    };

    const changePeriod = (value) => {
        if (monthView) selectMonth(value);
        else setFilter(current => ({ ...current, [mode]: value }));
    };

    const save = async (values) => {
        await onSave(month, values);
        setNotice(`Đã lưu tài sản ròng tháng ${formatMonth(month)}.`);
        setEditing(null);
    };

    const openEditor = (focusNote = false) => {
        setEditing({ month, snapshot, previous, focusNote });
        setNotice('');
    };

    const openDelete = (target) => {
        setDeleteError('');
        setPendingDelete(target);
    };

    const confirmDelete = async () => {
        if (!pendingDelete || isDeleting) return;
        setIsDeleting(true);
        setDeleteError('');
        try {
            await onDelete(pendingDelete);
            setNotice(`Đã xóa bản ghi tháng ${formatMonth(pendingDelete.month)}.`);
            setPendingDelete(null);
            setEditing(null);
        } catch (error) {
            setDeleteError(error instanceof Error ? error.message : 'Chưa xóa được bản ghi. Vui lòng thử lại.');
        } finally {
            setIsDeleting(false);
        }
    };

    return (
        <div className="space-y-5 pb-12">
            <NetWorthPeriodFilter mode={mode} value={selectedPeriod} today={today} disabled={Boolean(editing)}
                onModeChange={(nextMode) => { setFilter(current => ({ ...current, mode: nextMode })); setNotice(''); }}
                onChange={changePeriod} />
            <NetWorthOverview month={month} currentMonth={currentMonth} snapshot={snapshot} previous={previous}
                showMonth={monthView && isReady && !editing} isOffline={isOffline} onEdit={() => openEditor()}
                onDeleteEmpty={emptyRecord ? () => openDelete(emptyRecord) : undefined} />

            {notice && (
                <p role="status" className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-200">
                    <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" /> {notice}
                </p>
            )}
            {!isReady ? (
                <p role="status" className={`${panelClass} p-4 text-sm text-slate-500 dark:text-slate-400`}>
                    {isOffline ? 'Chưa có dữ liệu tài sản ròng trên thiết bị này.' : 'Đang tải dữ liệu tài sản ròng…'}
                </p>
            ) : editing ? (
                <NetWorthEditor month={month} today={today} snapshot={editing.snapshot} previous={editing.previous} quotes={quotes}
                    wallets={wallets} walletBalances={walletBalances} onPreview={updatePreview}
                    estimatedInstallmentDebt={estimatedInstallmentDebt} focusNote={editing.focusNote}
                    onSave={save} onCancel={() => setEditing(null)}
                    onDelete={editing.snapshot ? () => openDelete(editing.snapshot) : undefined} />
            ) : (
                <div className={`grid items-start gap-5 ${snapshot ? 'xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]' : ''}`}>
                    {snapshot && (
                        <div className="min-w-0 space-y-5">
                            <NetWorthNote note={snapshot.note} isOffline={isOffline} onEdit={() => openEditor(true)} />
                            <NetWorthBreakdown snapshot={snapshot} quotes={quotes} walletBalances={walletBalances} isPastMonth={month < currentMonth} />
                        </div>
                    )}
                    <NetWorthHistory snapshots={visibleHistory} selectedMonth={monthView ? month : null} mode={mode}
                        chartEndMonth={monthView ? currentMonth : mode === 'year' ? `${year}-12` : null}
                        chartLabel={monthView ? '12 tháng gần nhất · VNĐ' : `Năm ${year} · VNĐ`}
                        onSelectMonth={selectMonth} />
                </div>
            )}
            {pendingDelete && (
                <ConfirmModal isOpen onClose={() => setPendingDelete(null)} onConfirm={confirmDelete}
                    title={`Xóa bản ghi tháng ${formatMonth(pendingDelete.month)}?`}
                    description={(
                        <>
                            <p>Số dư, số lượng tài sản, ngày ghi nhận và ghi chú của tháng này sẽ bị xóa.</p>
                            {deleteError && <p role="alert" className="mt-3 text-rose-700 dark:text-rose-300">{deleteError}</p>}
                        </>
                    )}
                    icon={Trash2} iconColorClass="text-rose-600 dark:text-rose-300" iconBgClass="bg-rose-100"
                    confirmText="Xóa bản ghi" confirmVariant="danger" isProcessing={isDeleting} loadingText="Đang xóa…" />
            )}
        </div>
    );
}
