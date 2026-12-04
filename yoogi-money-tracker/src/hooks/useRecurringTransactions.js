import { useEffect, useRef } from 'react';
import { getRecurringBatch } from '../utils/recurrence';
import { recordRecurringOccurrences } from '../utils/supabaseHelpers';

export const useRecurringTransactions = (user, recurringTransactions) => {
    const userId = user?.uid;
    const schedules = useRef([]);
    useEffect(() => {
        schedules.current = recurringTransactions;
    }, [recurringTransactions]);

    useEffect(() => {
        if (!userId) return;
        let active = true;
        let running = false;
        const run = async () => {
            if (running) return;
            running = true;
            try {
                const now = new Date();
                for (const schedule of schedules.current) {
                    if (!active) break;
                    if (schedule.status && schedule.status !== 'active') continue;
                    const batch = getRecurringBatch(schedule, now);
                    if (!batch) continue;
                    try {
                        await recordRecurringOccurrences(userId, schedule.id, batch);
                    } catch (error) {
                        console.error('Error executing recurring transactions:', error);
                    }
                }
            } finally {
                running = false;
            }
        };

        run();
        const timer = setInterval(run, 30000);
        return () => {
            active = false;
            clearInterval(timer);
        };
    }, [userId]);
};
