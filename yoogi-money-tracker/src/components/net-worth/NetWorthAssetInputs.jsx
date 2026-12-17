import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import AmountInput from '../ui/AmountInput';
import { formatCurrency } from '../../utils/formatters';
import { COIN_QUANTITY_DECIMALS, getLinkedWalletCash, getNetWorthCoinHoldings, getNetWorthMarketValue, MAX_NET_WORTH_COINS, netWorthCoinAsset } from '../../utils/netWorth';
import { searchNetWorthCoins } from '../../services/netWorthQuotes';

const inputClass = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/25 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';
const boxClass = 'space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700';
const statusClass = 'text-xs leading-relaxed text-slate-600 dark:text-slate-300';
const quoteDate = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' });
const unitPrice = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 18 });
const popularCoins = [
    ['bitcoin', 'BTC', 'Bitcoin'], ['ethereum', 'ETH', 'Ethereum'], ['tether', 'USDT', 'Tether'],
    ['binancecoin', 'BNB', 'BNB'], ['ripple', 'XRP', 'XRP'], ['solana', 'SOL', 'Solana'],
    ['usd-coin', 'USDC', 'USDC'], ['dogecoin', 'DOGE', 'Dogecoin'], ['cardano', 'ADA', 'Cardano']
].map(([id, symbol, name]) => ({ id, symbol, name }));

export function NetWorthQuote({ quote, unit, isPastMonth, isGold = false }) {
    return (
        <p className={statusClass}>
            {quote ? (
                <>
                    {isGold && 'Giá mua vào SJC tại TP.HCM · '}{unitPrice.format(quote.priceVnd)} ₫/{unit}
                    {' · '}{quote.closedAt ? 'Đã chốt' : isPastMonth ? 'Chờ chốt' : 'Giá gần nhất'}
                    {' · '}<time dateTime={quote.quotedAt}>{quoteDate.format(new Date(quote.quotedAt))}</time>
                </>
            ) : isPastMonth ? 'Chưa có giá chốt' : 'Đang chờ báo giá'}
        </p>
    );
}

export function NetWorthQuoteSource({ isGold = false }) {
    return (
        <a href={isGold ? 'https://igoldvn.com/' : 'https://www.coingecko.com/'} target="_blank" rel="noreferrer"
            className="inline-block w-fit text-xs font-semibold text-teal-800 underline dark:text-teal-200">
            {isGold ? 'Dữ liệu: iGold' : 'Dữ liệu CoinGecko'}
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

function CoinDropdown({ selected, onAdd }) {
    const [query, setQuery] = useState('');
    const [search, setSearch] = useState(null);
    const term = query.trim();
    useEffect(() => {
        if (!term) return;
        const request = new AbortController();
        const timer = setTimeout(async () => {
            try {
                const results = await searchNetWorthCoins(term, request.signal);
                if (!request.signal.aborted) setSearch({ term, results });
            } catch {
                if (!request.signal.aborted) setSearch({ term, error: true });
            }
        }, 350);
        return () => { clearTimeout(timer); request.abort(); };
    }, [term]);

    const latest = search?.term === term ? search : null;
    const options = (term ? latest?.results ?? [] : popularCoins).filter(({ id }) => !selected.some(coin => coin.id === id));
    const placeholder = !term || options.length ? 'Chọn coin để thêm' : latest?.error ? 'Tìm kiếm tạm gián đoạn' : latest ? 'Không tìm thấy coin' : 'Đang tìm…';
    return (
        <div className="grid gap-2 sm:grid-cols-2">
            <input type="search" aria-label="Tìm coin theo tên hoặc mã" placeholder="Tìm theo tên hoặc mã coin"
                value={query} onChange={event => setQuery(event.target.value)} className={inputClass} />
            <select aria-label="Chọn coin để thêm" value="" disabled={!options.length} className={inputClass}
                onChange={event => { onAdd(options.find(coin => coin.id === event.target.value)); setQuery(''); }}>
                <option value="" disabled>{placeholder}</option>
                {options.map(coin => <option key={coin.id} value={coin.id}>{coin.name} ({coin.symbol})</option>)}
            </select>
        </div>
    );
}

export function NetWorthCoinInput({ values, quotes, isPastMonth, onChange }) {
    const coins = getNetWorthCoinHoldings(values);
    return (
        <div className="space-y-2">
            {coins.map(coin => {
                const quote = quotes?.[netWorthCoinAsset(coin.id)];
                const amount = getNetWorthMarketValue(coin.quantity, COIN_QUANTITY_DECIMALS, quote);
                return (
                    <div key={coin.id} className={boxClass}>
                        <div className="flex items-center justify-between gap-2">
                            <label htmlFor={`nw-coin-${coin.id}`} className="text-sm font-semibold [overflow-wrap:anywhere]">{coin.name} ({coin.symbol})</label>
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
            {coins.length < MAX_NET_WORTH_COINS && <CoinDropdown selected={coins} onAdd={coin => onChange([...coins, { ...coin, quantity: '' }])} />}
            {coins.length > 0 && <NetWorthQuoteSource />}
            {values.coinMode == null && Number(values.crypto) > 0 && coins.length > 0 && (
                <p className={statusClass}>Số tiền đã ghi nhận trước đó · {formatCurrency(values.crypto)}</p>
            )}
        </div>
    );
}

export function NetWorthGoldInput({ quantity, quote, isPastMonth, onChange }) {
    const amount = getNetWorthMarketValue(quantity, 4, quote);
    return (
        <div className={boxClass}>
            <label htmlFor="net-worth-gold-chi" className="text-sm font-semibold">Số chỉ vàng</label>
            <input id="net-worth-gold-chi" type="text" inputMode="decimal" maxLength={11} placeholder="0" className={inputClass}
                value={String(quantity ?? '').replace('.', ',')} onChange={event => onChange(event.target.value)} />
            <NetWorthQuote quote={quote} unit="chỉ" isGold isPastMonth={isPastMonth} />
            {amount > 0 && <p className="text-sm font-semibold tabular-nums">{formatCurrency(amount)}</p>}
            <NetWorthQuoteSource isGold />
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
