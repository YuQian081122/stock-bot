"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Cpu, Globe, Loader2, ShieldCheck, TrendingUp } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { useI18n } from "./I18nProvider";

const BOOT_SEEN_STORAGE_KEY = "stock-helper-boot-seen";

export function BootScreen({ isBooting }: { isBooting: boolean }) {
    const { locale } = useI18n();
    const isEnglish = locale === "en";
    const [progress, setProgress] = useState(0);
    const [isVisible, setIsVisible] = useState(false);
    const [bootSeen, setBootSeen] = useState(true);

    useEffect(() => {
        try {
            setBootSeen(sessionStorage.getItem(BOOT_SEEN_STORAGE_KEY) === "1");
        } catch {
            setBootSeen(false);
        }
    }, []);

    useEffect(() => {
        if (!isBooting || bootSeen) return;
        const timerId = window.setTimeout(() => {
            setIsVisible(true);
            setProgress(0);
        }, 2000);
        return () => window.clearTimeout(timerId);
    }, [isBooting, bootSeen]);

    useEffect(() => {
        if (!isVisible) return;

        const isAccelerating = !isBooting;
        const intervalTime = isAccelerating ? 50 : 400;
        const increment = isAccelerating ? 15 : 1.5;

        const interval = window.setInterval(() => {
            setProgress((prev) => {
                if (prev >= 100) {
                    window.clearInterval(interval);
                    window.setTimeout(() => {
                        setIsVisible(false);
                        try {
                            sessionStorage.setItem(BOOT_SEEN_STORAGE_KEY, "1");
                            setBootSeen(true);
                        } catch {}
                    }, 500);
                    return 100;
                }
                const next = prev + Math.random() * increment;
                return next > 100 ? 100 : next;
            });
        }, intervalTime);

        return () => window.clearInterval(interval);
    }, [isBooting, isVisible]);

    useEffect(() => {
        if (!isBooting && bootSeen) {
            setIsVisible(false);
        }
    }, [isBooting, bootSeen]);

    const statusText = useMemo(() => {
        if (!isVisible || progress < 20) return isEnglish ? "Synchronizing market data..." : "同步市場資料...";
        if (progress >= 95) return isEnglish ? "Stock Helper is ready..." : "投資助理準備完成...";
        if (progress >= 80) return isEnglish ? "Preparing AI analysis..." : "準備 AI 分析...";
        if (progress >= 60) return isEnglish ? "Checking watchlist context..." : "整理關注清單脈絡...";
        if (progress >= 40) return isEnglish ? "Connecting crawler fallback..." : "連接爬蟲補強來源...";
        return isEnglish ? "Checking quote APIs..." : "檢查行情 API...";
    }, [isEnglish, isVisible, progress]);

    return (
        <AnimatePresence>
            {isVisible && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.5 }}
                    className="pointer-events-none absolute inset-0 z-[30] flex flex-col items-center justify-center overflow-hidden bg-[#050505]/92"
                >
                    <div className="absolute left-1/2 top-1/2 h-[600px] w-[600px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-cyan-500/10 blur-[120px]" />
                    <div className="absolute left-1/4 top-1/4 h-[420px] w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-emerald-500/8 blur-[100px]" />
                    <div className="absolute bottom-1/4 right-1/4 h-[360px] w-[360px] translate-x-1/2 translate-y-1/2 rounded-full bg-amber-500/6 blur-[100px]" />

                    <motion.div
                        initial={{ scale: 0.8, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        transition={{ delay: 0.2, type: "spring", stiffness: 100 }}
                        className="relative mb-12"
                    >
                        <div className="relative z-10 flex h-24 w-24 animate-pulse items-center justify-center rounded-3xl bg-gradient-to-br from-cyan-500 via-emerald-400 to-amber-300 shadow-[0_0_50px_rgba(34,211,238,0.35)]">
                            <TrendingUp className="h-12 w-12 text-slate-950 stroke-[2.5]" />
                        </div>
                        <div className="absolute inset-x-0 -bottom-8 flex justify-center">
                            <div className="h-1 w-12 bg-gradient-to-r from-transparent via-cyan-300 to-transparent blur-sm" />
                        </div>
                    </motion.div>

                    <div className="z-10 max-w-md space-y-4 px-6 text-center">
                        <h2 className="mb-2 text-3xl font-bold tracking-tight text-white">
                            Stock <span className="bg-gradient-to-r from-cyan-300 via-emerald-300 to-amber-200 bg-clip-text text-transparent">Helper</span>
                        </h2>

                        <div className="flex flex-col items-center gap-6">
                            <div className="relative h-1.5 w-64 overflow-hidden rounded-full border border-white/10 bg-white/5">
                                <motion.div
                                    className="absolute inset-y-0 left-0 bg-gradient-to-r from-cyan-400 via-emerald-300 to-amber-200 shadow-[0_0_15px_rgba(34,211,238,0.45)]"
                                    initial={{ width: "0%" }}
                                    animate={{ width: `${progress}%` }}
                                    transition={{ ease: "linear" }}
                                />
                            </div>

                            <div className="flex items-center gap-3 rounded-full border border-white/10 bg-white/5 px-4 py-2 text-muted-foreground backdrop-blur-md">
                                <Loader2 className="h-4 w-4 animate-spin text-cyan-300" />
                                <span className="min-w-[200px] text-xs font-medium tracking-wide">{statusText}</span>
                            </div>
                        </div>
                    </div>

                    <div className="absolute bottom-12 left-0 right-0 z-10 flex justify-center gap-10 text-[10px] font-bold uppercase tracking-[0.2em] text-white/25">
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

                    <div className="pointer-events-none absolute inset-0 z-50 bg-[linear-gradient(rgba(18,16,16,0)_50%,rgba(0,0,0,0.25)_50%),linear-gradient(90deg,rgba(255,0,0,0.04),rgba(0,255,0,0.02),rgba(0,0,255,0.04))] bg-[length:100%_2px,3px_100%] opacity-[0.03]" />
                </motion.div>
            )}
        </AnimatePresence>
    );
}
