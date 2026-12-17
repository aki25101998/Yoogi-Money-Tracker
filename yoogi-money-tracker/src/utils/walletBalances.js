export function calculateWalletBalances(wallets, transactions) {
    const balances = new Map(wallets.map(wallet => [wallet.id, { ...wallet, balance: Number(wallet.initialBalance) || 0 }]));
    for (const transaction of transactions) {
        const amount = Number(transaction.amount) || 0;
        const source = balances.get(transaction.walletId);
        switch (transaction.type) {
            case 'income':
            case 'loan_repaid':
                if (source) source.balance += amount;
                break;
            case 'expense':
            case 'loan_given':
            case 'installment_repaid':
                if (source) source.balance -= amount;
                break;
            case 'transfer': {
                const destination = balances.get(transaction.transferTo);
                if (source) source.balance -= amount;
                if (destination) destination.balance += amount;
                break;
            }
        }
    }
    return Array.from(balances.values());
}
