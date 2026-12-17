import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import NetWorthCoinPicker, { NetWorthCoinLogo } from './NetWorthCoinPicker';
import AmountInput from '../ui/AmountInput';
import { loadNetWorthCoinLogos, popularNetWorthCoinLogos } from '../../services/netWorthQuotes';
import { formatCurrency } from '../../utils/formatters';
import { COIN_QUANTITY_DECIMALS, getLinkedWalletCash, getNetWorthCoinHoldings, getNetWorthMarketValue, MAX_NET_WORTH_COINS, NET_WORTH_GOLD_TYPES, netWorthCoinAsset } from '../../utils/netWorth';

const inputClass = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/25 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';
const boxClass = 'space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700';
const statusClass = 'text-xs leading-relaxed text-slate-600 dark:text-slate-300';
const quoteDate = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' });
const unitPrice = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 18 });

export function NetWorthQuote({ quote, unit, isPastMonth, goldType }) {
    return (
        <p className={statusClass}>
            {quote ? (
                <>
                    {goldType && `${goldType.buyLabel} · `}{unitPrice.format(quote.priceVnd)} ₫/{unit}
                    {' · '}{quote.closedAt ? 'Đã chốt' : isPastMonth ? 'Chờ chốt' : 'Giá gần nhất'}
                    {' · '}<time dateTime={quote.quotedAt}>{quoteDate.format(new Date(quote.quotedAt))}</time>
                </>
            ) : isPastMonth ? 'Chưa có giá chốt' : 'Đang chờ báo giá'}
        </p>
    );
}

export function NetWorthQuoteSource({ goldType }) {
    return (
        <a href={goldType?.url ?? 'https://www.coingecko.com/'} target="_blank" rel="noreferrer"
            className="inline-block w-fit text-xs font-semibold text-teal-800 underline dark:text-teal-200">
            {goldType ? `Dữ liệu ${goldType.source}` : 'Dữ liệu CoinGecko'}
        </a>
    );
}

export function NetWorthInputModes({ label, mode, secondMode, secondLabel, onChange, disableSecond }) {
    return (
        <div role="group" aria-label={label} className="flex flex-wrap gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-900/80">
            {[['vnd', 'Nhập theo tiền'], [secondMode, secondLabel]].map(([key, text]) => (
                <button key={key} type="button" aria-pressed={mode === key} disabled={key === secondMode && disableSecond}
                    onClick={() => onChange(key)}
                    className={`min-h-9 flex-1 rounded-md px-2 text-xs font-semibold transition disabled:opacity-45 ${mode === key
                        ? 'bg-white text-teal-900 shadow-sm dark:bg-slate-700 dark:text-teal-100'
                        : 'text-slate-700 hover:bg-white/70 dark:text-slate-300 dark:hover:bg-slate-700/60'}`}>
                    {text}
                </button>
            ))}
        </div>
    );
}

export function NetWorthCoinInput({ values, quotes, isPastMonth, onChange }) {
    const coins = getNetWorthCoinHoldings(values);
    const [logos, setLogos] = useState(() => new Map());
    const missingIds = coins.filter(({ id, logo }) => !logo && !popularNetWorthCoinLogos.has(id) && !logos.has(id))
        .map(({ id }) => id).join(',');

    useEffect(() => {
        if (!missingIds) return;
        const request = new AbortController();
        loadNetWorthCoinLogos(missingIds.split(','), request.signal).then(found => {
            if (!request.signal.aborted) setLogos(current => new Map([...current, ...found]));
        }).catch(() => {
            // The coin symbol remains visible when the logo service is unavailable.
        });
        return () => request.abort();
    }, [missingIds]);

    return (
        <div className="space-y-2">
            {coins.map(coin => {
                const quote = quotes?.[netWorthCoinAsset(coin.id)];
                const amount = getNetWorthMarketValue(coin.quantity, COIN_QUANTITY_DECIMALS, quote);
                const logo = coin.logo ?? popularNetWorthCoinLogos.get(coin.id) ?? logos.get(coin.id);
                return (
                    <div key={coin.id} className={boxClass}>
                        <div className="flex items-center justify-between gap-2">
                            <label htmlFor={`nw-coin-${coin.id}`} className="flex min-w-0 items-center gap-2 text-sm font-semibold [overflow-wrap:anywhere]">
                                <NetWorthCoinLogo logo={logo} symbol={coin.symbol} />
                                <span>{coin.name} ({coin.symbol})</span>
                            </label>
                            <button type="button" aria-label={`Bỏ ${coin.name}`} onClick={() => onChange(coins.filter(item => item.id !== coin.id))}
                                className="rounded-lg p-2 text-slate-600 transition hover:bg-rose-100 hover:text-rose-700 dark:text-slate-300 dark:hover:bg-rose-400/20">
                                <X className="pointer-events-none h-4 w-4" aria-hidden="true" />
                            </button>
                        </div>
                        <input id={`nw-coin-${coin.id}`} type="text" inputMode="decimal" placeholder="Số lượng"
                            value={String(coin.quantity ?? '').replace('.', ',')} className={inputClass}
                            onChange={event => onChange(coins.map(item => item.id === coin.id ? { ...item, quantity: event.target.value || '' } : item))} />
                        <NetWorthQuote quote={quote} unit={coin.symbol} isPastMonth={isPastMonth} />
                        {amount > 0 && <p className="text-sm font-semibold tabular-nums">{formatCurrency(amount)}</p>}
                    </div>
                );
            })}
            {coins.length < MAX_NET_WORTH_COINS && (
                <NetWorthCoinPicker selected={coins} onAdd={coin => onChange([...coins, { ...coin, quantity: '' }])} />
            )}
            <NetWorthQuoteSource />
            {values.coinMode == null && Number(values.crypto) > 0 && coins.length > 0 && (
                <p className={statusClass}>Số tiền đã ghi nhận trước đó · {formatCurrency(values.crypto)}</p>
            )}
        </div>
    );
}

