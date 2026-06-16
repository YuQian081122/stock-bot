"use client";

import React, { useEffect, useState } from "react";
import { Loader2, Search, ShieldCheck, Star } from "lucide-react";
import { apiGet, apiPostWrite } from "@/lib/api-client";
import { useI18n } from "@/components/I18nProvider";
import { cn } from "@/lib/utils";

type SearchResult = {
    symbol: string;
    yahooSymbol: string;
    name: string;
    market: "tw" | "us";
    exchange?: string;
    dataSource?: string;
};

type SourceStatus = {
    source: string;
    status: string;
    count?: number;
    error?: string;
};

type SearchResponse = {
    results?: SearchResult[];
    sourceStatus?: SourceStatus[];
};

type Quote = {
    yahooSymbol: string;
    name: string;
    price: number;
    changePercent: number;
    currency: string;
    lastUpdatedAt?: string;
};

function formatNumber(value: number, locale = "zh-TW") {
    if (!Number.isFinite(value)) return "-";
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value);
}

function stockLabel(name: string | undefined, symbol: string | undefined, isEnglish: boolean) {
    const safeName = String(name || "").trim();
    const safeSymbol = String(symbol || "").trim();
    if (isEnglish) return safeSymbol || safeName || "-";
    return [safeName, safeSymbol].filter(Boolean).join(" ") || "-";
}

