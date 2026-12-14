import { BookOpen, CalendarDays, LineChart as TrendIcon } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatCurrency } from '../../utils/formatters';
import { formatDateKey, formatMonth, shiftMonth } from '../../utils/dates';
import { panelClass } from './netWorthStyles';

const compactCurrency = new Intl.NumberFormat('vi-VN', { notation: 'compact', maximumFractionDigits: 1 });
const axisTick = { className: 'fill-slate-600 dark:fill-slate-300', fontSize: 11 };
const emptyMessages = {
    month: 'Biểu đồ sẽ hiện khi bạn ghi nhận ít nhất hai tháng trong năm qua.',
    year: 'Chưa có bản ghi tài sản ròng cho năm này.',
    day: 'Chưa có bản ghi tài sản ròng cho ngày này.'
};

function HistoryTooltip({ active, label, payload }) {
    if (!active || !payload?.length) return null;
    return (
        <div className="rounded-xl border border-teal-200 bg-white px-3 py-2 text-sm shadow-lg dark:border-teal-400/25 dark:bg-slate-900">
            <p className="text-xs text-slate-600 dark:text-slate-300">Tháng {formatMonth(label)}</p>
            <p className="mt-1 font-bold text-teal-900 dark:text-teal-200">{formatCurrency(payload[0].value)}</p>
        </div>
    );
}

const NetWorthHistory = ({ snapshots, chartEndMonth, chartLabel, mode, selectedMonth, onSelectMonth }) => {
    const byMonth = new Map(snapshots.map(item => [item.month.slice(0, 7), item.netWorth]));
    const chartData = Array.from({ length: chartEndMonth ? 12 : 0 }, (_, index) => {
        const month = shiftMonth(chartEndMonth, index - 11);
        return { month, netWorth: byMonth.get(month) ?? null };
    });
    const hasChart = chartData.filter(item => item.netWorth !== null).length >= 2;

    return (
        <section className={`${panelClass} space-y-4 p-4 sm:p-5`}>
            <div className="flex items-center gap-2.5">
                <div className="rounded-xl bg-sky-100 p-2 text-sky-800 dark:bg-sky-400/15 dark:text-sky-300">
                    <TrendIcon className="h-4 w-4" aria-hidden="true" />
                </div>
                <h2 className="font-bold text-slate-900 dark:text-slate-100">Lịch sử tài sản ròng</h2>
            </div>
            {hasChart && (
                <div className="rounded-2xl border border-teal-100 bg-gradient-to-b from-teal-50 to-sky-50/40 px-2 pb-1 pt-3 dark:border-teal-400/15 dark:from-teal-400/10 dark:to-slate-900/40">
                    <p className="mb-3 px-2 text-xs font-medium text-teal-900 dark:text-teal-200">{chartLabel}</p>
                    <div className="h-48 min-w-0 text-teal-700 dark:text-teal-300 sm:h-56">
                        <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={chartData} margin={{ right: 8, top: 8 }}>
                                <CartesianGrid vertical={false} stroke="currentColor" strokeOpacity={0.18} strokeDasharray="4 4" />
                                <XAxis dataKey="month" tickFormatter={formatMonth} tick={axisTick} tickLine={false} axisLine={false} minTickGap={18} />
                                <YAxis width={62} tickFormatter={(value) => compactCurrency.format(value)} tick={axisTick} tickLine={false} axisLine={false} />
                                <Tooltip content={<HistoryTooltip />} cursor={{ stroke: 'currentColor', strokeDasharray: '4 4', strokeOpacity: 0.55 }} />
                                <Line type="linear" dataKey="netWorth" name="Tài sản ròng" stroke="currentColor" strokeWidth={2.5}
                                    dot={{ r: 3, fill: 'currentColor' }} activeDot={{ r: 5, fill: 'currentColor' }} isAnimationActive={false} />
                            </LineChart>
                        </ResponsiveContainer>
                    </div>
                </div>
            )}
            {snapshots.length === 0 ? (
                <div className="flex items-center gap-3 rounded-2xl border border-dashed border-sky-200 bg-sky-50 p-4 text-sm text-sky-900 dark:border-sky-400/30 dark:bg-sky-400/10 dark:text-sky-100">
                    <CalendarDays className="h-5 w-5 shrink-0 text-sky-700 dark:text-sky-300" aria-hidden="true" />
                    {emptyMessages[mode]}
                </div>
            ) : (
                <table className="w-full table-fixed text-left text-sm text-slate-700 dark:text-slate-200">
                    <thead className="text-xs text-slate-500 dark:text-slate-400">
                        <tr><th scope="col" className="w-[46%] py-2 pl-2">Tháng / Ngày ghi nhận</th><th scope="col" className="py-2 pr-2 text-right">Tài sản ròng</th></tr>
                    </thead>
                    <tbody>
                        {snapshots.map((item) => {
                            const month = item.month.slice(0, 7);
                            return (
                                <tr key={month} className={month === selectedMonth ? 'bg-teal-50 dark:bg-teal-400/10' : 'border-t border-slate-100 dark:border-slate-700/80'}>
                                    <th scope="row" className="rounded-l-xl py-1 font-semibold">
                                        <button type="button" onClick={() => onSelectMonth(month)} aria-current={month === selectedMonth ? 'date' : undefined}
                                            className="rounded-xl px-2 py-2 text-sky-900 underline-offset-2 transition hover:bg-sky-100 hover:underline active:scale-95 dark:text-sky-200 dark:hover:bg-sky-400/15">
                                            {formatMonth(month)}
                                        </button>
                                        {item.recordedOn && (
                                            <time dateTime={item.recordedOn} className="block px-2 pb-1 text-xs font-normal text-slate-600 dark:text-slate-300">
                                                {formatDateKey(item.recordedOn)}
                                            </time>
                                        )}
                                    </th>
                                    <td className="rounded-r-xl py-2 pr-2 text-right">
                                        <div className="flex items-center justify-end gap-1.5">
                                            {item.note && (
                                                <span className="shrink-0 text-amber-700 dark:text-amber-300" title="Có ghi chú">
                                                    <BookOpen className="h-3.5 w-3.5" aria-hidden="true" /><span className="sr-only">Có ghi chú</span>
                                                </span>
                                            )}
                                            <span className={`min-w-0 font-semibold tabular-nums [overflow-wrap:anywhere] ${item.netWorth < 0 ? 'text-rose-800 dark:text-rose-200' : 'text-teal-900 dark:text-teal-100'}`}>{formatCurrency(item.netWorth)}</span>
                                        </div>
                                    </td>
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
