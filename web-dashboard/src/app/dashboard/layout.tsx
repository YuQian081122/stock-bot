"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
    ChevronLeft,
    ChevronRight,
    Globe,
    Home,
    MessageSquare,
    Search,
    Settings,
    Shield,
    Star,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { GolemProvider, useGolem } from "@/components/GolemContext";
import { ThemeToggle } from "@/components/ThemeToggle";
import { BootScreen } from "@/components/BootScreen";
import {
    DashboardNavLink,
    NavigationTransitionProvider,
    useDashboardNavigate,
} from "@/components/NavigationTransition";
import { normalizeDashboardPath, toStaticDashboardHref, usesDashboardTransition, isLoginDashboardPath } from "@/lib/dashboardNavigation";
import { useI18n } from "@/components/I18nProvider";

type AuthUser = {
    id: string;
    username: string;
    isAdmin?: boolean;
};

const BASE_NAV_ITEMS = [
    { labelZh: "首頁", labelEn: "Home", href: "/dashboard", icon: Home, exact: true },
    { labelZh: "關注清單", labelEn: "Watchlist", href: "/dashboard/watchlist", icon: Star, exact: false },
    { labelZh: "股票搜尋", labelEn: "Stock Search", href: "/dashboard/stocks", icon: Search, exact: false },
    { labelZh: "AI 聊天", labelEn: "AI Chat", href: "/dashboard/chat", icon: MessageSquare, exact: false },
    { labelZh: "設定", labelEn: "Settings", href: "/dashboard/settings", icon: Settings, exact: false },
] as const;

const ADMIN_NAV_ITEM = {
    labelZh: "管理員",
    labelEn: "Admin",
    href: "/dashboard/admin",
    icon: Shield,
    exact: false,
} as const;

function DashboardSidebar({
    isSidebarOpen,
    setIsSidebarOpen,
    currentUser,
}: {
    isSidebarOpen: boolean;
    setIsSidebarOpen: (value: boolean) => void;
    currentUser: AuthUser | null;
}) {
    const pathname = usePathname();
    const { locale, toggleLocale } = useI18n();
    const isEnglish = locale === "en";
    const activePath = normalizeDashboardPath(pathname);
    const navItems = currentUser?.isAdmin ? [...BASE_NAV_ITEMS, ADMIN_NAV_ITEM] : BASE_NAV_ITEMS;

    return (
        <aside
            className={cn(
                "enterprise-sidebar flex flex-col border-r border-sidebar-border transition-all duration-300",
                isSidebarOpen ? "w-64" : "w-16"
            )}
        >
            <div className="flex items-center justify-between border-b border-sidebar-border/70 p-4">
                {isSidebarOpen && (
                    <div className="min-w-0 pr-2">
                        <h1 className="truncate text-[1.05rem] font-semibold text-foreground">
                            {isEnglish ? "Stock Helper" : "股票智慧助理"}
                        </h1>
                    </div>
                )}
                <button
                    type="button"
                    onClick={() => setIsSidebarOpen(!isSidebarOpen)}
                    className="flex-shrink-0 rounded-lg border border-transparent p-1.5 text-muted-foreground transition-colors hover:border-border hover:bg-accent/80 hover:text-accent-foreground"
                    title={isSidebarOpen ? (isEnglish ? "Collapse sidebar" : "收合側邊欄") : (isEnglish ? "Expand sidebar" : "展開側邊欄")}
                >
                    {isSidebarOpen ? <ChevronLeft size={20} /> : <ChevronRight size={20} />}
                </button>
            </div>

            <nav className="flex flex-1 flex-col items-center gap-1 overflow-y-auto py-4">
                {navItems.map((item) => {
                    const Icon = item.icon;
                    const label = isEnglish ? item.labelEn : item.labelZh;
                    const itemPath = normalizeDashboardPath(item.href);
                    const isActive = item.exact
                        ? activePath === itemPath
                        : activePath === itemPath || activePath.startsWith(`${itemPath}/`);

                    return (
                        <DashboardNavLink
                            key={item.href}
                            href={item.href}
                            aria-label={label}
                            title={!isSidebarOpen ? label : undefined}
                            className={cn(
                                "enterprise-nav-item flex items-center text-sm no-underline",
                                isSidebarOpen ? "w-[90%] gap-3 px-3 py-2" : "h-10 w-10 justify-center",
                                isActive
                                    ? "enterprise-nav-item--active font-semibold text-accent-foreground"
                                    : "text-muted-foreground hover:text-accent-foreground"
                            )}
                        >
                            <Icon className="h-4 w-4 flex-shrink-0" />
                            {isSidebarOpen && <span className="whitespace-nowrap">{label}</span>}
                        </DashboardNavLink>
                    );
                })}
            </nav>

            <div className="flex flex-col items-center gap-4 border-t border-sidebar-border/70 p-4">
                <button
                    type="button"
                    onClick={toggleLocale}
                    className="inline-flex items-center gap-2 rounded-md border border-border px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                    title={isEnglish ? "Switch to Traditional Chinese" : "Switch to English"}
                >
                    <Globe className="h-3.5 w-3.5" />
                    {isSidebarOpen && <span>{isEnglish ? "中文" : "English"}</span>}
                </button>
                <ThemeToggle />
                <div className="flex h-5 items-center gap-2 overflow-hidden whitespace-nowrap text-center text-xs text-muted-foreground">
                    <span className="status-ping h-2 w-2 flex-shrink-0 rounded-full bg-emerald-500" />
                    {isSidebarOpen && <span className="ml-0.5">{isEnglish ? "Data sync active" : "資料同步中"}</span>}
                </div>
            </div>
        </aside>
    );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
    const [isSidebarOpen, setIsSidebarOpen] = useState(true);

    return (
        <GolemProvider>
            <NavigationTransitionProvider>
                <DashboardContent isSidebarOpen={isSidebarOpen} setIsSidebarOpen={setIsSidebarOpen}>
                    {children}
                </DashboardContent>
            </NavigationTransitionProvider>
        </GolemProvider>
    );
}

