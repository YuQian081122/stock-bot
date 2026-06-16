"use client";

import React, {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useState,
    type AnchorHTMLAttributes,
    type MouseEvent,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Cpu, Globe, Loader2, ShieldCheck, TrendingUp } from "lucide-react";
import { useI18n } from "./I18nProvider";
import {
    normalizeDashboardPath,
    toStaticDashboardHref,
    usesDashboardTransition,
} from "@/lib/dashboardNavigation";

const NAV_TRANSITION_KEY = "stock-helper-nav-transition";
export const NAV_TRANSITION_MIN_MS = 2000;

type NavTransitionRecord = {
    href: string;
    startedAt: number;
};

type NavigationTransitionContextValue = {
    navigate: (href: string) => void;
    isTransitioning: boolean;
};

const NavigationTransitionContext = createContext<NavigationTransitionContextValue | null>(null);

function readNavTransition(): NavTransitionRecord | null {
    try {
        const raw = sessionStorage.getItem(NAV_TRANSITION_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as NavTransitionRecord;
        if (!parsed?.href || typeof parsed.startedAt !== "number") return null;
        return parsed;
    } catch {
        return null;
    }
}

function writeNavTransition(record: NavTransitionRecord) {
    try {
        sessionStorage.setItem(NAV_TRANSITION_KEY, JSON.stringify(record));
    } catch {}
}

function clearNavTransition() {
    try {
        sessionStorage.removeItem(NAV_TRANSITION_KEY);
    } catch {}
}

function removeEarlyNavShield() {
    document.getElementById("stock-helper-nav-shield")?.remove();
}

function shouldHandleNavClick(event: MouseEvent<HTMLAnchorElement>) {
    return !(
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
    );
}

function scheduleTransitionDismiss(startedAt: number, onDone: () => void) {
    const minEnd = startedAt + NAV_TRANSITION_MIN_MS;

    const dismiss = () => {
        onDone();
        clearNavTransition();
        removeEarlyNavShield();
    };

    const waitUntilReady = () => {
        const remaining = minEnd - Date.now();
        if (remaining > 0) {
            window.setTimeout(waitUntilReady, remaining);
            return;
        }

        if (document.readyState !== "complete") {
            window.addEventListener("load", () => window.setTimeout(dismiss, 120), { once: true });
            return;
        }

        window.setTimeout(dismiss, 120);
    };

    waitUntilReady();
}

function TransitionOverlay({
    progress,
    statusText,
    isEnglish,
}: {
    progress: number;
    statusText: string;
    isEnglish: boolean;
}) {
    return (
        <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.35 }}
            className="pointer-events-auto fixed inset-0 z-[200] flex flex-col items-center justify-center overflow-hidden bg-[#050505]"
        >
            <div className="absolute left-1/2 top-1/2 h-[600px] w-[600px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-cyan-500/10 blur-[120px]" />
            <div className="absolute left-1/4 top-1/4 h-[420px] w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-emerald-500/8 blur-[100px]" />
            <div className="absolute bottom-1/4 right-1/4 h-[360px] w-[360px] translate-x-1/2 translate-y-1/2 rounded-full bg-amber-500/6 blur-[100px]" />

            <motion.div
                initial={{ scale: 0.85, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ delay: 0.1, type: "spring", stiffness: 120 }}
                className="relative mb-10"
            >
                <div className="relative z-10 flex h-20 w-20 animate-pulse items-center justify-center rounded-3xl bg-gradient-to-br from-cyan-500 via-emerald-400 to-amber-300 shadow-[0_0_50px_rgba(34,211,238,0.35)]">
                    <TrendingUp className="h-10 w-10 stroke-[2.5] text-slate-950" />
                </div>
            </motion.div>

            <div className="z-10 max-w-md space-y-4 px-6 text-center">
                <h2 className="text-2xl font-bold tracking-tight text-white">
                    Stock{" "}
                    <span className="bg-gradient-to-r from-cyan-300 via-emerald-300 to-amber-200 bg-clip-text text-transparent">
                        Helper
                    </span>
                </h2>
                <p className="text-xs text-white/55">
                    {isEnglish ? "Loading workspace..." : "正在載入工作區..."}
                </p>

                <div className="flex flex-col items-center gap-5">
                    <div className="relative h-1.5 w-64 overflow-hidden rounded-full border border-white/10 bg-white/5">
                        <motion.div
                            className="absolute inset-y-0 left-0 bg-gradient-to-r from-cyan-400 via-emerald-300 to-amber-200 shadow-[0_0_15px_rgba(34,211,238,0.45)]"
                            initial={{ width: "0%" }}
                            animate={{ width: `${progress}%` }}
                            transition={{ ease: "linear" }}
                        />
                    </div>

                    <div className="flex items-center gap-3 rounded-full border border-white/10 bg-white/5 px-4 py-2 backdrop-blur-md">
                        <Loader2 className="h-4 w-4 animate-spin text-cyan-300" />
                        <span className="min-w-[220px] text-xs font-medium tracking-wide text-white/80">
                            {statusText}
                        </span>
                    </div>
                </div>
            </div>

            <div className="absolute bottom-10 left-0 right-0 z-10 flex justify-center gap-8 text-[10px] font-bold uppercase tracking-[0.2em] text-white/25">
                <div className="flex items-center gap-2">
                    <ShieldCheck className="h-3 w-3" />
                    <span>{isEnglish ? "Protected Data" : "資料保護"}</span>
                </div>
                <div className="flex items-center gap-2">
                    <Cpu className="h-3 w-3" />
                    <span>{isEnglish ? "AI Analysis" : "AI 分析"}</span>
                </div>
                <div className="flex items-center gap-2">
                    <Globe className="h-3 w-3" />
                    <span>{isEnglish ? "Crawler Fallback" : "爬蟲補強"}</span>
                </div>
            </div>
        </motion.div>
    );
}

