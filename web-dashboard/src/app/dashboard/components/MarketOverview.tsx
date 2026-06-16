"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { BarChart3, Clock3, Newspaper, RefreshCw, Search, Star, TrendingDown, TrendingUp } from "lucide-react";
import { apiGet, apiPostWrite } from "@/lib/api-client";
import { useI18n } from "@/components/I18nProvider";
import { DashboardNavLink } from "@/components/NavigationTransition";
import { cn } from "@/lib/utils";
import {
    displayWatchlistGroupName,
    formatStockNumber,
    marketDisplayName,
    stockDisplayName,
    stockMoveClass,
} from "@/lib/stocks/display";
import type { StockChartMode, StockHistoryPoint } from "./StockTrendChart";

const LazyStockTrendChart = dynamic(() => import("./StockTrendChart"), { ssr: false });

const AUTO_REFRESH_MS = 60 * 1000;

type WatchlistItem = {
    id: number;
    yahooSymbol: string;
    name: string;
    market: "tw" | "us" | string;
};

type WatchlistGroup = {
    id: number;
    name: string;
    items: WatchlistItem[];
};

type Quote = {
    symbol: string;
    yahooSymbol: string;
    name: string;
    market: "tw" | "us" | string;
    currency: string;
    price: number;
    change: number;
    changePercent: number;
    volume: number;
    dataSource?: string;
    lastUpdatedAt?: string;
};

type NewsItem = {
    title: string;
    url: string;
    snippet?: string;
    source?: string;
    publishedAt?: string;
};

type SourceStatus = {
    source: string;
    status: string;
    count?: number;
    error?: string;
};

type SearchResult = {
    symbol: string;
    yahooSymbol: string;
    name: string;
    market: "tw" | "us";
};

function flattenWatchlist(groups: WatchlistGroup[]) {
    return groups.flatMap((group) => group.items || []);
}