function DashboardContent({
    children,
    isSidebarOpen,
    setIsSidebarOpen,
}: {
    children: React.ReactNode;
    isSidebarOpen: boolean;
    setIsSidebarOpen: (value: boolean) => void;
}) {
    const { isSystemConfigured, isLoadingSystem, isBooting } = useGolem();
    const { navigate } = useDashboardNavigate();
    const pathname = usePathname();
    const [isCheckingAuth, setIsCheckingAuth] = useState(true);
    const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
    const setupRedirectIssuedRef = useRef(false);
    const loginRedirectIssuedRef = useRef(false);

    useEffect(() => {
        if (isSystemConfigured) {
            setupRedirectIssuedRef.current = false;
        }
    }, [isSystemConfigured]);

    useEffect(() => {
        if (isLoginDashboardPath(pathname)) {
            setIsCheckingAuth(false);
            setCurrentUser(null);
            loginRedirectIssuedRef.current = false;
            return;
        }

        let cancelled = false;
        setIsCheckingAuth(true);
        fetch("/api/auth/me", { credentials: "same-origin" })
            .then((response) => (response.ok ? response.json() : { authenticated: false }))
            .then((data) => {
                if (cancelled) return;
                if (!data?.authenticated) {
                    setCurrentUser(null);
                    if (!loginRedirectIssuedRef.current) {
                        loginRedirectIssuedRef.current = true;
                        window.location.replace(toStaticDashboardHref("/dashboard/login"));
                    }
                    return;
                }
                setCurrentUser(data.user || null);
            })
            .catch(() => {
                if (!cancelled) {
                    setCurrentUser(null);
                    if (!loginRedirectIssuedRef.current) {
                        loginRedirectIssuedRef.current = true;
                        window.location.replace(toStaticDashboardHref("/dashboard/login"));
                    }
                }
            })
            .finally(() => {
                if (!cancelled) setIsCheckingAuth(false);
            });

        return () => {
            cancelled = true;
        };
    }, [pathname]);

    useEffect(() => {
        if (isLoginDashboardPath(pathname) || isCheckingAuth || isLoadingSystem) return;
        if (isSystemConfigured) return;
        if (setupRedirectIssuedRef.current) return;

        const setupTarget = currentUser?.isAdmin ? "/dashboard/admin" : "/dashboard/settings";
        const currentPath = normalizeDashboardPath(pathname);
        const targetPath = normalizeDashboardPath(setupTarget);
        if (currentPath === targetPath) return;

        setupRedirectIssuedRef.current = true;
        if (usesDashboardTransition(setupTarget)) {
            navigate(setupTarget);
        } else {
            window.location.href = toStaticDashboardHref(setupTarget);
        }
    }, [isLoadingSystem, isSystemConfigured, pathname, navigate, isCheckingAuth, currentUser?.isAdmin]);

    const isLoginPage = isLoginDashboardPath(pathname);
    const shouldHideSidebar = isLoginPage || isCheckingAuth;

    return (
        <div className="flex h-screen overflow-hidden bg-background text-foreground">
            {!shouldHideSidebar && (
                <DashboardSidebar
                    isSidebarOpen={isSidebarOpen}
                    setIsSidebarOpen={setIsSidebarOpen}
                    currentUser={currentUser}
                />
            )}
            <main className="enterprise-shell relative flex h-screen min-w-0 flex-1 flex-col overflow-auto bg-background">
                <BootScreen isBooting={isBooting} />
                <div className="relative z-10 flex min-h-0 flex-1 flex-col overflow-auto">{children}</div>
            </main>
        </div>
    );
}
