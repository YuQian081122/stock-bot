"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Loader2, RefreshCw, Search, Star, Trash2 } from "lucide-react";
import { apiDeleteWrite, apiGet, apiPostWrite } from "@/lib/api-client";
import { useI18n } from "@/components/I18nProvider";
import { cn } from "@/lib/utils";
import {
    displayWatchlistGroupName,
    formatStockNumber,
    groupNameForMarket,
    stockDisplayName,
    stockMoveClass,
} from "@/lib/stocks/display";
import type { StockChartMode, StockHistoryPoint } from "../components/StockTrendChart";

const LazyStockTrendChart = dynamic(() => import("../components/StockTrendChart"), { ssr: false });

type WatchlistItem = {
    id: number;
    groupId: number;
    symbol: string;
    yahooSymbol: string;
    name: string;
    market: "tw" | "us" | string;
    sortOrder: number;
};

type WatchlistGroup = {
    id: number;
    name: string;
    sortOrder: number;
    items: WatchlistItem[];
};

type SearchResult = {
    symbol: string;
    yahooSymbol: string;
    name: string;
    market: "tw" | "us";
    exchange?: string;
    dataSource?: string;
};

type SymbolCandidate = SearchResult & {
    status?: string;
    reason?: string;
};

type Quote = {
    yahooSymbol: string;
    name: string;
    market: string;
    price: number;
    change: number;
    changePercent: number;
    currency: string;
};

type NewsItem = {
    title: string;
    url: string;
    snippet?: string;
    source?: string;
};

type SourceStatus = {
    source: string;
    status: string;
    count?: number;
    error?: string;
};

type CachedHistory = {
    points: StockHistoryPoint[];
    dataQuality?: string;
    sourceStatus?: SourceStatus[];
    symbolCandidates?: SymbolCandidate[];
};