export function NetWorthGoldInput({ quantity, goldType, quote, isPastMonth, onChange, onTypeChange }) {
    const amount = getNetWorthMarketValue(quantity, 4, quote);
    return (
        <div className={boxClass}>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
                <div className="min-w-0 space-y-1.5">
                    <label htmlFor="net-worth-gold-type" className="block text-sm font-semibold">Loại vàng</label>
                    <select id="net-worth-gold-type" value={goldType.id} onChange={event => onTypeChange(event.target.value)}
                        className={`${inputClass} min-h-11 [color-scheme:light] dark:[color-scheme:dark]`}>
                        {NET_WORTH_GOLD_TYPES.map(type => (
                            <option key={type.id} value={type.id} className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100">
                                {type.label}
                            </option>
                        ))}
                    </select>
                </div>
                <div className="min-w-0 space-y-1.5">
                    <label htmlFor="net-worth-gold-chi" className="block text-sm font-semibold">Số chỉ vàng</label>
                    <input id="net-worth-gold-chi" type="text" inputMode="decimal" maxLength={11} placeholder="0" className={`${inputClass} min-h-11`}
                        value={String(quantity ?? '').replace('.', ',')} onChange={event => onChange(event.target.value)} />
                </div>
            </div>
            <NetWorthQuote quote={quote} unit="chỉ" goldType={goldType} isPastMonth={isPastMonth} />
            {amount > 0 && <p className="text-sm font-semibold tabular-nums">{formatCurrency(amount)}</p>}
            <NetWorthQuoteSource goldType={goldType} />
        </div>
    );
}

export function NetWorthWalletInput({ values, wallets, walletBalances, isPastMonth, onChange }) {
    const ids = values.cashWalletIds ?? [];
    const balance = getLinkedWalletCash(values, walletBalances, isPastMonth);
    const choices = [...wallets, ...ids.filter(id => !wallets.some(wallet => wallet.id === id)).map(id => ({ id, name: 'Ví đã xóa' }))];
    return (
        <div className={boxClass}>
            {!isPastMonth && (
                <details>
                    <summary className="cursor-pointer text-sm font-semibold">{ids.length ? `Đã chọn ${ids.length} ví` : 'Chọn ví liên kết'}</summary>
                    <div className="mt-2 max-h-44 space-y-1 overflow-y-auto">
                        {choices.map(({ id, name, icon }) => (
                            <label key={id} className="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg px-2 text-sm hover:bg-slate-200/70 dark:hover:bg-slate-700/60">
                                <input type="checkbox" checked={ids.includes(id)}
                                    onChange={event => onChange(event.target.checked ? [...ids, id] : ids.filter(value => value !== id))}
                                    className="h-4 w-4 shrink-0 accent-teal-700" />
                                <span>{icon} {name}</span>
                            </label>
                        ))}
                        {!choices.length && <p className={statusClass}>Chưa có ví để liên kết.</p>}
                    </div>
                </details>
            )}
            {(ids.length > 0 || isPastMonth) && (
                <p className="text-sm font-semibold tabular-nums">
                    {balance == null ? isPastMonth ? 'Đang chờ chốt số dư ví' : 'Đang tải số dư ví' : formatCurrency(balance)}
                </p>
            )}
        </div>
    );
}

export function NetWorthVndInput({ field, label, value, onChange, amountClass }) {
    return <AmountInput id={`net-worth-${field}`} aria-label={`${label} (VND)`} value={value ?? ''} placeholder="0" onChange={onChange}
        className={`${inputClass} font-semibold tabular-nums ${amountClass}`} />;
}
