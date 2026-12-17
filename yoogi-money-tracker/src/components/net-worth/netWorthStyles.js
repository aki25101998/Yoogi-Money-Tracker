import { Bitcoin, CreditCard, Layers, Receipt, ShieldCheck, Wallet, createLucideIcon } from 'lucide-react';
import { NET_WORTH_FIELDS } from '../../utils/netWorth';

const GoldBar = createLucideIcon('GoldBar', [
    ['path', { d: 'M8 6h8l4 5 2 7H2l2-7 4-5Z', key: 'outline' }],
    ['path', { d: 'M4 11h16', key: 'edge' }]
]);

export const panelClass = 'min-w-0 rounded-3xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-700/70 dark:bg-slate-800';

export const fieldGroups = [
    { title: 'Tài sản', fields: NET_WORTH_FIELDS.slice(0, 5), accent: 'text-teal-800 dark:text-teal-300' },
    { title: 'Các khoản nợ', fields: NET_WORTH_FIELDS.slice(5), accent: 'text-rose-800 dark:text-rose-300' }
];

export const fieldStyles = {
    cash: { icon: Wallet, badge: 'bg-teal-100 text-teal-800 dark:bg-teal-400/15 dark:text-teal-300', amount: 'text-teal-800 dark:text-teal-200' },
    emergencyFund: { icon: ShieldCheck, badge: 'bg-sky-100 text-sky-800 dark:bg-sky-400/15 dark:text-sky-300', amount: 'text-sky-800 dark:text-sky-200' },
    crypto: { icon: Bitcoin, badge: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-400/15 dark:text-indigo-300', amount: 'text-amber-800 dark:text-amber-200' },
    goldValue: { icon: GoldBar, badge: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-400/15 dark:text-yellow-300', amount: 'text-yellow-800 dark:text-yellow-200' },
    otherAssets: { icon: Layers, badge: 'bg-violet-100 text-violet-800 dark:bg-violet-400/15 dark:text-violet-300', amount: 'text-violet-800 dark:text-violet-200' },
    installmentDebt: { icon: CreditCard, badge: 'bg-orange-100 text-orange-800 dark:bg-orange-400/15 dark:text-orange-300', amount: 'text-orange-800 dark:text-orange-200' },
    otherDebt: { icon: Receipt, badge: 'bg-rose-100 text-rose-800 dark:bg-rose-400/15 dark:text-rose-300', amount: 'text-rose-800 dark:text-rose-200' }
};