export default function WatchlistPage() {
    const { locale } = useI18n();
    const isEnglish = locale === "en";
    const localeCode = isEnglish ? "en-US" : "zh-TW";
    const [groups, setGroups] = useState<WatchlistGroup[]>([]);
    const [selectedGroupId, setSelectedGroupId] = useState<number | null>(null);
    const [selectedItem, setSelectedItem] = useState<WatchlistItem | null>(null);
    const [quote, setQuote] = useState<Quote | null>(null);
    const [historyState, setHistoryState] = useState<CachedHistory>({ points: [] });
    const [news, setNews] = useState<NewsItem[]>([]);
    const [chartMode, setChartMode] = useState<StockChartMode>("candles");
    const [searchText, setSearchText] = useState("");
    const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
    const [symbolCandidates, setSymbolCandidates] = useState<SymbolCandidate[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isChartLoading, setIsChartLoading] = useState(false);
    const [isNewsLoading, setIsNewsLoading] = useState(false);
    const [isSearching, setIsSearching] = useState(false);
    const [message, setMessage] = useState("");

    const selectionSeqRef = useRef(0);
    const quoteCacheRef = useRef(new Map<string, Quote | null>());
    const historyCacheRef = useRef(new Map<string, CachedHistory>());
    const newsCacheRef = useRef(new Map<string, NewsItem[]>());
    const inFlightRef = useRef(new Map<string, Promise<unknown>>());

    const selectedGroup = useMemo(
        () => groups.find((group) => group.id === selectedGroupId) || groups[0] || null,
        [groups, selectedGroupId]
    );

    const fetchOnce = useCallback(<T,>(key: string, loader: () => Promise<T>, timeoutMs = 15000) => {
        const existing = inFlightRef.current.get(key) as Promise<T> | undefined;
        if (existing) return existing;
        const promise = Promise.race([
            loader(),
            new Promise<T>((_, reject) => {
                window.setTimeout(() => reject(new Error(isEnglish ? "Request timed out." : "請求逾時。")), timeoutMs);
            }),
        ]).finally(() => {
            inFlightRef.current.delete(key);
        });
        inFlightRef.current.set(key, promise);
        return promise;
    }, [isEnglish]);

    const fetchQuoteFor = useCallback((item: WatchlistItem) => {
        const key = item.yahooSymbol;
        if (quoteCacheRef.current.has(key)) return Promise.resolve(quoteCacheRef.current.get(key) || null);
        return fetchOnce(`quote:${key}`, async () => {
            const data = await apiGet<{ quotes?: Quote[] }>(`/api/stocks/quotes?symbols=${encodeURIComponent(key)}`);
            const nextQuote = Array.isArray(data.quotes) ? data.quotes[0] || null : null;
            quoteCacheRef.current.set(key, nextQuote);
            return nextQuote;
        });
    }, [fetchOnce]);

    const fetchHistoryFor = useCallback((item: WatchlistItem) => {
        const key = `${item.yahooSymbol}:3mo:1d`;
        if (historyCacheRef.current.has(key)) return Promise.resolve(historyCacheRef.current.get(key) || { points: [] });
        return fetchOnce(`history:${key}`, async () => {
            const data = await apiGet<{
                history?: { points?: StockHistoryPoint[]; dataQuality?: string };
                sourceStatus?: SourceStatus[];
                symbolCandidates?: SymbolCandidate[];
            }>(`/api/stocks/history?symbol=${encodeURIComponent(item.yahooSymbol)}&range=3mo&interval=1d`);
            const cached: CachedHistory = {
                points: Array.isArray(data.history?.points) ? data.history.points.slice(-60) : [],
                dataQuality: data.history?.dataQuality,
                sourceStatus: data.sourceStatus,
                symbolCandidates: data.symbolCandidates,
            };
            historyCacheRef.current.set(key, cached);
            return cached;
        });
    }, [fetchOnce]);

    const fetchNewsFor = useCallback((item: WatchlistItem) => {
        const key = item.yahooSymbol;
        if (newsCacheRef.current.has(key)) return Promise.resolve(newsCacheRef.current.get(key) || []);
        return fetchOnce(`news:${key}`, async () => {
            const data = await apiGet<{ news?: { results?: NewsItem[] } }>(`/api/stocks/news?symbol=${encodeURIComponent(key)}&name=${encodeURIComponent(item.name)}`);
            const nextNews = Array.isArray(data.news?.results) ? data.news.results.slice(0, 4) : [];
            newsCacheRef.current.set(key, nextNews);
            return nextNews;
        });
    }, [fetchOnce]);

    const prefetchGroup = useCallback((group: WatchlistGroup | null) => {
        if (!group) return;
        group.items.slice(0, 3).forEach((item) => {
            void fetchQuoteFor(item).catch(() => null);
            void fetchHistoryFor(item).catch(() => null);
        });
    }, [fetchHistoryFor, fetchQuoteFor]);

    const selectItem = useCallback(async (item: WatchlistItem) => {
        const seq = selectionSeqRef.current + 1;
        selectionSeqRef.current = seq;
        setSelectedItem(item);
        setMessage("");

        const historyKey = `${item.yahooSymbol}:3mo:1d`;
        const cachedQuote = quoteCacheRef.current.get(item.yahooSymbol);
        const cachedHistory = historyCacheRef.current.get(historyKey);
        const cachedNews = newsCacheRef.current.get(item.yahooSymbol);

        setQuote(cachedQuote || null);
        setHistoryState(cachedHistory || { points: [] });
        setNews(cachedNews || []);
        setIsChartLoading(!cachedQuote || !cachedHistory);
        setIsNewsLoading(!cachedNews);

        try {
            const [nextQuote, nextHistory] = await Promise.all([fetchQuoteFor(item), fetchHistoryFor(item)]);
            if (selectionSeqRef.current !== seq) return;
            setQuote(nextQuote);
            setHistoryState(nextHistory);
        } catch (error) {
            if (selectionSeqRef.current === seq) {
                setMessage(error instanceof Error ? error.message : (isEnglish ? "Failed to load stock data." : "股票資料讀取失敗。"));
                setHistoryState({ points: [], dataQuality: "not-found" });
            }
        } finally {
            if (selectionSeqRef.current === seq) setIsChartLoading(false);
        }

        void fetchNewsFor(item)
            .then((nextNews) => {
                if (selectionSeqRef.current === seq) setNews(nextNews);
            })
            .catch(() => {
                if (selectionSeqRef.current === seq) setNews([]);
            })
            .finally(() => {
                if (selectionSeqRef.current === seq) setIsNewsLoading(false);
            });
    }, [fetchHistoryFor, fetchNewsFor, fetchQuoteFor, isEnglish]);

    async function loadWatchlist() {
        setIsLoading(true);
        try {
            const data = await apiGet<{ groups?: WatchlistGroup[] }>("/api/stocks/watchlist");
            const nextGroups = Array.isArray(data.groups) ? data.groups : [];
            setGroups(nextGroups);
            const nextGroupId = selectedGroupId || nextGroups[0]?.id || null;
            setSelectedGroupId(nextGroupId);
            const nextGroup = nextGroups.find((group) => group.id === nextGroupId) || nextGroups[0] || null;
            prefetchGroup(nextGroup);

            const stillExists = selectedItem && nextGroups.some((group) => group.items.some((item) => item.id === selectedItem.id));
            if (!stillExists) {
                const firstItem = nextGroup?.items[0] || nextGroups[0]?.items[0] || null;
                if (firstItem) void selectItem(firstItem);
                else {
                    setSelectedItem(null);
                    setQuote(null);
                    setHistoryState({ points: [] });
                    setNews([]);
                }
            }
        } catch (error) {
            setMessage(error instanceof Error ? error.message : (isEnglish ? "Failed to load watchlist." : "關注清單讀取失敗。"));
        } finally {
            setIsLoading(false);
        }
    }

    useEffect(() => {
        void loadWatchlist();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        prefetchGroup(selectedGroup);
    }, [prefetchGroup, selectedGroup]);

    useEffect(() => {
        const query = searchText.trim();
        if (!query) {
            setSearchResults([]);
            setSymbolCandidates([]);
            return;
        }
        const timer = window.setTimeout(async () => {
            setIsSearching(true);
            try {
                const data = await apiGet<{ results?: SearchResult[]; symbolCandidates?: SymbolCandidate[] }>(`/api/stocks/search?q=${encodeURIComponent(query)}`);
                setSearchResults(Array.isArray(data.results) ? data.results.slice(0, 8) : []);
                setSymbolCandidates(Array.isArray(data.symbolCandidates) ? data.symbolCandidates.slice(0, 4) : []);
            } catch {
                setSearchResults([]);
                setSymbolCandidates([]);
            } finally {
                setIsSearching(false);
            }
        }, 250);
        return () => window.clearTimeout(timer);
    }, [searchText]);

    async function addSearchResult(result: SearchResult) {
        const data = await apiPostWrite<{ groups?: WatchlistGroup[] }>("/api/stocks/watchlist/items", {
            symbol: result.symbol,
            yahooSymbol: result.yahooSymbol,
            name: result.name,
            market: result.market,
        });
        if (Array.isArray(data.groups)) {
            setGroups(data.groups);
            const targetGroupName = groupNameForMarket(result.market, false);
            const targetGroup = data.groups.find((group) => group.name === targetGroupName) || data.groups[0];
            setSelectedGroupId(targetGroup?.id || null);
            const added = targetGroup?.items.find((item) => item.yahooSymbol === result.yahooSymbol);
            if (added) void selectItem(added);
        }
        setSearchText("");
        setSearchResults([]);
        setSymbolCandidates([]);
    }

    async function deleteItem(item: WatchlistItem) {
        const data = await apiDeleteWrite<{ groups?: WatchlistGroup[] }>(`/api/stocks/watchlist/items/${item.id}`);
        if (Array.isArray(data.groups)) setGroups(data.groups);
        if (selectedItem?.id === item.id) {
            setSelectedItem(null);
            setQuote(null);
            setHistoryState({ points: [] });
            setNews([]);
        }
    }

    return (
        <div className="flex-1 overflow-y-auto">
            <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-4 py-5 md:px-6">
                <header className="border-b border-border/60 pb-5">
                    <p className="text-sm font-medium text-primary">{isEnglish ? "Portfolio View" : "投資組合"}</p>
                    <h1 className="mt-1 text-2xl font-semibold tracking-tight md:text-3xl">{isEnglish ? "Watchlist" : "關注清單"}</h1>
                </header>

                {message && <div className="rounded-md border border-border/70 bg-secondary/35 px-4 py-3 text-sm text-slate-200">{message}</div>}

                <div className="grid gap-5 xl:grid-cols-[18rem_minmax(0,1fr)]">
                    <aside className="space-y-4">
                        <section className="rounded-lg border border-border/70 bg-card/60 p-4">
                            <div className="flex items-center justify-between">
                                <h2 className="font-semibold">{isEnglish ? "Groups" : "分區"}</h2>
                                {isLoading && <Loader2 className="h-4 w-4 animate-spin text-primary" />}
                            </div>
                            <div className="mt-3 grid grid-cols-2 gap-2 xl:grid-cols-1">
                                {groups.map((group) => (
                                    <button
                                        key={group.id}
                                        type="button"
                                        onClick={() => setSelectedGroupId(group.id)}
                                        className={cn(
                                            "rounded-md border px-3 py-3 text-left transition-colors",
                                            selectedGroup?.id === group.id ? "border-primary/60 bg-primary/15 text-white" : "border-border/70 bg-background/45 text-slate-200 hover:bg-secondary/60"
                                        )}
                                    >
                                        <span className="block text-sm font-semibold">{displayWatchlistGroupName(group.name, isEnglish)}</span>
                                        <span className="mt-1 block text-xs text-slate-400">{group.items.length} {isEnglish ? "stocks" : "檔股票"}</span>
                                    </button>
                                ))}
                            </div>
                        </section>

                        <section className="rounded-lg border border-border/70 bg-card/60 p-4">
                            <h2 className="font-semibold">{isEnglish ? "Add Stock" : "加入股票"}</h2>
                            <div className="mt-2 flex items-center gap-2 rounded-md border border-border bg-background px-3 py-2">
                                <Search className="h-4 w-4 text-slate-400" />
                                <input
                                    value={searchText}
                                    onChange={(event) => setSearchText(event.target.value)}
                                    placeholder={isEnglish ? "Search 2330, 0050, NVDA" : "搜尋 2330、0050、NVDA"}
                                    className="min-w-0 flex-1 bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
                                />
                                {isSearching && <RefreshCw className="h-4 w-4 animate-spin text-slate-400" />}
                            </div>
                            <div className="mt-3 space-y-2">
                                {searchResults.map((result) => (
                                    <button key={result.yahooSymbol} type="button" onClick={() => void addSearchResult(result)} className="flex w-full items-center justify-between rounded-md border border-border/70 bg-background/45 px-3 py-2 text-left text-sm hover:bg-secondary">
                                        <span className="min-w-0">
                                            <span className="block truncate font-medium text-slate-100">{stockDisplayName(result.name, result.yahooSymbol, isEnglish)}</span>
                                            <span className="text-xs text-slate-400">{result.yahooSymbol} · {groupNameForMarket(result.market, isEnglish)}</span>
                                        </span>
                                        <Star className="h-4 w-4 text-primary" />
                                    </button>
                                ))}
                                {symbolCandidates.length > 0 && (
                                    <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs leading-5 text-amber-100">
                                        {isEnglish ? "Exact quote data was not confirmed. Possible candidates:" : "尚未確認可用行情，可能的候選代號："}
                                        <div className="mt-1 space-y-1">
                                            {symbolCandidates.map((candidate) => (
                                                <div key={candidate.yahooSymbol}>{candidate.yahooSymbol} · {candidate.reason || (isEnglish ? "candidate from public sources" : "公開來源候選")}</div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </section>
                    </aside>

                    <main className="space-y-5">
                        <section className="rounded-lg border border-border/70 bg-card/60 p-4">
                            <h2 className="font-semibold">{displayWatchlistGroupName(selectedGroup?.name, isEnglish)}</h2>
                            <div className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                                {(selectedGroup?.items || []).map((item) => (
                                    <button key={item.id} type="button" onClick={() => void selectItem(item)} className={cn("rounded-md border px-3 py-3 text-left", selectedItem?.id === item.id ? "border-primary/60 bg-primary/15" : "border-border/70 bg-background/45 hover:bg-secondary")}>
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="min-w-0">
                                                <p className="truncate text-sm font-semibold text-slate-100">{stockDisplayName(item.name, item.yahooSymbol, isEnglish)}</p>
                                                <p className="text-xs text-slate-400">{item.yahooSymbol}</p>
                                            </div>
                                            <span onClick={(event) => { event.stopPropagation(); void deleteItem(item); }} className="rounded border border-border px-1.5 py-1 text-slate-400 hover:text-red-400" aria-label={isEnglish ? "Remove stock" : "移除股票"}>
                                                <Trash2 className="h-3.5 w-3.5" />
                                            </span>
                                        </div>
                                    </button>
                                ))}
                                {selectedGroup && selectedGroup.items.length === 0 && (
                                    <p className="rounded-md border border-dashed border-border px-3 py-8 text-center text-sm text-slate-400 md:col-span-2 xl:col-span-3">
                                        {isEnglish ? "This group has no stocks yet. Use search on the left to add one." : "這個分區還沒有股票，可以用左側搜尋加入。"}
                                    </p>
                                )}
                            </div>
                        </section>

                        <section className="rounded-lg border border-border/70 bg-card/60 p-4">
                            <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                                <div>
                                    <p className="text-sm text-slate-400">{isEnglish ? "Current target" : "目前標的"}</p>
                                    <h2 className="text-xl font-semibold text-slate-50">
                                        {quote
                                            ? stockDisplayName(quote.name, quote.yahooSymbol, isEnglish)
                                            : selectedItem ? stockDisplayName(selectedItem.name, selectedItem.yahooSymbol, isEnglish) : (isEnglish ? "Select a stock" : "選擇一檔股票")}
                                    </h2>
                                </div>
                                {quote && (
                                    <div className="text-left sm:text-right">
                                        <p className="text-2xl font-semibold text-slate-50">{formatStockNumber(quote.price, localeCode)}</p>
                                        <p className={cn("text-sm font-medium", stockMoveClass(quote.change, quote.changePercent, quote.market || quote.yahooSymbol))}>
                                            {quote.change >= 0 ? "+" : ""}{formatStockNumber(quote.change, localeCode)} ({quote.changePercent >= 0 ? "+" : ""}{formatStockNumber(quote.changePercent, localeCode)}%)
                                        </p>
                                    </div>
                                )}
                            </div>
                            {isChartLoading && <p className="mb-2 text-xs text-slate-400">{isEnglish ? "Updating quote and chart..." : "正在更新報價與圖表..."}</p>}
                            {historyState.dataQuality === "not-found" && historyState.points.length === 0 && (
                                <div className="mb-3 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm leading-6 text-amber-100">
                                    {isEnglish
                                        ? "No usable Yahoo history was found for this symbol. The system tried TW/TWO fallback and crawler-assisted candidate lookup."
                                        : "這個代號目前找不到可用 Yahoo 歷史資料。系統已嘗試 TW/TWO 後綴與爬蟲候選查詢。"}
                                    {Array.isArray(historyState.symbolCandidates) && historyState.symbolCandidates.length > 0 && (
                                        <div className="mt-1 text-xs">
                                            {isEnglish ? "Candidates: " : "候選代號："}{historyState.symbolCandidates.map((item) => item.yahooSymbol).join(", ")}
                                        </div>
                                    )}
                                </div>
                            )}
                            <div className="h-80 min-w-0">
                                <LazyStockTrendChart data={historyState.points} symbol={quote?.market || selectedItem?.yahooSymbol || ""} mode={chartMode} onModeChange={setChartMode} />
                            </div>
                        </section>

                        <section className="rounded-lg border border-border/70 bg-card/60 p-4">
                            <div className="flex items-center justify-between">
                                <h2 className="font-semibold">{isEnglish ? "News Summary" : "新聞摘要"}</h2>
                                {isNewsLoading && <RefreshCw className="h-4 w-4 animate-spin text-slate-400" />}
                            </div>
                            <div className="mt-3 grid gap-3 md:grid-cols-2">
                                {news.map((item) => (
                                    <a key={`${item.url}-${item.title}`} href={item.url} target="_blank" rel="noreferrer" className="rounded-md border border-border/70 bg-background/45 p-3 hover:bg-secondary/45">
                                        <p className="line-clamp-2 text-sm font-medium text-slate-100">{item.title}</p>
                                        <p className="mt-2 line-clamp-2 text-xs leading-5 text-slate-400">{item.snippet || item.source || (isEnglish ? "No summary" : "無摘要")}</p>
                                    </a>
                                ))}
                                {!isNewsLoading && news.length === 0 && (
                                    <p className="rounded-md border border-dashed border-border px-3 py-6 text-center text-sm text-slate-400 md:col-span-2">
                                        {isEnglish ? "Select a stock to load news." : "選擇股票後會載入新聞。"}
                                    </p>
                                )}
                            </div>
                        </section>
                    </main>
                </div>
            </div>
        </div>
    );
}