export default function StocksPage() {
    const { locale } = useI18n();
    const isEnglish = locale === "en";
    const localeCode = isEnglish ? "en-US" : "zh-TW";
    const [query, setQuery] = useState("");
    const [results, setResults] = useState<SearchResult[]>([]);
    const [sourceStatus, setSourceStatus] = useState<SourceStatus[]>([]);
    const [selected, setSelected] = useState<SearchResult | null>(null);
    const [quote, setQuote] = useState<Quote | null>(null);
    const [isSearching, setIsSearching] = useState(false);
    const [isLoadingQuote, setIsLoadingQuote] = useState(false);
    const [message, setMessage] = useState("");

    useEffect(() => {
        const text = query.trim();
        if (!text) {
            setResults([]);
            setSourceStatus([]);
            return;
        }
        const timer = window.setTimeout(async () => {
            setIsSearching(true);
            setMessage("");
            try {
                const data = await apiGet<SearchResponse>(`/api/stocks/search?q=${encodeURIComponent(text)}`);
                setResults(Array.isArray(data.results) ? data.results : []);
                setSourceStatus(Array.isArray(data.sourceStatus) ? data.sourceStatus : []);
            } catch (error) {
                setResults([]);
                setSourceStatus([]);
                setMessage(error instanceof Error ? error.message : (isEnglish ? "Search failed" : "搜尋失敗"));
            } finally {
                setIsSearching(false);
            }
        }, 300);
        return () => window.clearTimeout(timer);
    }, [isEnglish, query]);

    async function selectResult(result: SearchResult) {
        setSelected(result);
        setQuote(null);
        setIsLoadingQuote(true);
        setMessage("");
        try {
            const data = await apiGet<{ quotes?: Quote[] }>(`/api/stocks/quotes?symbols=${encodeURIComponent(result.yahooSymbol)}`);
            setQuote(Array.isArray(data.quotes) ? data.quotes[0] || null : null);
        } catch (error) {
            setMessage(error instanceof Error ? error.message : (isEnglish ? "Failed to load quote" : "行情讀取失敗"));
        } finally {
            setIsLoadingQuote(false);
        }
    }

    async function addWatchlist(result: SearchResult) {
        try {
            await apiPostWrite("/api/stocks/watchlist/items", {
                symbol: result.symbol,
                yahooSymbol: result.yahooSymbol,
                name: result.name,
                market: result.market,
            });
            setMessage(isEnglish
                ? `${result.yahooSymbol} added to watchlist`
                : `${result.name} 已加入${result.market === "tw" ? "台股" : "美股"}關注清單`);
        } catch {
            setMessage(isEnglish ? "Failed to save watchlist" : "關注清單儲存失敗");
        }
    }

    const usedScrapling = sourceStatus.some((item) => item.source === "Scrapling" && item.status !== "skipped");

    return (
        <div className="flex-1 overflow-y-auto">
            <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 py-5 md:px-6">
                <header className="border-b border-border/60 pb-5">
                    <p className="text-sm font-medium text-primary">{isEnglish ? "Stock Search" : "股票搜尋"}</p>
                    <h1 className="mt-1 text-2xl font-semibold tracking-tight md:text-3xl">
                        {isEnglish ? "Search Stocks and Add to Watchlist" : "搜尋股票與加入關注"}
                    </h1>
                </header>

                <section className="rounded-lg border border-border/70 bg-card/60 p-4">
                    <label className="text-sm font-medium">{isEnglish ? "Symbol or Company Name" : "股票代號或公司名稱"}</label>
                    <div className="mt-2 flex items-center gap-2 rounded-md border border-border bg-background px-3 py-2">
                        <Search className="h-4 w-4 text-muted-foreground" />
                        <input
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                            placeholder={isEnglish ? "Example: 2330, TSM, NVDA" : "例如：台積電、2330、NVDA"}
                            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                        />
                        {isSearching && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                    </div>
                    {usedScrapling && (
                        <p className="mt-2 inline-flex items-center gap-1 text-xs text-primary">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            {isEnglish ? "Crawler-assisted search used" : "已用爬蟲補強搜尋"}
                        </p>
                    )}
                </section>

                {message && (
                    <div className="rounded-md border border-border/70 bg-secondary/35 px-4 py-3 text-sm text-muted-foreground">
                        {message}
                    </div>
                )}

                <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
                    <section className="rounded-lg border border-border/70 bg-card/60 p-4">
                        <h2 className="font-semibold">{isEnglish ? "Search Results" : "搜尋結果"}</h2>
                        <div className="mt-3 space-y-2">
                            {results.map((result) => (
                                <button
                                    key={result.yahooSymbol}
                                    type="button"
                                    onClick={() => void selectResult(result)}
                                    className={cn(
                                        "w-full rounded-md border px-3 py-3 text-left transition-colors",
                                        selected?.yahooSymbol === result.yahooSymbol
                                            ? "border-primary/50 bg-primary/10"
                                            : "border-border/70 bg-background/45 hover:bg-secondary"
                                    )}
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <p className="truncate text-sm font-medium">{stockLabel(result.name, result.yahooSymbol, isEnglish)}</p>
                                            <p className="text-xs text-muted-foreground">
                                                {result.yahooSymbol} · {result.market === "tw" ? (isEnglish ? "Taiwan" : "台股") : (isEnglish ? "US" : "美股")} · {result.exchange || (isEnglish ? "Unknown market" : "未知市場")}
                                            </p>
                                        </div>
                                        <span className="rounded border border-border/70 px-2 py-1 text-[11px] text-muted-foreground">
                                            {result.dataSource || (isEnglish ? "Source" : "資料來源")}
                                        </span>
                                    </div>
                                </button>
                            ))}
                            {!isSearching && query && results.length === 0 && (
                                <p className="rounded-md border border-dashed border-border px-3 py-8 text-center text-sm text-muted-foreground">
                                    {isEnglish ? "No matching stock found. Crawler-assisted search was attempted; try another keyword." : "找不到符合的股票；系統已嘗試用爬蟲補強，請換個關鍵字。"}
                                </p>
                            )}
                            {!query && (
                                <p className="rounded-md border border-dashed border-border px-3 py-8 text-center text-sm text-muted-foreground">
                                    {isEnglish ? "Start with the search box above." : "從上方搜尋框開始。"}
                                </p>
                            )}
                        </div>
                    </section>

                    <aside className="space-y-5">
                        <section className="rounded-lg border border-border/70 bg-card/60 p-4">
                            <h2 className="font-semibold">{isEnglish ? "Quote" : "簡單報價"}</h2>
                            {isLoadingQuote && <Loader2 className="mt-4 h-5 w-5 animate-spin text-primary" />}
                            {!isLoadingQuote && quote && (
                                <div className="mt-3 space-y-3">
                                    <div>
                                        <p className="text-sm text-muted-foreground">{stockLabel(quote.name, quote.yahooSymbol, isEnglish)}</p>
                                        <p className="mt-1 text-3xl font-semibold">{formatNumber(quote.price, localeCode)}</p>
                                        <p className={cn("text-sm", quote.changePercent >= 0 ? "text-emerald-400" : "text-red-400")}>
                                            {quote.changePercent >= 0 ? "+" : ""}{formatNumber(quote.changePercent, localeCode)}%
                                        </p>
                                    </div>
                                    {selected && (
                                        <button
                                            type="button"
                                            onClick={() => void addWatchlist(selected)}
                                            className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-primary/40 bg-primary/10 px-3 py-2 text-sm text-primary transition-colors hover:bg-primary/20"
                                        >
                                            <Star className="h-4 w-4" />
                                            {isEnglish ? "Add to Watchlist" : "加入關注清單"}
                                        </button>
                                    )}
                                </div>
                            )}
                            {!isLoadingQuote && !quote && (
                                <p className="mt-3 text-sm leading-6 text-muted-foreground">
                                    {isEnglish ? "Select a search result to show a quick quote here." : "選擇一個搜尋結果後，這裡會顯示簡單行情。"}
                                </p>
                            )}
                        </section>

                        <section className="rounded-lg border border-border/70 bg-card/60 p-4">
                            <h2 className="font-semibold">{isEnglish ? "Sources" : "資料來源"}</h2>
                            <div className="mt-3 space-y-2">
                                {sourceStatus.map((item) => (
                                    <div key={`${item.source}-${item.status}`} className="flex items-center justify-between gap-3 rounded-md border border-border/70 bg-background/45 px-3 py-2 text-xs">
                                        <span>{item.source}</span>
                                        <span className="text-muted-foreground">{item.status} {typeof item.count === "number" ? `(${item.count})` : ""}</span>
                                    </div>
                                ))}
                                {sourceStatus.length === 0 && (
                                    <p className="text-sm text-muted-foreground">{isEnglish ? "No search yet." : "尚未搜尋。"}</p>
                                )}
                            </div>
                        </section>
                    </aside>
                </div>
            </div>
        </div>
    );
}
