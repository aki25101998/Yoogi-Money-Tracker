import React, { useState, useMemo } from 'react';
import useDailyDiscipline from '../hooks/useDailyDiscipline';
import DailyDisciplineHeader from '../components/daily-discipline/DailyDisciplineHeader';
import MonthlySummaryCard from '../components/daily-discipline/MonthlySummaryCard';
import DisciplineCalendarGrid from '../components/daily-discipline/DisciplineCalendarGrid';
import DayDetailsModal from '../components/daily-discipline/DayDetailsModal';
import DailyBudgetConfigModal from '../components/daily-discipline/DailyBudgetConfigModal';
import { formatMonth, getLocalDateStr, isMonthKey } from '../utils/dates';
import {
    getMonthlyBudgetConfig, loadMonthlyBudgetDrafts, setMonthlyBudgetDraft
} from '../services/monthlyFinanceService';

const getDefaultMonth = () => getLocalDateStr(new Date()).slice(0, 7);

const DailyDisciplinePage = ({
    user,
    transactions = [],
    categories = [],
    wallets = [],
    dailyBudgetSettings,
    monthlyDailyBudgets = [],
    isMonthlyBudgetReady = true,
    isOffline = false,
    onSaveSettings,
    onOpenAddTransaction,
    onEditTransaction,
    onDeleteTransaction
}) => {
    const [selectedMonth, setSelectedMonth] = useState(getDefaultMonth);
    const [selectedDay, setSelectedDay] = useState(null);
    const [editing, setEditing] = useState(null);
    const [drafts, setDrafts] = useState(() => user ? loadMonthlyBudgetDrafts(user.uid) : {});
    const draft = drafts[selectedMonth];
    const savedConfig = getMonthlyBudgetConfig(monthlyDailyBudgets, selectedMonth);
    const config = draft ?? savedConfig ?? dailyBudgetSettings;
    const openConfig = () => {
        if (isMonthlyBudgetReady) setEditing({ month: selectedMonth, config });
    };

    const saveConfig = async (newConfig) => {
        const { month } = editing;
        if (isOffline || window.navigator.onLine === false) {
            setDrafts(setMonthlyBudgetDraft(user.uid, month, newConfig));
            return;
        }
        await onSaveSettings?.(month, newConfig);
        if (drafts[month]) setDrafts(setMonthlyBudgetDraft(user.uid, month, null));
    };

    const { isSetupRequired, calendarDays, summary } = useDailyDiscipline({
        transactions,
        categories,
        config,
        selectedMonth
    });

    const activeDayData = useMemo(() => {
        if (!selectedDay) return null;
        return calendarDays.find(d => d.dateStr === selectedDay.dateStr) || selectedDay;
    }, [selectedDay, calendarDays]);

    const dailyLimit = config?.daily_limit || 150000;

    return (
        <div className="space-y-6 pb-12">
            {/* Header */}
            <DailyDisciplineHeader
                selectedMonth={selectedMonth}
                onSelectMonth={(month) => { if (isMonthKey(month)) setSelectedMonth(month); }}
                dailyLimit={dailyLimit}
                onOpenConfig={openConfig}
                isConfigDisabled={!isMonthlyBudgetReady}
                configStatus={draft
                    ? 'Đã lưu trên thiết bị. Mở Cài đặt và lưu lại khi có mạng để đồng bộ.'
                    : isMonthlyBudgetReady && !savedConfig
                        ? 'Tháng này đang dùng mức khởi điểm. Lưu cài đặt để đặt hạn mức riêng.'
                        : undefined}
            />

            {/* Monthly Summary */}
            <MonthlySummaryCard
                summary={summary}
                isSetupRequired={isSetupRequired}
                onOpenConfig={openConfig}
            />

            {/* Calendar Grid */}
            <DisciplineCalendarGrid
                selectedMonth={selectedMonth}
                calendarDays={calendarDays}
                onSelectDay={(day) => setSelectedDay(day)}
            />

            {/* Day Details Modal */}
            <DayDetailsModal
                isOpen={Boolean(selectedDay)}
                onClose={() => setSelectedDay(null)}
                dayData={activeDayData}
                dailyLimit={dailyLimit}
                categories={categories}
                wallets={wallets}
                onQuickAddTransaction={(initialData) => {
                    setSelectedDay(null);
                    onOpenAddTransaction?.(initialData);
                }}
                onEditTransaction={(txn) => {
                    setSelectedDay(null);
                    onEditTransaction?.(txn);
                }}
                onDeleteTransaction={onDeleteTransaction}
            />

            {/* Config Modal */}
            {editing && (
                <DailyBudgetConfigModal
                    isOpen
                    monthLabel={formatMonth(editing.month)}
                    onClose={() => setEditing(null)}
                    config={editing.config}
                    categories={categories}
                    wallets={wallets}
                    onSaveConfig={saveConfig}
                />
            )}
        </div>
    );
};

export default DailyDisciplinePage;