export default function MarketOverview() {
    const { locale } = useI18n();
    const isEnglish = locale === "en";
    const localeCode = isEnglish ? "en-US" : "zh-TW";
    const [groups, setGroups] = useState<WatchlistGroup[]>([]);
    const [quotes, setQuotes] = useState<Quote[]>([]);
    const [selectedSymbol, setSelectedSymbol] = useState("");
    const [history, setHistory] = useState<StockHistoryPoint[]>([]);
    const [chartMode, setChartMode] = useState<StockChartMode>("candles");
    const [news, setNews] = useState<NewsItem[]>([]);
    const [sourceStatus, setSourceStatus] = useState<SourceStatus[]>([]);
    const [searchText, setSearchText] = useState("");
    const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isSearching, setIsSearching] = useState(false);
    const [errorMessage, setErrorMessage] = useState("");
    const [lastUpdatedAt, setLastUpdatedAt] = useState("");

    const watchlist = useMemo(() => flattenWatchlist(groups), [groups]);
    const selectedQuote = useMemo(
        () => quotes.find((quote) => quote.yahooSymbol === selectedSymbol) || quotes[0] || null,
        [quotes, selectedSymbol]
    );

    const loadWatchlist = useCallback(async () => {
        const data = await apiGet<{ groups?: WatchlistGroup[] }>("/api/stocks/watchlist");
        const nextGroups = Array.isArray(data.groups) ? data.groups : [];
        setGroups(nextGroups);
        const items = flattenWatchlist(nextGroups);
        setSelectedSymbol((current) => current || items[0]?.yahooSymbol || "");
        return items;
    }, []);

    const loadMarketData = useCallback(async (symbolOverride?: string, explicitItems?: WatchlistItem[]) => {
        const items = explicitItems || watchlist;
        const symbols = items.map((item) => item.yahooSymbol).filter(Boolean);
        const targetSymbol = symbolOverride || selectedSymbol || symbols[0] || "";
        setIsLoading(true);
        setErrorMessage("");
        try {
            if (!symbols.length || !targetSymbol) {
                setQuotes([]);
                setHistory([]);
                setNews([]);
                setSourceStatus([]);
                return;
            }

            const [quotesPayload, historyPayload, newsPayload] = await Promise.all([
                apiGet<{ quotes?: Quote[]; generatedAt?: string }>(`/api/stocks/quotes?symbols=${encodeURIComponent(symbols.join(","))}`),
                apiGet<{ history?: { points?: StockHistoryPoint[] } }>(`/api/stocks/history?symbol=${encodeURIComponent(targetSymbol)}&range=3mo&interval=1d`),
                apiGet<{ news?: { results?: NewsItem[]; sourceStatus?: SourceStatus[] }; generatedAt?: string }>(`/api/stocks/news?symbol=${encodeURIComponent(targetSymbol)}`),
            ]);

            setQuotes(Array.isArray(quotesPayload.quotes) ? quotesPayload.quotes : []);
            setHistory(Array.isArray(historyPayload.history?.points) ? historyPayload.history.points.slice(-60) : []);
            setNews(Array.isArray(newsPayload.news?.results) ? newsPayload.news.results.slice(0, 5) : []);
            setSourceStatus(Array.isArray(newsPayload.news?.sourceStatus) ? newsPayload.news.sourceStatus : []);
            setLastUpdatedAt(quotesPayload.generatedAt || newsPayload.generatedAt || new Date().toISOString());
        } catch (error) {
            setErrorMessage(error instanceof Error ? error.message : (isEnglish ? "Failed to load market data." : "市場資料讀取失敗。"));
        } finally {
            setIsLoading(false);
        }
    }, [isEnglish, selectedSymbol, watchlist]);

    useEffect(() => {
        void loadWatchlist().then((items) => loadMarketData(undefined, items));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        const timer = window.setInterval(() => {
            void loadMarketData();
        }, AUTO_REFRESH_MS);
        return () => window.clearInterval(timer);
    }, [loadMarketData]);

    useEffect(() => {
        const query = searchText.trim();
        if (!query) {
            setSearchResults([]);
            return;
        }
        const timer = window.setTimeout(async () => {
            setIsSearching(true);
            try {
                const payload = await apiGet<{ results?: SearchResult[] }>(`/api/stocks/search?q=${encodeURIComponent(query)}`);
                setSearchResults(Array.isArray(payload.results) ? payload.results.slice(0, 6) : []);
            } catch {
                setSearchResults([]);
            } finally {
                setIsSearching(false);
            }
        }, 250);
        return () => window.clearTimeout(timer);
    }, [searchText]);

    const addToWatchlist = async (result: SearchResult) => {
        const data = await apiPostWrite<{ groups?: WatchlistGroup[] }>("/api/stocks/watchlist/items", {
            symbol: result.symbol,
            yahooSymbol: result.yahooSymbol,
            name: result.name,
            market: result.market,
        });
        const nextGroups = Array.isArray(data.groups) ? data.groups : [];
        setGroups(nextGroups);
        setSelectedSymbol(result.yahooSymbol);
        setSearchText("");
        setSearchResults([]);
        void loadMarketData(result.yahooSymbol, flattenWatchlist(nextGroups));
    };

    const selectSymbol = (symbol: string) => {
        setSelectedSymbol(symbol);
        void loadMarketData(symbol);
    };

    const marketBreadth = useMemo(() => {
        const up = quotes.filter((quote) => quote.changePercent >= 0).length;
        const down = quotes.length - up;
        return { up, down };
    }, [quotes]);

    return (
        <div className="flex-1 overflow-y-auto">
            <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-4 py-5 md:px-6">
                <header className="flex flex-col gap-4 border-b border-border/60 pb-5 lg:flex-row lg:items-end lg:justify-between">
                    <div>
                        <p className="text-sm font-medium text-primary">{isEnglish ? "Market Overview" : "市場總覽"}</p>
                        <h1 className="mt-1 text-2xl font-semibold tracking-tight md:text-3xl">Stock Helper</h1>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                        <span className="inline-flex items-center gap-1 rounded-md border border-border/70 px-2.5 py-1.5">
                            <Clock3 className="h-3.5 w-3.5" />
                            {lastUpdatedAt
                                ? `${isEnglish ? "Updated" : "更新"}：${new Date(lastUpdatedAt).toLocaleTimeString(localeCode)}`
                                : (isEnglish ? "Not updated yet" : "尚未更新")}
                        </span>
                        <button
                            type="button"
                            onClick={() => void loadMarketData()}
                            className="inline-flex items-center gap-1 rounded-md border border-border/70 px-2.5 py-1.5 text-foreground transition-colors hover:bg-secondary"
                        >
                            <RefreshCw className={cn("h-3.5 w-3.5", isLoading && "animate-spin")} />
                            {isEnglish ? "Refresh" : "重新整理"}
                        </button>
                    </div>
                </header>

                <section className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(18rem,0.9fr)]">
                    <div className="rounded-lg border border-border/70 bg-card/60 p-4">
                        <label className="text-sm font-medium">{isEnglish ? "Search and add stocks" : "搜尋並加入股票"}</label>
                        <div className="mt-2 flex items-center gap-2 rounded-md border border-border bg-background px-3 py-2">
                            <Search className="h-4 w-4 text-slate-400" />
                            <input
                                value={searchText}
                                onChange={(event) => setSearchText(event.target.value)}
                                placeholder={isEnglish ? "Enter 2330, TSM, NVDA..." : "輸入 2330、0050、NVDA..."}
                                className="min-w-0 flex-1 bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
                            />
                            {isSearching && <RefreshCw className="h-4 w-4 animate-spin text-slate-400" />}
                        </div>
                        {searchResults.length > 0 && (
                            <div className="mt-3 grid gap-2 sm:grid-cols-2">
                                {searchResults.map((result) => (
                                    <button
                                        key={`${result.yahooSymbol}-${result.name}`}
                                        type="button"
                                        onClick={() => void addToWatchlist(result)}
                                        className="flex items-center justify-between rounded-md border border-border/70 bg-secondary/25 px-3 py-2 text-left text-sm transition-colors hover:bg-secondary"
                                    >
                                        <span className="min-w-0">
                                            <span className="block truncate font-medium text-slate-100">
                                                {stockDisplayName(result.name, result.yahooSymbol, isEnglish)}
                                            </span>
                                            <span className="text-xs text-slate-400">{result.yahooSymbol} · {marketDisplayName(result.market, isEnglish)}</span>
                                        </span>
                                        <Star className="h-4 w-4 text-primary" />
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    <div className="grid grid-cols-2 gap-3 rounded-lg border border-border/70 bg-card/60 p-4">
                        <div>
                            <p className="text-xs text-slate-400">{isEnglish ? "Up" : "上漲"}</p>
                            <p className="mt-1 flex items-center gap-1 text-2xl font-semibold text-emerald-400">
                                <TrendingUp className="h-5 w-5" />
                                {marketBreadth.up}
                            </p>
                        </div>
                        <div>
                            <p className="text-xs text-slate-400">{isEnglish ? "Down" : "下跌"}</p>
                            <p className="mt-1 flex items-center gap-1 text-2xl font-semibold text-red-400">
                                <TrendingDown className="h-5 w-5" />
                                {marketBreadth.down}
                            </p>
                        </div>
                        <div className="col-span-2 text-xs leading-5 text-slate-400">
                            {isEnglish
                                ? "Taiwan and US stocks use their own up/down color convention. Cached data keeps switching responsive while fresh quotes load in the background."
                                : "台股與美股會自動使用各自的漲跌色。快取資料會先顯示，新的報價在背景更新。"}
                        </div>
                    </div>
                </section>

                {errorMessage && (
                    <div className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
                        {errorMessage}
                    </div>
                )}

                <section className="grid gap-5 xl:grid-cols-[21rem_minmax(0,1fr)]">
                    <div className="rounded-lg border border-border/70 bg-card/60 p-4">
                        <div className="mb-3 flex items-center justify-between">
                            <h2 className="font-semibold">{isEnglish ? "Watchlist" : "關注清單"}</h2>
                            <DashboardNavLink
                                href="/dashboard/watchlist"
                                className="text-xs text-primary hover:underline"
                            >
                                {isEnglish ? "Manage" : "管理"}
                            </DashboardNavLink>
                        </div>
                        <div className="space-y-4">
                            {groups.map((group) => (
                                <div key={group.id}>
                                    <p className="mb-2 text-xs font-medium text-slate-400">{displayWatchlistGroupName(group.name, isEnglish)}</p>
                                    <div className="space-y-2">
                                        {group.items.map((item) => {
                                            const quote = quotes.find((entry) => entry.yahooSymbol === item.yahooSymbol);
                                            const isActive = item.yahooSymbol === selectedSymbol;
                                            return (
                                                <button
                                                    key={item.id}
                                                    type="button"
                                                    onClick={() => selectSymbol(item.yahooSymbol)}
                                                    className={cn(
                                                        "w-full rounded-md border px-3 py-2 text-left transition-colors",
                                                        isActive ? "border-primary/60 bg-primary/15" : "border-border/70 bg-background/45 hover:bg-secondary/45"
                                                    )}
                                                >
                                                    <div className="flex items-start justify-between gap-3">
                                                        <div className="min-w-0">
                                                            <p className="truncate text-sm font-medium text-slate-100">{stockDisplayName(quote?.name || item.name, item.yahooSymbol, isEnglish)}</p>
                                                            <p className="text-xs text-slate-400">{item.yahooSymbol}</p>
                                                        </div>
                                                        {quote && (
                                                            <div className="text-right">
                                                                <p className="text-sm font-semibold text-slate-100">{formatStockNumber(quote.price, localeCode)}</p>
                                                                <p className={cn("text-xs font-medium", stockMoveClass(quote.change, quote.changePercent, quote.market || quote.yahooSymbol))}>
                                                                    {quote.changePercent >= 0 ? "+" : ""}{formatStockNumber(quote.changePercent, localeCode)}%
                                                                </p>
                                                            </div>
                                                        )}
                                                    </div>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            ))}
                            {watchlist.length === 0 && (
                                <p className="rounded-md border border-dashed border-border px-3 py-6 text-center text-sm text-slate-400">
                                    {isEnglish ? "No watchlist stocks yet. Use the search box above to add one." : "目前沒有關注股票。可以用上方搜尋加入。"}
                                </p>
                            )}
                        </div>
                    </div>

                    <div className="space-y-5">
                        <section className="rounded-lg border border-border/70 bg-card/60 p-4">
                            <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                                <div>
                                    <p className="text-sm text-slate-400">{isEnglish ? "Current target" : "目前標的"}</p>
                                    <h2 className="text-xl font-semibold text-slate-50">
                                        {selectedQuote
                                            ? stockDisplayName(selectedQuote.name, selectedQuote.yahooSymbol, isEnglish)
                                            : selectedSymbol || (isEnglish ? "Select a stock" : "選擇一檔股票")}
                                    </h2>
                                </div>
                                {selectedQuote && (
                                    <div className="text-left sm:text-right">
                                        <p className="text-2xl font-semibold text-slate-50">{formatStockNumber(selectedQuote.price, localeCode)}</p>
                                        <p className={cn("text-sm font-medium", stockMoveClass(selectedQuote.change, selectedQuote.changePercent, selectedQuote.market || selectedQuote.yahooSymbol))}>
                                            {selectedQuote.change >= 0 ? "+" : ""}{formatStockNumber(selectedQuote.change, localeCode)} ({selectedQuote.changePercent >= 0 ? "+" : ""}{formatStockNumber(selectedQuote.changePercent, localeCode)}%)
                                        </p>
                                    </div>
                                )}
                            </div>
                            <div className="h-80 min-w-0">
                                <LazyStockTrendChart
                                    data={history}
                                    symbol={selectedQuote?.market || selectedQuote?.yahooSymbol || selectedSymbol}
                                    mode={chartMode}
                                    onModeChange={setChartMode}
                                />
                            </div>
                        </section>

                        <section className="rounded-lg border border-border/70 bg-card/60 p-4">
                            <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                <h2 className="flex items-center gap-2 font-semibold">
                                    <Newspaper className="h-4 w-4 text-primary" />
                                    {isEnglish ? "News Summary" : "新聞摘要"}
                                </h2>
                                <div className="flex flex-wrap gap-1.5">
                                    {sourceStatus.map((source) => (
                                        <span key={`${source.source}-${source.status}`} className="rounded-md border border-border/70 px-2 py-1 text-[11px] text-slate-400" title={source.error || undefined}>
                                            {source.source}: {source.status} {typeof source.count === "number" ? `(${source.count})` : ""}
                                        </span>
                                    ))}
                                </div>
                            </div>
                            <div className="grid gap-3 md:grid-cols-2">
                                {news.map((item) => (
                                    <a key={`${item.url}-${item.title}`} href={item.url} target="_blank" rel="noreferrer" className="rounded-md border border-border/70 bg-background/45 p-3 transition-colors hover:bg-secondary/45">
                                        <p className="line-clamp-2 text-sm font-medium leading-5 text-slate-100">{item.title}</p>
                                        <p className="mt-2 line-clamp-2 text-xs leading-5 text-slate-400">{item.snippet || item.source || (isEnglish ? "No summary" : "無摘要")}</p>
                                        <p className="mt-2 text-[11px] text-primary">{item.source || (isEnglish ? "News source" : "新聞來源")}</p>
                                    </a>
                                ))}
                                {news.length === 0 && (
                                    <p className="rounded-md border border-dashed border-border px-3 py-6 text-center text-sm text-slate-400 md:col-span-2">
                                        {isEnglish ? "Add and select a stock to load news." : "加入並選擇股票後會載入新聞。"}
                                    </p>
                                )}
                            </div>
                        </section>
                    </div>
                </section>

                <footer className="flex items-center gap-2 pb-3 text-xs text-slate-400">
                    <BarChart3 className="h-3.5 w-3.5" />
                    {isEnglish ? "Data is for research and display only, not investment advice." : "資料僅供研究與展示，不構成投資建議。"}
                </footer>
            </div>
        </div>
    );
}
