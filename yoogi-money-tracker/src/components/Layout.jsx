import React from 'react';
import {
    LayoutDashboard,
    CreditCard,
    Settings,
    ArrowRightLeft,
    LogOut,
    Moon,
    Sun,
    User,
    ChevronLeft,
    ChevronRight,
    Users,
    Clock,
    CalendarCheck,
    LineChart,
    WifiOff
} from 'lucide-react';

const VersionHistorySidebar = React.lazy(() => import('./VersionHistorySidebar'));

const NAV_ITEMS = [
    { id: 'dashboard', label: 'Tổng quan', icon: LayoutDashboard },
    { id: 'daily-discipline', label: 'Kỷ luật', icon: CalendarCheck },
    { id: 'net-worth', label: 'Tài sản ròng', mobileLabel: 'Tài sản', icon: LineChart },
    { id: 'transactions', label: 'Giao dịch', icon: ArrowRightLeft },
    { id: 'installments', label: 'Trả góp', icon: CreditCard },
    { id: 'debts', label: 'Sổ nợ', icon: Users },
    { id: 'settings', label: 'Cài đặt', icon: Settings },
];

const Layout = ({ children, activePage, onNavigate, user, onLogout, theme, onToggleTheme, isOffline }) => {
    const [sidebarCollapsed, setSidebarCollapsed] = React.useState(false);
    const [isHistoryOpen, setIsHistoryOpen] = React.useState(false);

    return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-900 transition-colors duration-200">
            {/* Desktop Sidebar */}
            <aside className={`fixed left-0 top-0 h-full z-30 hidden lg:flex flex-col bg-white dark:bg-slate-800 border-r border-slate-200 dark:border-slate-700 transition-all duration-300 ${sidebarCollapsed ? 'w-[72px]' : 'w-[240px]'}`}>
                {/* Logo */}
                <a 
                    href="/dashboard"
                    onClick={(e) => {
                        if (e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
                            e.preventDefault();
                            onNavigate('dashboard');
                        }
                    }}
                    className={`flex items-center gap-3 px-4 h-16 border-b border-slate-100 dark:border-slate-700 ${sidebarCollapsed ? 'justify-center' : ''}`}
                >
                    <img src="/logo.jpg" alt="Yoogi" className="w-9 h-9 rounded-xl shadow-lg shadow-emerald-200 dark:shadow-none flex-shrink-0 object-cover pointer-events-none" />
                    {!sidebarCollapsed && (
                        <div className="overflow-hidden pointer-events-none">
                            <h1 className="text-sm font-bold text-slate-800 dark:text-white whitespace-nowrap">Yoogi Money Tracker</h1>
                            <span className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold">Personal Finance</span>
                        </div>
                    )}
                </a>

                {/* Nav Items */}
                <nav className="flex-1 py-4 px-3 space-y-1 overflow-y-auto">
                    {NAV_ITEMS.map(item => {
                        const Icon = item.icon;
                        const isActive = activePage === item.id || activePage?.startsWith(item.id + ':');
                        return (
                            <a
                                key={item.id}
                                href={`/${item.id}`}
                                onClick={(e) => {
                                    if (e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
                                        e.preventDefault();
                                        onNavigate(item.id);
                                    }
                                }}
                                title={sidebarCollapsed ? item.label : undefined}
                                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 group ${sidebarCollapsed ? 'justify-center' : ''} ${
                                    isActive
                                        ? 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-300 shadow-sm'
                                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-700/50 hover:text-slate-900 dark:hover:text-white'
                                }`}
                            >
                                <Icon className={`w-5 h-5 flex-shrink-0 transition-colors pointer-events-none ${isActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500 group-hover:text-slate-600 dark:group-hover:text-slate-300'}`} />
                                {!sidebarCollapsed && <span className="whitespace-nowrap pointer-events-none">{item.label}</span>}
                                {isActive && !sidebarCollapsed && (
                                    <div className="ml-auto w-1.5 h-1.5 rounded-full bg-emerald-500 pointer-events-none" />
                                )}
                            </a>
                        );
                    })}
                </nav>

                {/* Bottom Section */}
                <div className={`border-t border-slate-100 dark:border-slate-700 p-3 space-y-2 ${sidebarCollapsed ? 'items-center' : ''}`}>
                    {/* Offline Indicator */}
                    {isOffline && (
                        <div className={`flex items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-xs font-semibold ${sidebarCollapsed ? 'justify-center' : ''}`} title="Ứng dụng đang ngoại tuyến (dữ liệu từ bộ nhớ đệm)">
                            <WifiOff className="w-3.5 h-3.5 flex-shrink-0 animate-pulse" />
                            {!sidebarCollapsed && <span>Đang ngoại tuyến</span>}
                        </div>
                    )}

                    {/* Version History */}
                    <button
                        onClick={() => setIsHistoryOpen(true)}
                        className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-700/50 transition-colors ${sidebarCollapsed ? 'justify-center' : ''}`}
                        title={sidebarCollapsed ? "Nhật ký phiên bản" : undefined}
                    >
                        <Clock className="w-4 h-4 flex-shrink-0" />
                        {!sidebarCollapsed && <span>Lịch sử phiên bản</span>}
                    </button>

                    {/* Theme Toggle */}
                    <button
                        onClick={onToggleTheme}
                        className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-700/50 transition-colors ${sidebarCollapsed ? 'justify-center' : ''}`}
                    >
                        {theme === 'light' ? <Moon className="w-4 h-4 flex-shrink-0" /> : <Sun className="w-4 h-4 flex-shrink-0" />}
                        {!sidebarCollapsed && <span>{theme === 'light' ? 'Dark mode' : 'Light mode'}</span>}
                    </button>

                    {/* User Info */}
                    {user && (
                        <div className={`flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900/50 ${sidebarCollapsed ? 'justify-center' : ''}`}>
                            {user.photoURL ? (
                                <img src={user.photoURL} alt="" className="w-7 h-7 rounded-full flex-shrink-0" referrerPolicy="no-referrer" />
                            ) : (
                                <div className="w-7 h-7 rounded-full bg-indigo-500 text-white flex items-center justify-center font-bold text-xs flex-shrink-0 shadow-sm">
                                    {user.email ? user.email.charAt(0).toUpperCase() : 'U'}
                                </div>
                            )}
                            {!sidebarCollapsed && (
                                <>
                                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300 truncate flex-1">
                                        {user.displayName || user.email}
                                    </span>
                                    <button onClick={onLogout} className="text-slate-400 hover:text-rose-500 transition-colors" title="Đăng xuất">
                                        <LogOut className="w-4 h-4" />
                                    </button>
                                </>
                            )}
                        </div>
                    )}

                    {/* Collapse Toggle */}
                    <button
                        onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
                        className="w-full flex items-center justify-center py-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
                    >
                        {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
                    </button>
                </div>
            </aside>

            {/* Mobile Header */}
            <header className="lg:hidden fixed top-0 left-0 right-0 z-30 bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 shadow-sm">
                <div className="flex items-center justify-between px-4 h-14">
                    <a 
                        href="/dashboard"
                        onClick={(e) => {
                            if (e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
                                e.preventDefault();
                                onNavigate('dashboard');
                            }
                        }}
                        className="flex items-center gap-2"
                    >
                        <img src="/logo.jpg" alt="Yoogi" className="w-7 h-7 rounded-lg object-cover pointer-events-none" />
                        <h1 className="text-sm font-bold text-slate-800 dark:text-white pointer-events-none">Yoogi</h1>
                    </a>
                    <div className="flex items-center gap-2">
                        {isOffline && (
                            <div className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-[11px] font-semibold" title="Ngoại tuyến">
                                <WifiOff className="w-3 h-3 animate-pulse" />
                                <span>Offline</span>
                            </div>
                        )}
                        <button onClick={() => setIsHistoryOpen(true)} className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300" title="Nhật ký phiên bản">
                            <Clock className="w-4 h-4" />
                        </button>
                        <button onClick={onToggleTheme} className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300" title="Đổi giao diện">
                            {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
                        </button>
                        {user && (
                            <>
                                {user.photoURL ? (
                                    <img src={user.photoURL} alt="" className="w-7 h-7 rounded-full shadow-sm" referrerPolicy="no-referrer" />
                                ) : (
                                    <div className="w-7 h-7 rounded-full bg-indigo-500 text-white flex items-center justify-center font-bold text-xs shadow-sm">
                                        {user.email ? user.email.charAt(0).toUpperCase() : 'U'}
                                    </div>
                                )}
                                <button onClick={onLogout} className="text-slate-400 hover:text-rose-500" title="Đăng xuất">
                                    <LogOut className="w-4 h-4" />
                                </button>
                            </>
                        )}
                    </div>
                </div>
            </header>

            {/* Mobile Bottom Tab Bar */}
            <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white dark:bg-slate-800 border-t border-slate-200 dark:border-slate-700 shadow-[0_-4px_20px_rgba(0,0,0,0.05)]">
                <div className="flex items-center justify-around h-16 px-1">
                    {NAV_ITEMS.map(item => {
                        const Icon = item.icon;
                        const isActive = activePage === item.id || activePage?.startsWith(item.id + ':');
                        return (
                            <a
                                key={item.id}
                                href={`/${item.id}`}
                                onClick={(e) => {
                                    if (e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
                                        e.preventDefault();
                                        onNavigate(item.id);
                                    }
                                }}
                                aria-label={item.label}
                                aria-current={isActive ? 'page' : undefined}
                                className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl py-1 transition-all ${
                                    isActive
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : 'text-slate-400 dark:text-slate-500'
                                }`}
                            >
                                <div className={`p-1 rounded-lg transition-colors pointer-events-none ${isActive ? 'bg-emerald-50 dark:bg-emerald-900/30' : ''}`}>
                                    <Icon className="w-5 h-5 pointer-events-none" />
                                </div>
                                <span className={`whitespace-nowrap text-[9px] min-[375px]:text-[10px] font-medium pointer-events-none ${isActive ? 'text-emerald-700 dark:text-emerald-300' : ''}`}>
                                    {item.mobileLabel ?? item.label}
                                </span>
                            </a>
                        );
                    })}
                </div>
            </nav>

            {/* Main Content */}
            <main className={`transition-all duration-300 ${sidebarCollapsed ? 'lg:ml-[72px]' : 'lg:ml-[240px]'} pt-14 lg:pt-0 pb-20 lg:pb-6`}>
                <div className="max-w-6xl mx-auto px-4 lg:px-6 py-6">
                    {children}
                </div>
            </main>

            {/* Global Sidebar for Version History */}
            {isHistoryOpen && (
                <React.Suspense fallback={null}>
                    <VersionHistorySidebar 
                        isOpen={isHistoryOpen} 
                        onClose={() => setIsHistoryOpen(false)} 
                        user={user} 
                    />
                </React.Suspense>
            )}
        </div>
    );
};

export default Layout;
