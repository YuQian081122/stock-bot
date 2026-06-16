"use client";

import React, { useMemo, useState } from "react";
import {
    Bar,
    BarChart,
    CartesianGrid,
    Cell,
    Line,
    LineChart,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from "recharts";
import { useI18n } from "@/components/I18nProvider";
import { cn } from "@/lib/utils";

export type StockChartMode = "candles" | "line" | "volume";

export type StockHistoryPoint = {
    time: string;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
};

type NormalizedPoint = StockHistoryPoint & {
    change: number;
    changePercent: number;
    marketColor: string;
};

function modeOptions(isEnglish: boolean): Array<{ id: StockChartMode; label: string }> {
    return [
        { id: "candles", label: isEnglish ? "Candles" : "K 線" },
        { id: "line", label: isEnglish ? "Line" : "折線" },
        { id: "volume", label: isEnglish ? "Volume" : "成交量" },
    ];
}

function formatNumber(value: number, localeCode: string, digits = 2) {
    if (!Number.isFinite(value)) return "-";
    return new Intl.NumberFormat(localeCode, { maximumFractionDigits: digits }).format(value);
}

function formatVolume(value: number, localeCode: string, isEnglish: boolean) {
    if (!Number.isFinite(value)) return "-";
    if (isEnglish) {
        if (value >= 1_000_000_000) return `${formatNumber(value / 1_000_000_000, localeCode, 1)}B`;
        if (value >= 1_000_000) return `${formatNumber(value / 1_000_000, localeCode, 1)}M`;
        if (value >= 1_000) return `${formatNumber(value / 1_000, localeCode, 1)}K`;
        return new Intl.NumberFormat(localeCode).format(value);
    }
    if (value >= 100_000_000) return `${formatNumber(value / 100_000_000, localeCode, 1)} 億`;
    if (value >= 10_000) return `${formatNumber(value / 10_000, localeCode, 1)} 萬`;
    return new Intl.NumberFormat(localeCode).format(value);
}

function inferMarket(symbolOrMarket: string) {
    const value = String(symbolOrMarket || "").trim().toLowerCase();
    if (value === "tw" || /\.(tw|two)$/i.test(value) || /^\d{4,6}[a-z]{0,3}$/i.test(value)) return "tw";
    return "us";
}

function getMoveColor(symbolOrMarket: string, open: number, close: number) {
    const market = inferMarket(symbolOrMarket);
    if (!Number.isFinite(open) || !Number.isFinite(close) || open === close) return "#94a3b8";
    if (market === "tw") return close > open ? "#ef4444" : "#22c55e";
    return close > open ? "#22c55e" : "#ef4444";
}

function getChartAnimationKey(symbol: string, mode: StockChartMode, points: StockHistoryPoint[]) {
    const first = points[0];
    const last = points[points.length - 1];
    return [
        String(symbol || "UNKNOWN").toUpperCase(),
        mode,
        points.length,
        first?.time || "",
        last?.time || "",
        Number(last?.open || 0).toFixed(4),
        Number(last?.high || 0).toFixed(4),
        Number(last?.low || 0).toFixed(4),
        Number(last?.close || 0).toFixed(4),
        Number(last?.volume || 0).toFixed(0),
    ].join(":");
}

function normalizePoint(point: StockHistoryPoint, symbol: string): NormalizedPoint {
    const close = Number(point.close || 0);
    const open = Number(point.open || close || 0);
    const high = Number(point.high || close || 0);
    const low = Number(point.low || close || 0);
    const change = close - open;
    const changePercent = open ? (change / open) * 100 : 0;
    return {
        ...point,
        open,
        high,
        low,
        close,
        volume: Number(point.volume || 0),
        change,
        changePercent,
        marketColor: getMoveColor(symbol, open, close),
    };
}

function dateLabel(value: string, localeCode: string) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleDateString(localeCode, { month: "numeric", day: "numeric" });
}

