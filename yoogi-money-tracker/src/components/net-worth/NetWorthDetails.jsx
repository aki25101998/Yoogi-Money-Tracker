import { BookOpen, Pencil, Plus } from 'lucide-react';
import { formatCurrency } from '../../utils/formatters';
import { fieldGroups, fieldStyles, panelClass } from './netWorthStyles';
import { NetWorthQuote, NetWorthQuoteSource } from './NetWorthAssetInputs';
import { getLinkedWalletCash, getNetWorthAmounts, getNetWorthCoinHoldings, getNetWorthGoldType, getNetWorthModes, netWorthCoinAsset } from '../../utils/netWorth';

export function NetWorthNote({ note, isOffline, onEdit }) {
    return (
        <section className="rounded-3xl border border-amber-200 bg-amber-50 p-4 shadow-sm dark:border-amber-300/20 dark:bg-[#2d2926] sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="flex items-center gap-2.5 font-bold text-amber-950 dark:text-amber-100">
                    <span className="rounded-xl bg-amber-200/70 p-2 text-amber-900 dark:bg-amber-300/15 dark:text-amber-300">
                        <BookOpen className="h-4 w-4" aria-hidden="true" />
                    </span>
                    Ghi chú tháng
                </h2>
                <button type="button" onClick={onEdit} disabled={isOffline}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl px-2.5 text-sm font-semibold text-amber-900 transition hover:bg-amber-200/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-700 active:scale-95 disabled:opacity-50 dark:text-amber-200 dark:hover:bg-amber-300/15 dark:focus-visible:outline-amber-300">
                    {note ? <Pencil className="pointer-events-none h-4 w-4" aria-hidden="true" /> : <Plus className="pointer-events-none h-4 w-4" aria-hidden="true" />}
                    {note ? 'Sửa ghi chú' : 'Viết ghi chú'}
                </button>
            </div>
            <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-amber-950/90 [overflow-wrap:anywhere] dark:text-amber-100/85">
                {note || 'Điều gì làm tài sản ròng thay đổi trong tháng này?'}
            </p>
        </section>
    );
}

export function NetWorthBreakdown({ snapshot, quotes, walletBalances, isPastMonth }) {
    const amounts = getNetWorthAmounts(snapshot, quotes, getLinkedWalletCash(snapshot, walletBalances, isPastMonth));
    const modes = getNetWorthModes(snapshot);
    const goldType = getNetWorthGoldType(snapshot.goldType);
    return (
        <section className={`${panelClass} space-y-4 p-4 sm:p-5`}>
            <h2 className="font-bold text-slate-900 dark:text-slate-100">Chi tiết tài sản và nợ</h2>
            {fieldGroups.map(group => ({ ...group, fields: group.fields.filter(({ key }) => key in amounts) }))
                .filter(({ fields }) => fields.length > 0).map(({ title, fields, accent }) => (
                <div key={title}>
                    <h3 className={`mb-2 text-xs font-bold uppercase tracking-wider ${accent}`}>{title}</h3>
                    <dl className="grid gap-2 sm:grid-cols-2">
                        {fields.map(({ key, label }) => {
                            const { icon: Icon, badge, amount } = fieldStyles[key];
                            return (
                                <div key={key} className="min-w-0 rounded-2xl border border-slate-100 bg-slate-50/80 p-2.5 dark:border-slate-700/50 dark:bg-slate-900/35">
                                    <dt className="flex items-center gap-2.5 text-sm leading-tight text-slate-700 dark:text-slate-200">
                                        <span className={`shrink-0 rounded-xl p-2 ${badge}`}><Icon className="h-4 w-4" aria-hidden="true" /></span>{label}
                                    </dt>
                                    <dd className={`mt-1 space-y-1 pl-[42px] font-bold tabular-nums [overflow-wrap:anywhere] ${amount}`}>
                                        <p>{amounts[key] == null ? 'Chưa đủ dữ liệu' : formatCurrency(amounts[key])}</p>
                                        {key === 'cash' && modes.cash === 'wallets' && (
                                            <p className="text-xs font-normal">{snapshot.cashClosedAt ? 'Đã chốt số dư ví' : 'Số dư từ ví liên kết'}</p>
                                        )}
                                        {key === 'goldValue' && modes.goldValue === 'quantity' && (
                                            <div className="font-normal">
                                                <p className="text-xs">{goldType.label} · {Number(snapshot.goldChi || 0).toLocaleString('vi-VN', { maximumFractionDigits: 4 })} chỉ</p>
                                                <NetWorthQuote quote={quotes?.[goldType.id]} unit="chỉ" goldType={goldType} isPastMonth={isPastMonth} />
                                                <NetWorthQuoteSource goldType={goldType} />
                                            </div>
                                        )}
                                        {key === 'crypto' && modes.crypto === 'quantity' && (
                                            <div className="space-y-1 font-normal">
                                                {getNetWorthCoinHoldings(snapshot).map(coin => (
                                                    <div key={coin.id}>
                                                        <p className="text-xs font-semibold">{String(coin.quantity).replace('.', ',')} {coin.symbol}</p>
                                                        <NetWorthQuote quote={quotes?.[netWorthCoinAsset(coin.id)]} unit={coin.symbol} isPastMonth={isPastMonth} />
                                                    </div>
                                                ))}
                                                <NetWorthQuoteSource />
                                            </div>
                                        )}
                                    </dd>
                                </div>
                            );
                        })}
                    </dl>
                </div>
            ))}
        </section>
    );
}
