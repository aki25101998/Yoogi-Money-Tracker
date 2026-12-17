import { formatCurrency } from '../../utils/formatters';
import { getNetWorthMarketValue, NET_WORTH_MARKET_ASSETS } from '../../utils/netWorth';

const quoteDate = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short'
});
const quantityFormat = new Intl.NumberFormat('vi-VN', { useGrouping: false, maximumFractionDigits: 8 });

export function NetWorthMarketAssets({ values, quotes, isPastMonth, onChange, disabled }) {
    const assets = onChange ? NET_WORTH_MARKET_ASSETS : NET_WORTH_MARKET_ASSETS.filter(({ key }) => values[key] > 0);
    if (!assets.length) return null;

    return (
        <section aria-label="Tài sản định giá tự động" className="space-y-2">
            <h3 className="text-sm font-bold text-teal-900 dark:text-teal-200">Định giá tự động</h3>
            <div className="grid gap-2 sm:grid-cols-2">
                {assets.map(({ key, asset, label, unit, decimals, url, source }) => {
                    const quote = quotes?.[asset];
                    const quantity = values[key];
                    const amount = getNetWorthMarketValue(quantity, decimals, quote);
                    const title = `${label} (${unit})`;
                    return (
                        <div key={key} className="min-w-0 space-y-2 rounded-2xl border border-teal-200 bg-teal-50/60 p-3 dark:border-teal-400/25 dark:bg-teal-400/10">
                            {onChange ? (
                                <>
                                    <label htmlFor={`net-worth-${key}`} className="block text-sm font-semibold text-slate-800 dark:text-slate-200">{title}</label>
                                    <input id={`net-worth-${key}`} type="text" inputMode="decimal" maxLength={15} placeholder="0"
                                        value={typeof quantity === 'number' ? quantityFormat.format(quantity) : quantity ?? ''}
                                        disabled={disabled} onChange={event => onChange(key, event.target.value)}
                                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold tabular-nums text-teal-900 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/25 dark:border-slate-600 dark:bg-slate-900 dark:text-teal-100" />
                                </>
                            ) : (
                                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                                    {label} · {quantityFormat.format(quantity)} {unit}
                                </p>
                            )}
                            {quote && (
                                <p className="text-xs text-slate-600 dark:text-slate-300">
                                    {asset === 'gold' ? 'Giá mua vào tại TP.HCM · ' : ''}{formatCurrency(quote.priceVnd)}/{unit}
                                </p>
                            )}
                            {amount != null && (!onChange || amount > 0) && (
                                <p className="font-bold tabular-nums text-teal-900 dark:text-teal-100">{formatCurrency(amount)}</p>
                            )}
                            <p className="text-xs text-slate-600 dark:text-slate-300">
                                {quote?.closedAt ? 'Đã chốt' : isPastMonth ? 'Đang chờ giá chốt' : quote ? 'Giá gần nhất' : 'Đang chờ báo giá'}
                                {quote && <> · <time dateTime={quote.quotedAt}>{quoteDate.format(new Date(quote.quotedAt))}</time></>}
                            </p>
                            <a href={url} target="_blank" rel="noreferrer" className="inline-block text-xs font-semibold text-teal-800 underline dark:text-teal-200">
                                Dữ liệu {source}
                            </a>
                        </div>
                    );
                })}
            </div>
        </section>
    );
}
