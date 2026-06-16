export type StockMarket = "tw" | "us";

export function inferStockMarket(input?: string | null): StockMarket {
    const value = String(input || "").trim().toLowerCase();
    if (value === "tw" || /\.(tw|two)$/i.test(value) || /^\d{4,6}[a-z]{0,3}$/i.test(value)) return "tw";
    return "us";
}

export function formatStockNumber(value: number, localeCode: string, digits = 2): string {
    if (!Number.isFinite(value)) return "-";
    return new Intl.NumberFormat(localeCode, {
        maximumFractionDigits: digits,
        minimumFractionDigits: digits,
    }).format(value);
}

export function stockDisplayName(name: string | undefined, symbol: string | undefined, isEnglish: boolean): string {
    const safeName = String(name || "").trim();
    const safeSymbol = String(symbol || "").trim();
    if (isEnglish) return safeSymbol || safeName || "-";
    return [safeName, safeSymbol].filter(Boolean).join(" ") || "-";
}

export function marketDisplayName(marketOrSymbol: string | undefined, isEnglish: boolean): string {
    return inferStockMarket(marketOrSymbol) === "tw"
        ? (isEnglish ? "Taiwan" : "台股")
        : (isEnglish ? "US" : "美股");
}

export function groupNameForMarket(marketOrSymbol: string | undefined, isEnglish: boolean): string {
    return inferStockMarket(marketOrSymbol) === "tw"
        ? (isEnglish ? "Taiwan Stocks" : "台股")
        : (isEnglish ? "US Stocks" : "美股");
}

export function displayWatchlistGroupName(name: string | undefined, isEnglish: boolean): string {
    const normalized = String(name || "").trim();
    if (!isEnglish) return normalized || "股票";
    if (normalized === "台股" || normalized === "Taiwan Stocks") return "Taiwan Stocks";
    if (normalized === "美股" || normalized === "US Stocks") return "US Stocks";
    return normalized || "Stocks";
}

export function stockMoveClass(change: number, changePercent: number, marketOrSymbol: string | undefined): string {
    const isTaiwan = inferStockMarket(marketOrSymbol) === "tw";
    const isUp = change >= 0 || changePercent >= 0;
    if (isTaiwan) return isUp ? "text-red-400" : "text-emerald-400";
    return isUp ? "text-emerald-400" : "text-red-400";
}
