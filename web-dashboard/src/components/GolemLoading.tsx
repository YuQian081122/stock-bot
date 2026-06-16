"use client";

import React from "react";
import { Activity, Loader2 } from "lucide-react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

export function GolemLoading({
    label = "載入中",
    className,
    compact = false,
}: {
    label?: string;
    className?: string;
    compact?: boolean;
}) {
    return (
        <div className={cn("flex items-center gap-2 text-muted-foreground", className)}>
            <Loader2 className={cn("animate-spin text-cyan-300", compact ? "h-4 w-4" : "h-5 w-5")} />
            <span className={cn("font-medium", compact ? "text-xs" : "text-sm")}>{label}</span>
        </div>
    );
}

export function PageTransition({ children, className }: { children: React.ReactNode; className?: string }) {
    return (
        <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
            className={className}
        >
            {children}
        </motion.div>
    );
}

export function SmoothPanel({
    children,
    className,
    delay = 0,
    animateOnMount = true,
}: {
    children: React.ReactNode;
    className?: string;
    delay?: number;
    animateOnMount?: boolean;
}) {
    return (
        <motion.div
            initial={animateOnMount ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: animateOnMount ? 0.18 : 0, delay: animateOnMount ? delay : 0, ease: "easeOut" }}
            className={className}
        >
            {children}
        </motion.div>
    );
}

export function MarketPulse({ label = "同步市場資料" }: { label?: string }) {
    return (
        <div className="flex items-center gap-2 rounded-full border border-cyan-400/20 bg-cyan-400/10 px-3 py-1.5 text-xs text-cyan-100">
            <Activity className="h-3.5 w-3.5 animate-pulse" />
            <span>{label}</span>
        </div>
    );
}