function TooltipPanel({ point, localeCode, isEnglish }: { point: NormalizedPoint; localeCode: string; isEnglish: boolean }) {
    const changePrefix = point.change >= 0 ? "+" : "";
    const date = new Date(point.time);
    return (
        <div className="rounded-md border border-slate-600 bg-slate-950/95 px-3 py-2 text-xs text-slate-100 shadow-xl">
            <div className="mb-1 font-semibold">{Number.isNaN(date.getTime()) ? point.time : date.toLocaleDateString(localeCode)}</div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                <span className="text-slate-400">{isEnglish ? "Open" : "開盤"}</span><span className="text-right">{formatNumber(point.open, localeCode)}</span>
                <span className="text-slate-400">{isEnglish ? "High" : "最高"}</span><span className="text-right">{formatNumber(point.high, localeCode)}</span>
                <span className="text-slate-400">{isEnglish ? "Low" : "最低"}</span><span className="text-right">{formatNumber(point.low, localeCode)}</span>
                <span className="text-slate-400">{isEnglish ? "Close" : "收盤"}</span><span className="text-right">{formatNumber(point.close, localeCode)}</span>
                <span className="text-slate-400">{isEnglish ? "Move" : "漲跌"}</span>
                <span className="text-right" style={{ color: point.marketColor }}>
                    {changePrefix}{formatNumber(point.change, localeCode)} ({changePrefix}{formatNumber(point.changePercent, localeCode)}%)
                </span>
                <span className="text-slate-400">{isEnglish ? "Volume" : "成交量"}</span><span className="text-right">{formatVolume(point.volume, localeCode, isEnglish)}</span>
            </div>
        </div>
    );
}

function RechartsTooltip({
    active,
    payload,
    localeCode,
    isEnglish,
}: {
    active?: boolean;
    payload?: Array<{ payload?: NormalizedPoint }>;
    localeCode: string;
    isEnglish: boolean;
}) {
    const point = payload?.[0]?.payload;
    if (!active || !point) return null;
    return <TooltipPanel point={point} localeCode={localeCode} isEnglish={isEnglish} />;
}

