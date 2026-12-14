import { useEffect, useId, useRef, useState } from 'react';
import { Calendar, Check, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { formatDateKey, isDateKey, isMonthKey } from '../../utils/dates';

const modes = {
    month: { label: 'Tháng', option: 'Tháng số liệu' },
    year: { label: 'Năm', option: 'Năm số liệu' },
    day: { label: 'Ngày', option: 'Ngày ghi nhận' }
};
const months = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0'));
const triggerClass = 'inline-flex min-h-[42px] items-center gap-1.5 rounded-[13px] border border-slate-200 px-2.5 text-[13px] shadow-sm transition hover:border-slate-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-500 active:scale-95 disabled:opacity-50 dark:border-slate-700 dark:hover:border-slate-500 min-[375px]:gap-2 min-[375px]:px-3 min-[375px]:text-sm sm:px-4';
const dateInputClass = 'min-h-10 min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-500/25 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';
const optionClass = 'rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 outline-none hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-500 disabled:opacity-35 dark:text-slate-200 dark:hover:bg-slate-700';
const selectedClass = 'bg-teal-50 text-teal-800 dark:bg-teal-400/15 dark:text-teal-200';

function periodLabel(mode, value) {
    if (mode === 'month') return `Tháng ${Number(value.slice(5, 7))} năm ${value.slice(0, 4)}`;
    if (mode === 'year') return `Năm ${value}`;
    return formatDateKey(value);
}

export default function NetWorthPeriodFilter({ mode, value, today, disabled, onModeChange, onChange }) {
    const [open, setOpen] = useState(null);
    const [draft, setDraft] = useState('');
    const popoverId = useId();
    const container = useRef(null);
    const modeTrigger = useRef(null);
    const valueTrigger = useRef(null);
    const currentMonth = today.slice(0, 7);
    const currentYear = Number(today.slice(0, 4));
    const draftYear = Number(draft);
    const validYear = Number.isInteger(draftYear) && draftYear >= 1000 && draftYear <= currentYear;

    useEffect(() => {
        if (!open) return;
        const onPointerDown = (event) => {
            if (!container.current?.contains(event.target)) setOpen(null);
        };
        document.addEventListener('pointerdown', onPointerDown);
        return () => document.removeEventListener('pointerdown', onPointerDown);
    }, [open]);

    const close = () => {
        (open === 'mode' ? modeTrigger : valueTrigger).current?.focus();
        setOpen(null);
    };

    const toggle = (part) => {
        if (part === 'value') setDraft(mode === 'day' ? value : value.slice(0, 4));
        setOpen(open === part ? null : part);
    };

    const chooseValue = (nextValue) => {
        onChange(nextValue);
        close();
    };

    return (
        <div ref={container} className="relative flex flex-wrap items-center gap-1.5 min-[375px]:gap-2"
            onKeyDown={(event) => {
                if (open && event.key === 'Escape') {
                    event.stopPropagation();
                    close();
                }
            }}>
            <button ref={modeTrigger} type="button" disabled={disabled} aria-label={`Kiểu lọc: ${modes[mode].label}`}
                aria-expanded={open === 'mode'} aria-controls={open === 'mode' ? popoverId : undefined}
                onClick={() => toggle('mode')}
                className={`${triggerClass} bg-slate-100 font-semibold text-slate-600 dark:bg-[#222e40] dark:text-slate-300`}>
                {modes[mode].label}
                <Calendar className="pointer-events-none h-4 w-4 shrink-0 text-slate-800 dark:text-slate-100" aria-hidden="true" />
                <ChevronDown className="pointer-events-none h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            </button>

            {open === 'mode' && !disabled && (
                <div id={popoverId} className="absolute left-0 top-full z-40 mt-2 grid w-48 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-800">
                    {Object.entries(modes).map(([key, { option }]) => (
                        <button key={key} type="button" aria-pressed={mode === key}
                            onClick={() => { onModeChange(key); close(); }}
                            className={`flex items-center justify-between text-left ${optionClass} ${mode === key ? selectedClass : ''}`}>
                            {option}
                            {mode === key && <Check className="pointer-events-none h-4 w-4" aria-hidden="true" />}
                        </button>
                    ))}
                </div>
            )}

            <button ref={valueTrigger} type="button" disabled={disabled} aria-expanded={open === 'value'}
                aria-controls={open === 'value' ? popoverId : undefined} onClick={() => toggle('value')}
                className={`${triggerClass} bg-white font-bold text-slate-900 dark:bg-[#1c2738] dark:text-slate-50`}>
                {periodLabel(mode, value)}
                <ChevronDown className="pointer-events-none h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            </button>

            {open === 'value' && !disabled && (
                <div id={popoverId} className="absolute left-0 top-full z-40 mt-2 w-72 max-w-full space-y-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-xl dark:border-slate-700 dark:bg-slate-800 sm:left-24">
                    {mode === 'month' ? (
                        <>
                            <div className="flex items-center justify-between gap-2">
                                <button type="button" aria-label="Năm trước" disabled={!validYear || draftYear <= 1000}
                                    className={`${optionClass} px-2`} onClick={() => setDraft(String(draftYear - 1))}>
                                    <ChevronLeft className="pointer-events-none h-5 w-5" aria-hidden="true" />
                                </button>
                                <input type="number" aria-label="Năm của tháng cần xem" min={1000} max={currentYear} value={draft}
                                    onChange={(event) => setDraft(event.target.value)} className={`${dateInputClass} w-24 text-center font-bold`} />
                                <button type="button" aria-label="Năm sau" disabled={!validYear || draftYear >= currentYear}
                                    className={`${optionClass} px-2`} onClick={() => setDraft(String(draftYear + 1))}>
                                    <ChevronRight className="pointer-events-none h-5 w-5" aria-hidden="true" />
                                </button>
                            </div>
                            <div className="grid grid-cols-3 gap-1">
                                {months.map((month) => {
                                    const key = `${draftYear}-${month}`;
                                    const enabled = validYear && isMonthKey(key) && key <= currentMonth;
                                    return (
                                        <button key={month} type="button" disabled={!enabled} aria-pressed={key === value}
                                            onClick={() => chooseValue(key)} className={`${optionClass} px-1 ${key === value ? selectedClass : ''}`}>
                                            Tháng {Number(month)}
                                        </button>
                                    );
                                })}
                            </div>
                            <button type="button" onClick={() => chooseValue(currentMonth)} className={`${optionClass} w-full border-t border-slate-200 dark:border-slate-600`}>
                                Tháng hiện tại
                            </button>
                        </>
                    ) : (
                        <form className="grid gap-2" onSubmit={(event) => {
                            event.preventDefault();
                            if (mode === 'year' && validYear) chooseValue(String(draftYear));
                            if (mode === 'day' && isDateKey(draft) && draft <= today) chooseValue(draft);
                        }}>
                            <label className="grid gap-1.5 text-sm font-semibold text-slate-700 dark:text-slate-200">
                                {mode === 'year' ? 'Chọn năm số liệu' : 'Chọn ngày ghi nhận'}
                                {mode === 'year' ? (
                                    <input type="number" min={1000} max={currentYear} required value={draft}
                                        onChange={(event) => setDraft(event.target.value)} className={dateInputClass} />
                                ) : (
                                    <input type="date" min="1000-01-01" max={today} required value={draft}
                                        onChange={(event) => setDraft(event.target.value)} className={dateInputClass} />
                                )}
                            </label>
                            <button type="submit" className="rounded-xl bg-teal-700 px-3 py-2 text-sm font-bold text-white hover:bg-teal-800 dark:bg-teal-300 dark:text-teal-950 dark:hover:bg-teal-200">Áp dụng</button>
                        </form>
                    )}
                </div>
            )}
        </div>
    );
}
