const dayMs = 86400000;
const calendarDay = date => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / dayMs;

export const advanceRecurringDate = (nextDate, now, unit, value, anchorDay) => {
    const start = new Date(nextDate);
    const interval = Number(value);
    if (!Number.isFinite(+start) || !Number.isFinite(+now)
        || !Number.isSafeInteger(interval) || interval <= 0 || start > now) return null;

    if (unit === 'Phút') {
        const period = interval * 60000;
        const next = new Date(+start + (Math.floor((now - start) / period) + 1) * period);
        return Number.isFinite(+next) ? next : null;
    }

    const isMonthly = unit === 'Tháng' || unit === 'Năm';
    const isDaily = unit === 'Ngày' || unit === 'Tuần';
    if (!isMonthly && !isDaily) return null;

    const period = interval * ({ 'Năm': 12, 'Tuần': 7 }[unit] ?? 1);
    const elapsed = isMonthly
        ? (now.getFullYear() - start.getFullYear()) * 12 + now.getMonth() - start.getMonth()
        : calendarDay(now) - calendarDay(start);
    const day = Number(anchorDay);
    const anchor = Number.isInteger(day) && day >= 1 && day <= 31 ? day : start.getDate();
    const at = periods => {
        const result = new Date(start);
        if (isMonthly) {
            result.setMonth(start.getMonth() + periods * period, 1);
            const days = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
            result.setDate(Math.min(anchor, days));
        } else {
            result.setDate(start.getDate() + periods * period);
        }
        return result;
    };
    const periods = Math.max(1, Math.floor(elapsed / period));
    const candidate = at(periods);
    const result = candidate <= now ? at(periods + 1) : candidate;
    return Number.isFinite(+result) ? result : null;
};

export const getRecurringBatch = (schedule, now) => {
    let due = new Date(schedule.nextDate);
    if (!schedule.nextDate || !Number.isFinite(+due) || due > now) return null;
    const anchorDay = schedule.anchorDay ?? due.getDate();
    const dates = [];
    while (due <= now && dates.length < 100) {
        const next = advanceRecurringDate(due, due, schedule.intervalUnit, schedule.intervalValue, anchorDay);
        if (!next || next <= due) return null;
        dates.push(due.toISOString());
        due = next;
    }
    return { dates, nextDate: due.toISOString(), anchorDay };
};