function CandlestickSvg({
    data,
    symbol,
    animationKey,
    localeCode,
    isEnglish,
}: {
    data: NormalizedPoint[];
    symbol: string;
    animationKey: string;
    localeCode: string;
    isEnglish: boolean;
}) {
    const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
    if (data.length === 0) {
        return <div className="flex h-full items-center justify-center text-sm text-slate-300">{isEnglish ? "No candle data available" : "目前沒有可用 K 線資料"}</div>;
    }

    const width = 960;
    const height = 320;
    const padding = { top: 18, right: 24, bottom: 30, left: 64 };
    const plotWidth = width - padding.left - padding.right;
    const plotHeight = height - padding.top - padding.bottom;
    const high = Math.max(...data.map((point) => point.high));
    const low = Math.min(...data.map((point) => point.low));
    const range = high - low || Math.max(1, high);
    const step = plotWidth / Math.max(1, data.length - 1);
    const candleWidth = Math.max(5, Math.min(16, step * 0.6));
    const mapY = (value: number) => padding.top + ((high - value) / range) * plotHeight;
    const mapX = (index: number) => padding.left + index * step;
    const gridValues = [high, high - range * 0.25, high - range * 0.5, high - range * 0.75, low];
    const hovered = hoveredIndex === null ? null : data[hoveredIndex];
    const hoverX = hoveredIndex === null ? 0 : mapX(hoveredIndex);
    const tooltipX = Math.min(width - 226, Math.max(12, hoverX + 14));

    return (
        <svg key={animationKey} viewBox={`0 0 ${width} ${height}`} className="h-full w-full" role="img" aria-label={`${symbol} ${isEnglish ? "candlestick chart" : "K 線圖"}`}>
            <style>{`
                @keyframes stock-candle-stem {
                    from { opacity: 0; stroke-dashoffset: 220; }
                    to { opacity: 1; stroke-dashoffset: 0; }
                }
                @keyframes stock-candle-body {
                    from { opacity: 0; transform: translateY(10px) scaleY(0.2); }
                    to { opacity: 0.96; transform: translateY(0) scaleY(1); }
                }
                .stock-candle-stem {
                    stroke-dasharray: 220;
                    animation: stock-candle-stem 520ms cubic-bezier(.2,.8,.2,1) both;
                }
                .stock-candle-body {
                    transform-box: fill-box;
                    transform-origin: center bottom;
                    animation: stock-candle-body 560ms cubic-bezier(.2,.8,.2,1) both;
                }
                .stock-candle-hit {
                    cursor: crosshair;
                }
                @media (prefers-reduced-motion: reduce) {
                    .stock-candle-stem,
                    .stock-candle-body {
                        animation-duration: 1ms;
                        animation-delay: 0ms !important;
                    }
                }
            `}</style>
            <rect x="0" y="0" width={width} height={height} fill="transparent" />
            {gridValues.map((value) => {
                const y = mapY(value);
                return (
                    <g key={value}>
                        <line x1={padding.left} x2={width - padding.right} y1={y} y2={y} stroke="rgba(148,163,184,0.26)" strokeDasharray="4 4" />
                        <text x={padding.left - 10} y={y + 4} textAnchor="end" fontSize="13" fill="#cbd5e1">{formatNumber(value, localeCode)}</text>
                    </g>
                );
            })}
            <line x1={padding.left} x2={padding.left} y1={padding.top} y2={height - padding.bottom} stroke="rgba(203,213,225,0.42)" />
            <line x1={padding.left} x2={width - padding.right} y1={height - padding.bottom} y2={height - padding.bottom} stroke="rgba(203,213,225,0.42)" />
            {data.map((point, index) => {
                const x = mapX(index);
                const openY = mapY(point.open);
                const closeY = mapY(point.close);
                const highY = mapY(point.high);
                const lowY = mapY(point.low);
                const color = getMoveColor(symbol, point.open, point.close);
                const bodyY = Math.min(openY, closeY);
                const bodyHeight = Math.max(2, Math.abs(closeY - openY));
                const delayMs = Math.min(index * 12, 520);
                return (
                    <g key={`${point.time}-${index}`}>
                        <line
                            className="stock-candle-stem"
                            x1={x}
                            x2={x}
                            y1={highY}
                            y2={lowY}
                            stroke={color}
                            strokeWidth="2"
                            strokeLinecap="round"
                            style={{ animationDelay: `${delayMs}ms` }}
                        />
                        <rect
                            className="stock-candle-body"
                            x={x - candleWidth / 2}
                            y={bodyY}
                            width={candleWidth}
                            height={bodyHeight}
                            fill={color}
                            rx="2"
                            style={{ animationDelay: `${delayMs + 45}ms` }}
                        />
                        <rect
                            className="stock-candle-hit"
                            x={x - Math.max(step / 2, candleWidth)}
                            y={padding.top}
                            width={Math.max(step, candleWidth * 2)}
                            height={plotHeight}
                            fill="transparent"
                            onMouseEnter={() => setHoveredIndex(index)}
                            onMouseLeave={() => setHoveredIndex(null)}
                        />
                    </g>
                );
            })}
            {hovered && (
                <g pointerEvents="none">
                    <line x1={hoverX} x2={hoverX} y1={padding.top} y2={height - padding.bottom} stroke="rgba(226,232,240,0.65)" strokeDasharray="4 4" />
                    <foreignObject x={tooltipX} y="28" width="214" height="156">
                        <TooltipPanel point={hovered} localeCode={localeCode} isEnglish={isEnglish} />
                    </foreignObject>
                </g>
            )}
        </svg>
    );
}

