import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { searchNetWorthCoins } from '../../services/netWorthQuotes';

const popularCoins = [
    ['bitcoin', 'BTC', 'Bitcoin', '1/thumb/bitcoin.png'],
    ['ethereum', 'ETH', 'Ethereum', '279/thumb/ethereum.png'],
    ['tether', 'USDT', 'Tether', '325/thumb/Tether.png'],
    ['binancecoin', 'BNB', 'BNB', '825/thumb/bnb-icon2_2x.png'],
    ['ripple', 'XRP', 'XRP', '44/thumb/xrp-symbol-white-128.png'],
    ['solana', 'SOL', 'Solana', '4128/thumb/solana.png'],
    ['usd-coin', 'USDC', 'USDC', '6319/thumb/USDC.png'],
    ['dogecoin', 'DOGE', 'Dogecoin', '5/thumb/dogecoin.png'],
    ['cardano', 'ADA', 'Cardano', '975/thumb/cardano.png']
].map(([id, symbol, name, logoPath]) => ({ id, symbol, name, logo: `https://coin-images.coingecko.com/coins/images/${logoPath}` }));

function CoinLogo({ logo, symbol }) {
    const [failedLogo, setFailedLogo] = useState(null);
    return (
        <span aria-hidden="true" className="grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-full bg-slate-100 text-[10px] font-bold text-slate-700 ring-1 ring-inset ring-slate-200 dark:bg-slate-700 dark:text-slate-200 dark:ring-slate-600">
            {logo && failedLogo !== logo ? (
                <img src={logo} alt="" width={24} height={24} decoding="async" referrerPolicy="no-referrer"
                    onError={() => setFailedLogo(logo)} className="h-6 w-6 rounded-full object-contain" />
            ) : symbol.slice(0, 2)}
        </span>
    );
}

export default function NetWorthCoinPicker({ selected, onAdd }) {
    const [isOpen, setIsOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [search, setSearch] = useState(null);
    const [activeIndex, setActiveIndex] = useState(-1);
    const container = useRef(null);
    const listId = useId();
    const term = query.trim();

    useEffect(() => {
        if (!term || !isOpen) return;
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
    }, [term, isOpen]);

    useEffect(() => {
        if (!isOpen) return;
        const dismiss = event => {
            if (!container.current?.contains(event.target)) {
                setIsOpen(false);
                setActiveIndex(-1);
            }
        };
        document.addEventListener('pointerdown', dismiss);
        return () => document.removeEventListener('pointerdown', dismiss);
    }, [isOpen]);

    const latest = search?.term === term ? search : null;
    const options = (term ? latest?.results ?? [] : popularCoins).filter(({ id }) => !selected.some(coin => coin.id === id));
    const activeId = isOpen && options[activeIndex] ? `${listId}-${options[activeIndex].id}` : undefined;
    useEffect(() => {
        if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
    }, [activeId]);

    const close = () => {
        setIsOpen(false);
        setActiveIndex(-1);
    };

    const addCoin = coin => {
        onAdd(coin);
        setQuery('');
        close();
    };

    const handleKeyDown = event => {
        switch (event.key) {
            case 'ArrowDown':
            case 'ArrowUp':
                event.preventDefault();
                setIsOpen(true);
                if (options.length) {
                    setActiveIndex(current => event.key === 'ArrowDown'
                        ? (current + 1) % options.length
                        : current <= 0 ? options.length - 1 : current - 1);
                }
                break;
            case 'Enter':
                event.preventDefault();
                if (isOpen && options.length) addCoin(options[activeIndex] ?? options[0]);
                else setIsOpen(true);
                break;
            case 'Escape':
                if (isOpen) {
                    event.stopPropagation();
                    close();
                }
                break;
        }
    };

    const emptyMessage = !term ? 'Bạn đã thêm các coin gợi ý. Nhập tên hoặc mã để tìm thêm.'
        : latest?.error ? 'Tìm kiếm tạm gián đoạn. Vui lòng thử lại.'
            : !latest ? 'Đang tìm…'
                : latest.results.length ? 'Bạn đã thêm các coin phù hợp.' : 'Không tìm thấy coin.';

    return (
        <div ref={container} className="relative" onBlur={event => {
            if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close();
        }}>
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-slate-500 dark:text-slate-300" />
            <input type="text" role="combobox" aria-label="Chọn coin để thêm" aria-autocomplete="list"
                aria-expanded={isOpen} aria-controls={isOpen ? listId : undefined} aria-activedescendant={activeId} autoComplete="off"
                placeholder={isOpen ? 'Tìm theo tên hoặc mã coin' : 'Chọn coin để thêm'} value={query}
                onFocus={() => setIsOpen(true)} onClick={() => setIsOpen(true)} onKeyDown={handleKeyDown}
                onChange={event => { setQuery(event.target.value); setActiveIndex(-1); setIsOpen(true); }}
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-9 text-sm font-semibold text-slate-900 outline-none placeholder:font-medium placeholder:text-slate-600 focus:border-teal-600 focus:ring-2 focus:ring-teal-500/25 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-300 dark:focus:border-teal-400" />
            <ChevronDown aria-hidden="true" className={`pointer-events-none absolute right-3 top-3.5 h-4 w-4 text-slate-500 transition-transform dark:text-slate-300 ${isOpen ? 'rotate-180' : ''}`} />
            {isOpen && (
                <ul id={listId} role="listbox" aria-label="Danh sách coin"
                    className="absolute inset-x-0 top-full z-40 mt-1 max-h-64 space-y-0.5 overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-600 dark:bg-slate-800">
                    {options.map((coin, index) => (
                        <li key={coin.id} id={`${listId}-${coin.id}`} role="option" aria-selected={index === activeIndex}
                            onMouseDown={event => event.preventDefault()} onClick={() => addCoin(coin)}
                            className={`flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-slate-900 hover:bg-teal-50 dark:text-slate-100 dark:hover:bg-teal-400/15 ${index === activeIndex ? 'bg-teal-50 dark:bg-teal-400/15' : ''}`}>
                            <CoinLogo logo={coin.logo} symbol={coin.symbol} />
                            <span className="min-w-0 flex-1 truncate font-semibold">{coin.name}</span>
                            <span className="max-w-[35%] truncate text-xs font-medium text-slate-600 dark:text-slate-300">{coin.symbol}</span>
                        </li>
                    ))}
                    {!options.length && (
                        <li role="presentation" className="px-3 py-2 text-sm text-slate-600 dark:text-slate-300">
                            <span role="status">{emptyMessage}</span>
                        </li>
                    )}
                </ul>
            )}
        </div>
    );
}
