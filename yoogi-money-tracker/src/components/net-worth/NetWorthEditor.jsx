import { useEffect, useRef, useState } from 'react';
import { BookOpen, Calendar, ClipboardCopy, Loader2, Save, Trash2 } from 'lucide-react';
import { formatCurrency } from '../../utils/formatters';
import { formatMonth } from '../../utils/dates';
import { getLinkedWalletCash, getNetWorthCoinHoldings, getNetWorthDate, getNetWorthGoldType, getNetWorthModes, getNetWorthTotals, hasNetWorthField, isEmptyNetWorthSnapshot, NET_WORTH_FIELDS } from '../../utils/netWorth';
import { fieldGroups, fieldStyles, panelClass } from './netWorthStyles';
import { NetWorthCoinInput, NetWorthGoldInput, NetWorthInputModes, NetWorthVndInput, NetWorthWalletInput } from './NetWorthAssetInputs';
import { useNetWorthQuotePreview } from '../../hooks/useNetWorthMarket';

const NetWorthEditor = ({ month, today, snapshot, previous, quotes, wallets, walletBalances, onPreview, estimatedInstallmentDebt, focusNote, onSave, onCancel, onDelete }) => {
    const isPastMonth = month < today.slice(0, 7);
    const [values, setValues] = useState(() => ({
        disabledFields: previous?.disabledFields,
        coinMode: previous?.coinMode,
        goldMode: previous?.goldMode,
        goldType: previous?.goldType,
        ...(!isPastMonth && { cashMode: previous?.cashMode, cashWalletIds: previous?.cashWalletIds }),
        ...snapshot,
        recordedOn: snapshot ? snapshot.recordedOn ?? '' : today
    }));
    const [isSaving, setIsSaving] = useState(false);
    const [error, setError] = useState('');
    const modes = getNetWorthModes(values);
    const goldType = getNetWorthGoldType(values.goldType);
    const coinIds = modes.crypto === 'quantity' && hasNetWorthField(values, 'crypto')
        ? getNetWorthCoinHoldings(values).map(({ id }) => id) : [];
    const goldAsset = modes.goldValue === 'quantity' && hasNetWorthField(values, 'goldValue') ? goldType.id : null;
    useNetWorthQuotePreview(isPastMonth ? null : month, coinIds, goldAsset, onPreview);
    const totals = getNetWorthTotals(values, quotes, getLinkedWalletCash(values, walletBalances, isPastMonth));
    const noteInput = useRef(null);
    const change = (key, value) => setValues(current => ({ ...current, [key]: value }));
    const changeMode = (field, mode) => {
        const keys = { cash: 'cashMode', crypto: 'coinMode', goldValue: 'goldMode' };
        if (mode !== modes[field] || (field === 'crypto' && values.coinMode == null && Number(values.crypto) > 0 && coinIds.length)) {
            change(keys[field], mode);
        }
    };
    const copyPrevious = () => setValues(current => ({
        ...current,
        ...Object.fromEntries([...NET_WORTH_FIELDS.map(({ key }) => key), 'goldChi', 'bitcoin', 'coinHoldings']
            .map(key => [key, current[key] ?? previous[key]]))
    }));

    useEffect(() => {
        if (focusNote) noteInput.current?.focus();
    }, [focusNote]);

    const save = async (event) => {
        event.preventDefault();
        if (isSaving) return;
        setError('');
        if (onDelete && isEmptyNetWorthSnapshot(values)) {
            onDelete();
            return;
        }
        setIsSaving(true);
        try {
            if (values.cashMode === 'wallets' && month < getNetWorthDate().slice(0, 7) &&
                (snapshot?.cashMode !== 'wallets' || JSON.stringify(values.cashWalletIds) !== JSON.stringify(snapshot.cashWalletIds))) {
                throw new Error('Tháng đã kết thúc. Hãy mở tháng hiện tại để thay đổi ví liên kết.');
            }
            await onSave(values);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Chưa lưu được số liệu. Vui lòng thử lại.');
        } finally {
            setIsSaving(false);
        }
    };

    const noteField = (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-300/20 dark:bg-[#2d2926] sm:p-4">
            <label htmlFor="net-worth-note" className="mb-2 flex items-center gap-2 text-sm font-bold text-amber-950 dark:text-amber-100">
                <BookOpen className="h-4 w-4 text-amber-700 dark:text-amber-300" aria-hidden="true" /> Ghi chú tháng
            </label>
            <textarea ref={noteInput} id="net-worth-note" rows={3} maxLength={2000} disabled={isSaving} value={values.note ?? ''}
                onChange={(e) => setValues(current => ({ ...current, note: e.target.value }))}
                placeholder="Điều gì làm tài sản ròng thay đổi trong tháng này?"
                className="block w-full scroll-mt-24 rounded-xl border border-amber-200 bg-white/80 px-3 py-2.5 text-sm leading-relaxed text-amber-950 outline-none placeholder:text-amber-900/65 focus:border-amber-600 focus:ring-2 focus:ring-amber-500/30 dark:border-amber-300/25 dark:bg-slate-950/30 dark:text-amber-100 dark:placeholder:text-amber-200/65" />
        </div>
    );

    return (
        <form onSubmit={save} className={`${panelClass} space-y-5 p-4 sm:p-6`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h2 className="text-xl font-bold tracking-tight text-teal-900 dark:text-teal-100">{snapshot ? 'Chỉnh sửa' : 'Ghi nhận'} tháng {formatMonth(month)}</h2>
                </div>
                {!snapshot && previous && (
                    <button type="button" disabled={isSaving} onClick={copyPrevious} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 text-sm font-semibold text-teal-900 transition hover:bg-teal-100 active:scale-95 dark:border-teal-400/25 dark:bg-teal-400/10 dark:text-teal-200 dark:hover:bg-teal-400/20">
                        <ClipboardCopy className="pointer-events-none h-4 w-4" aria-hidden="true" /> Dùng số dư {formatMonth(previous.month)}
                    </button>
                )}
            </div>

            {focusNote && noteField}
            <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50 px-3 py-3 dark:border-sky-400/25 dark:bg-sky-400/10 sm:px-4">
                <div className="min-w-0">
                    <label htmlFor="net-worth-recorded-on" className="flex items-center gap-2 text-sm font-bold text-sky-950 dark:text-sky-100">
                        <Calendar className="h-4 w-4 text-sky-700 dark:text-sky-300" aria-hidden="true" /> Ngày ghi nhận
                    </label>
                    <p id="net-worth-recorded-on-hint" className="mt-1 text-xs text-sky-900/80 dark:text-sky-200">Ngày bạn nhập hoặc chốt số liệu cho tháng này.</p>
                </div>
                <input id="net-worth-recorded-on" type="date" min="1000-01-01" max={today} required={!snapshot}
                    disabled={isSaving} value={values.recordedOn} aria-describedby="net-worth-recorded-on-hint"
                    onChange={(event) => setValues(current => ({ ...current, recordedOn: event.target.value }))}
                    className="min-h-10 max-w-full rounded-xl border border-sky-200 bg-white px-3 py-2 text-sm font-semibold text-sky-950 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-500/25 dark:border-sky-400/30 dark:bg-slate-900 dark:text-sky-100" />
            </div>
            <details className="rounded-2xl border border-slate-200 px-4 py-3 dark:border-slate-700">
                <summary className="min-h-6 cursor-pointer text-sm font-bold text-teal-900 dark:text-teal-100">Tùy chỉnh danh sách</summary>
                <fieldset disabled={isSaving} className="mt-2 grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
                    {NET_WORTH_FIELDS.map(({ key, label }) => (
                        <label key={key} className="flex min-h-9 cursor-pointer items-center gap-2 px-1 text-sm text-slate-700 dark:text-slate-200">
                            <input type="checkbox" checked={hasNetWorthField(values, key)}
                                onChange={event => change('disabledFields', event.target.checked
                                    ? (values.disabledFields ?? []).filter(field => field !== key) : [...(values.disabledFields ?? []), key])}
                                className="h-4 w-4 shrink-0 accent-teal-700" />
                            {label}
                        </label>
                    ))}
                </fieldset>
            </details>
            <div className="grid items-start gap-5 md:grid-cols-2">
                {fieldGroups.map(group => ({ ...group, fields: group.fields.filter(({ key }) => hasNetWorthField(values, key)) }))
                    .filter(({ fields }) => fields.length > 0).map(({ title, fields, accent }) => (
                    <fieldset key={title} disabled={isSaving} className="min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700/60 dark:bg-slate-950/20 sm:p-4">
                        <legend className={`px-1.5 text-xs font-bold uppercase tracking-wider ${accent}`}>{title}</legend>
                        {fields.map(({ key, label, hint }) => {
                            const { icon: Icon, badge, amount } = fieldStyles[key];
                            return (
                                <div key={key} className="space-y-2">
                                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
                                        <span className={`shrink-0 rounded-lg p-1.5 ${badge}`}><Icon className="h-4 w-4" aria-hidden="true" /></span>{label}
                                    </div>
                                    {modes[key] && <NetWorthInputModes label={`Cách nhập ${label}`} mode={modes[key]}
                                        secondMode={key === 'cash' ? 'wallets' : 'quantity'}
                                        secondLabel={key === 'cash' ? 'Liên kết ví' : key === 'goldValue' ? 'Nhập theo chỉ' : 'Nhập theo số lượng'}
                                        disableSecond={key === 'cash' && isPastMonth && snapshot?.cashMode !== 'wallets'}
                                        onChange={mode => changeMode(key, mode)} />}
                                    {key === 'cash' && modes.cash === 'wallets' && (
                                        <NetWorthWalletInput values={values} wallets={wallets} walletBalances={walletBalances} isPastMonth={isPastMonth}
                                            onChange={ids => change('cashWalletIds', ids)} />
                                    )}
                                    {key === 'crypto' && modes.crypto === 'quantity' && (
                                        <NetWorthCoinInput values={values} quotes={quotes} isPastMonth={isPastMonth} onChange={coins => change('coinHoldings', coins)} />
                                    )}
                                    {key === 'goldValue' && modes.goldValue === 'quantity' && (
                                        <NetWorthGoldInput quantity={values.goldChi} goldType={goldType} quote={quotes?.[goldType.id]} isPastMonth={isPastMonth}
                                            onChange={value => change('goldChi', value)} onTypeChange={value => change('goldType', value)} />
                                    )}
                                    {(!modes[key] || modes[key] === 'vnd') && (
                                        <NetWorthVndInput field={key} label={label} value={values[key]} amountClass={amount} onChange={value => change(key, value)} />
                                    )}
                                    {hint && <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">{hint}</p>}
                                    {key === 'installmentDebt' && estimatedInstallmentDebt != null && (
                                        <button type="button" onClick={() => setValues(current => ({ ...current, installmentDebt: estimatedInstallmentDebt }))}
                                            className="mt-2 rounded-xl bg-orange-100 px-3 py-2 text-left text-sm font-semibold text-orange-900 transition hover:bg-orange-200 active:scale-95 dark:bg-orange-400/15 dark:text-orange-200 dark:hover:bg-orange-400/25">
                                            Dùng số dư từ Trả góp · {formatCurrency(estimatedInstallmentDebt)}
                                        </button>
                                    )}
                                </div>
                            );
                        })}
                    </fieldset>
                ))}
            </div>
            {!focusNote && noteField}
            {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-teal-50 px-3 py-3 dark:bg-teal-400/10 sm:px-4">
                <div className="min-w-0 text-sm text-teal-800 dark:text-teal-200">
                    <span>Tài sản ròng</span>
                    <p className={`text-lg font-bold tabular-nums [overflow-wrap:anywhere] ${totals.netWorth < 0 ? 'text-rose-800 dark:text-rose-300' : 'text-teal-950 dark:text-teal-100'}`}>
                        {totals.netWorth == null ? 'Chưa đủ dữ liệu định giá' : formatCurrency(totals.netWorth)}
                    </p>
                </div>
                <div className="flex gap-2">
                    <button type="button" disabled={isSaving} onClick={onCancel} className="min-h-11 rounded-xl px-3 py-2 text-sm font-semibold text-teal-900 transition hover:bg-teal-100 active:scale-95 dark:text-teal-200 dark:hover:bg-teal-400/15">Hủy</button>
                    <button type="submit" disabled={isSaving} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-4 py-2 text-sm font-bold text-white transition hover:bg-teal-800 active:scale-95 disabled:opacity-60 dark:bg-teal-300 dark:text-teal-950 dark:hover:bg-teal-200">
                        {isSaving ? <Loader2 className="pointer-events-none h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="pointer-events-none h-4 w-4" aria-hidden="true" />}
                        {isSaving ? 'Đang lưu…' : 'Lưu tháng'}
                    </button>
                </div>
            </div>
            {onDelete && (
                <div className="flex justify-end">
                    <button type="button" disabled={isSaving} onClick={onDelete}
                        className="inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-rose-700 transition hover:bg-rose-50 active:scale-95 disabled:opacity-50 dark:text-rose-300 dark:hover:bg-rose-400/10">
                        <Trash2 className="pointer-events-none h-4 w-4" aria-hidden="true" /> Xóa bản ghi
                    </button>
                </div>
            )}
        </form>
    );
};

export default NetWorthEditor;