export default function StockTrendChart({
    data,
    symbol,
    mode,
    onModeChange,
    className,
}: {
    data: StockHistoryPoint[];
    symbol: string;
    mode: StockChartMode;
    onModeChange: (mode: StockChartMode) => void;
    className?: string;
}) {
    const { locale } = useI18n();
    const isEnglish = locale === "en";
    const localeCode = isEnglish ? "en-US" : "zh-TW";
    const modes = modeOptions(isEnglish);
    const chartData = useMemo(() => (
        (Array.isArray(data) ? data : [])
            .map((point) => normalizePoint(point, symbol))
            .filter((point) => point.close > 0)
            .slice(-60)
    ), [data, symbol]);
    const animationKey = useMemo(() => getChartAnimationKey(symbol, mode, chartData), [symbol, mode, chartData]);

    return (
        <div className={cn("flex h-full min-h-[18rem] flex-col text-slate-100", className)}>
            <div className="mb-3 flex flex-wrap items-center gap-1 self-start rounded-md border border-slate-700/80 bg-slate-950/50 p-1">
                {modes.map((item) => (
                    <button
                        key={item.id}
                        type="button"
                        onClick={() => onModeChange(item.id)}
                        className={cn(
                            "rounded px-3 py-1.5 text-xs font-medium transition-colors",
                            mode === item.id ? "bg-cyan-400 text-slate-950" : "text-slate-300 hover:bg-slate-800 hover:text-white"
                        )}
                    >
                        {item.label}
                    </button>
                ))}
            </div>
            <div className="min-h-0 flex-1">
                {chartData.length === 0 ? (
                    <div className="flex h-full items-center justify-center rounded-md border border-dashed border-slate-700 text-sm text-slate-300">
                        {isEnglish ? "No chart data available" : "目前沒有可用圖表資料"}
                    </div>
                ) : mode === "candles" ? (
                    <CandlestickSvg key={animationKey} data={chartData} symbol={symbol} animationKey={animationKey} localeCode={localeCode} isEnglish={isEnglish} />
                ) : mode === "line" ? (
                    <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
                        <LineChart data={chartData} margin={{ top: 10, right: 18, bottom: 8, left: 8 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.24)" />
                            <XAxis dataKey="time" tickFormatter={(value) => dateLabel(value, localeCode)} tick={{ fontSize: 12, fill: "#cbd5e1" }} minTickGap={28} />
                            <YAxis width={58} domain={["auto", "auto"]} tick={{ fontSize: 12, fill: "#cbd5e1" }} />
                            <Tooltip content={<RechartsTooltip localeCode={localeCode} isEnglish={isEnglish} />} cursor={{ stroke: "rgba(226,232,240,0.55)", strokeDasharray: "4 4" }} />
                            <Line type="monotone" dataKey="close" stroke="#22d3ee" strokeWidth={2.5} dot={false} activeDot={{ r: 5, fill: "#22d3ee", stroke: "#0f172a", strokeWidth: 2 }} isAnimationActive />
                        </LineChart>
                    </ResponsiveContainer>
                ) : (
                    <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
                        <BarChart data={chartData} margin={{ top: 10, right: 18, bottom: 8, left: 8 }}>
                            <XAxis dataKey="time" tickFormatter={(value) => dateLabel(value, localeCode)} tick={{ fontSize: 12, fill: "#cbd5e1" }} minTickGap={28} />
                            <YAxis hide />
                            <Tooltip content={<RechartsTooltip localeCode={localeCode} isEnglish={isEnglish} />} cursor={{ fill: "rgba(226,232,240,0.08)" }} />
                            <Bar dataKey="volume" radius={[3, 3, 0, 0]} maxBarSize={18} isAnimationActive>
                                {chartData.map((point) => (
                                    <Cell key={point.time} fill={point.marketColor} />
                                ))}
                            </Bar>
                        </BarChart>
                    </ResponsiveContainer>
                )}
            </div>
        </div>
    );
}
