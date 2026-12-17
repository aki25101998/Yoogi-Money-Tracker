import { ArrowDownRight, ArrowUpRight, Calendar, LineChart, Minus, Pencil, Plus, Trash2, Wallet, CreditCard } from 'lucide-react';
import { formatDateKey, formatMonth } from '../../utils/dates';
import { formatCurrency } from '../../utils/formatters';

const trendAppearance = {
    up: { icon: ArrowUpRight, style: 'bg-emerald-400/15 text-emerald-200 ring-emerald-300/25' },
    down: { icon: ArrowDownRight, style: 'bg-rose-400/15 text-rose-200 ring-rose-300/25' },
    steady: { icon: Minus, style: 'bg-slate-300/15 text-slate-200 ring-slate-300/25' }
};

function NetWorthChange({ change, previousMonth }) {
    const { icon: Icon, style } = trendAppearance[change > 0 ? 'up' : change < 0 ? 'down' : 'steady'];
    return (
        <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-300">
            <span className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold ring-1 ring-inset ${style}`}>
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="[overflow-wrap:anywhere]">{change === 0 ? 'Bằng' : `${change > 0 ? 'Tăng' : 'Giảm'} ${formatCurrency(Math.abs(change))}`}</span>
            </span>
            <span>{change !== 0 && 'so với '}tháng {formatMonth(previousMonth)}</span>
        </p>
    );
}

const totals = [
    { key: 'assets', label: 'Tổng tài sản', icon: Wallet, style: 'text-emerald-200 bg-emerald-300/[0.08] ring-emerald-200/20' },
    { key: 'debt', label: 'Tổng nợ', icon: CreditCard, style: 'text-amber-200 bg-amber-300/[0.08] ring-amber-200/20' }
];

export default function NetWorthOverview({ month, currentMonth, snapshot, previous, showMonth, isOffline, onEdit, onDeleteEmpty }) {
    const change = snapshot?.netWorth != null && previous?.netWorth != null ? snapshot.netWorth - previous.netWorth : null;

    return (
        <header className="relative isolate overflow-hidden rounded-[28px] bg-[#0c232e] p-4 text-slate-100 shadow-lg shadow-slate-900/10 dark:shadow-slate-950/50 sm:p-7">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_100%_10%,#155e63_0%,transparent_62%),radial-gradient(ellipse_at_10%_100%,#123843_0%,transparent_58%)]" />
            <div aria-hidden="true" className="pointer-events-none absolute -right-28 -top-32 -z-10 h-96 w-96 rounded-full border border-teal-200/10 shadow-[0_0_0_24px_#99f6e410,0_0_0_48px_#99f6e40b,0_0_0_72px_#99f6e406]" />
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <div className="rounded-2xl bg-teal-200/15 p-2.5 text-teal-200 ring-1 ring-inset ring-teal-200/30">
                        <LineChart className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <h1 className="text-lg font-bold tracking-tight text-teal-50 sm:text-xl">Tài sản ròng</h1>
                </div>
                {showMonth && snapshot && (
                    <p className="inline-flex items-center gap-2 rounded-xl bg-slate-950/30 px-3 py-2 text-xs font-semibold text-teal-100 ring-1 ring-inset ring-teal-100/25 sm:text-sm">
                        <Calendar className="h-4 w-4 shrink-0 text-teal-300" aria-hidden="true" />
                        {snapshot.recordedOn ? (
                            <span>Ngày ghi nhận <time dateTime={snapshot.recordedOn}>{formatDateKey(snapshot.recordedOn)}</time></span>
                        ) : 'Chưa chọn ngày ghi nhận'}
                    </p>
                )}
            </div>

            {showMonth && (
                <div className="mt-5 border-t border-teal-100/15 pt-5 sm:mt-7 sm:pt-6">
                    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
                        <div className="min-w-0 flex-1 basis-56">
                            <h2 className="text-sm font-semibold text-teal-200">Tháng {formatMonth(month)}</h2>
                            {snapshot ? (
                                <>
                                    <p className={`mt-1 text-3xl font-bold tracking-tight tabular-nums [overflow-wrap:anywhere] sm:text-5xl ${snapshot.netWorth < 0 ? 'text-rose-200' : 'text-teal-50'}`}>
                                        {snapshot.netWorth == null ? 'Chưa đủ dữ liệu định giá' : formatCurrency(snapshot.netWorth)}
                                    </p>
                                    {change != null && <NetWorthChange change={change} previousMonth={previous.month} />}
                                </>
                            ) : (
                                <>
                                    <p className="mt-1 text-2xl font-bold tracking-tight text-teal-50 sm:text-4xl">
                                        {month === currentMonth ? 'Ghi nhận tài sản tháng này' : 'Tháng này chưa có số liệu'}
                                    </p>
                                    <p className="mt-2 max-w-sm text-sm leading-relaxed text-teal-100/85">
                                        {previous ? `Bạn có thể bắt đầu từ số dư tháng ${formatMonth(previous.month)}.` : 'Ghi lại số dư và một điều đáng nhớ trong tháng.'}
                                    </p>
                                </>
                            )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            {onDeleteEmpty && (
                                <button type="button" disabled={isOffline} onClick={onDeleteEmpty}
                                    className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-rose-200 transition hover:bg-rose-400/15 active:scale-95 disabled:opacity-60">
                                    <Trash2 className="pointer-events-none h-4 w-4" aria-hidden="true" /> Xóa bản ghi trống
                                </button>
                            )}
                            <button type="button" disabled={isOffline} onClick={onEdit}
                                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-300 px-4 py-2.5 text-sm font-bold text-teal-950 shadow-lg shadow-teal-950/30 transition hover:bg-teal-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-200 active:scale-95 disabled:opacity-60">
                                {snapshot ? <Pencil className="pointer-events-none h-4 w-4" aria-hidden="true" /> : <Plus className="pointer-events-none h-5 w-5" aria-hidden="true" />}
                                {snapshot ? 'Chỉnh sửa' : 'Ghi nhận tháng'}
                            </button>
                        </div>
                    </div>
                    {isOffline && <p className="mt-3 text-xs text-amber-200">Kết nối mạng để lưu số liệu tài sản ròng.</p>}
                    {snapshot && (
                        <dl className="mt-5 grid grid-cols-2 gap-2.5 sm:gap-4">
                            {totals.map(({ key, label, icon: Icon, style }) => (
                                <div key={key} className={`min-w-0 rounded-2xl p-3 ring-1 ring-inset sm:p-4 ${style}`}>
                                    <dt className="flex items-center gap-2 text-sm font-medium">
                                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />{label}
                                    </dt>
                                    <dd className="mt-1 text-base font-bold tabular-nums [overflow-wrap:anywhere] sm:text-xl">
                                        {snapshot[key] == null ? 'Chưa đủ dữ liệu' : formatCurrency(snapshot[key])}
                                    </dd>
                                </div>
                            ))}
                        </dl>
                    )}
                </div>
            )}
        </header>
    );
}