export function NavigationTransitionProvider({ children }: { children: React.ReactNode }) {
    const { locale } = useI18n();
    const isEnglish = locale === "en";
    const [isTransitioning, setIsTransitioning] = useState(false);
    const [progress, setProgress] = useState(0);

    const statusMessages = useMemo(
        () =>
            isEnglish
                ? [
                      "Preparing dashboard view...",
                      "Syncing market context...",
                      "Loading watchlist state...",
                      "Warming up AI workspace...",
                      "Almost ready...",
                  ]
                : [
                      "準備儀表板畫面...",
                      "同步市場脈絡...",
                      "載入關注清單狀態...",
                      "預熱 AI 工作區...",
                      "即將完成...",
                  ],
        [isEnglish]
    );

    const statusText = useMemo(() => {
        const index = Math.min(
            statusMessages.length - 1,
            Math.floor((progress / 100) * statusMessages.length)
        );
        return statusMessages[index];
    }, [progress, statusMessages]);

    const hideTransition = useCallback(() => {
        setIsTransitioning(false);
        setProgress(0);
    }, []);

    useEffect(() => {
        removeEarlyNavShield();

        const record = readNavTransition();
        if (!record) return;

        setIsTransitioning(true);
        setProgress(Math.min(92, ((Date.now() - record.startedAt) / NAV_TRANSITION_MIN_MS) * 100));
        scheduleTransitionDismiss(record.startedAt, hideTransition);
    }, [hideTransition]);

    useEffect(() => {
        if (!isTransitioning) return;

        const interval = window.setInterval(() => {
            setProgress((prev) => {
                if (prev >= 98) return prev;
                return prev + Math.random() * 3.5;
            });
        }, 160);

        return () => window.clearInterval(interval);
    }, [isTransitioning]);

    const navigate = useCallback((href: string) => {
        const target = toStaticDashboardHref(href);
        const current = toStaticDashboardHref(window.location.pathname);
        if (normalizeDashboardPath(target) === normalizeDashboardPath(current)) return;

        if (!usesDashboardTransition(href)) {
            window.location.href = target;
            return;
        }

        const startedAt = Date.now();
        writeNavTransition({ href: target, startedAt });
        setIsTransitioning(true);
        setProgress(10);

        window.setTimeout(() => {
            window.location.href = target;
        }, NAV_TRANSITION_MIN_MS);
    }, []);

    const value = useMemo(
        () => ({
            navigate,
            isTransitioning,
        }),
        [navigate, isTransitioning]
    );

    return (
        <NavigationTransitionContext.Provider value={value}>
            {children}
            <AnimatePresence>
                {isTransitioning && (
                    <TransitionOverlay
                        progress={progress}
                        statusText={statusText}
                        isEnglish={isEnglish}
                    />
                )}
            </AnimatePresence>
        </NavigationTransitionContext.Provider>
    );
}

export function useDashboardNavigate() {
    const context = useContext(NavigationTransitionContext);
    if (!context) {
        throw new Error("useDashboardNavigate must be used within NavigationTransitionProvider");
    }
    return context;
}

type DashboardNavLinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
};

/** 設定／管理員同款：原生 <a> 直接導向，不攔截點擊 */
export function DashboardDirectLink({ href, children, ...props }: DashboardNavLinkProps) {
    return (
        <a {...props} href={toStaticDashboardHref(href)}>
            {children}
        </a>
    );
}

export function DashboardNavLink({ href, onClick, children, ...props }: DashboardNavLinkProps) {
    if (!usesDashboardTransition(href)) {
        return (
            <DashboardDirectLink href={href} onClick={onClick} {...props}>
                {children}
            </DashboardDirectLink>
        );
    }

    const { navigate } = useDashboardNavigate();
    const staticHref = toStaticDashboardHref(href);

    return (
        <a
            {...props}
            href={staticHref}
            onClick={(event) => {
                onClick?.(event);
                if (!shouldHandleNavClick(event)) return;
                event.preventDefault();
                navigate(href);
            }}
        >
            {children}
        </a>
    );
}
