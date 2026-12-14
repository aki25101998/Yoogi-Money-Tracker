import React from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatCurrency } from '../../utils/formatters';
import { formatMonth, shiftMonth } from '../../utils/dates';

const compactCurrency = new Intl.NumberFormat('vi-VN', { notation: 'compact', maximumFractionDigits: 1 });

const NetWorthHistory = ({ snapshots, currentMonth, selectedMonth, onSelectMonth }) => {
    const byMonth = new Map(snapshots.map(item => [item.month.slice(0, 7), item.netWorth]));
    const chartData = Array.from({ length: 12 }, (_, index) => {
        const month = shiftMonth(currentMonth, index - 11);
        return { month, netWorth: byMonth.get(month) ?? null };
    });
    const hasChart = chartData.filter(item => item.netWorth !== null).length >= 2;

    return (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800 sm:p-6">
            <h2 className="font-bold text-slate-900 dark:text-white">Lịch sử tài sản ròng</h2>
            {hasChart && (
                <div>
                    <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">12 tháng gần nhất · VNĐ</p>
                    <div className="h-56 min-w-0 text-slate-500 dark:text-slate-400">
                        <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={chartData} margin={{ right: 12 }}>
                                <CartesianGrid vertical={false} stroke="currentColor" strokeOpacity={0.2} strokeDasharray="3 3" />
                                <XAxis dataKey="month" tickFormatter={formatMonth} tick={{ fill: 'currentColor', fontSize: 11 }} minTickGap={24} />
                                <YAxis width={58} tickFormatter={(value) => compactCurrency.format(value)} tick={{ fill: 'currentColor', fontSize: 11 }} />
                                <Tooltip labelFormatter={(month) => `Tháng ${formatMonth(month)}`} formatter={(value) => [formatCurrency(value), 'Tài sản ròng']} />
                                <Line type="linear" dataKey="netWorth" stroke="#10b981" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
                            </LineChart>
                        </ResponsiveContainer>
                    </div>
                </div>
            )}
            {snapshots.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">Các tháng đã lưu sẽ xuất hiện ở đây.</p>
            ) : (
                <table className="w-full text-left text-sm text-slate-700 dark:text-slate-200">
                    <thead className="text-xs text-slate-500 dark:text-slate-400">
                        <tr><th scope="col" className="pb-2">Tháng</th><th scope="col" className="pb-2 text-right">Tài sản ròng</th></tr>
                    </thead>
                    <tbody>
                        {snapshots.map((item) => {
                            const month = item.month.slice(0, 7);
                            return (
                                <tr key={month} className="border-t border-slate-100 dark:border-slate-700">
                                    <th scope="row" className="py-1.5 font-medium">
                                        <button type="button" onClick={() => onSelectMonth(month)} aria-current={month === selectedMonth ? 'date' : undefined}
                                            className="rounded-lg px-2 py-1.5 hover:bg-emerald-50 hover:text-emerald-800 aria-[current=date]:bg-emerald-50 aria-[current=date]:text-emerald-800 dark:hover:bg-emerald-950 dark:hover:text-emerald-300 dark:aria-[current=date]:bg-emerald-950 dark:aria-[current=date]:text-emerald-300">
                                            {formatMonth(month)}
                                        </button>
                                    </th>
                                    <td className="text-right font-medium tabular-nums">{formatCurrency(item.netWorth)}</td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            )}
        </section>
    );
};

export default NetWorthHistory;
