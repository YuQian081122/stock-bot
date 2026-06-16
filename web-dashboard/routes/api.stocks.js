const express = require('express');
const {
    saveStockSnapshot,
    readStockSnapshot,
    refreshStockSnapshot,
    fetchStockNews,
    buildStockNewsQuery,
} = require('../../src/services/StockDashboardSnapshot');
const {
    refreshStockSymbolDirectory,
    searchStockSymbols,
    getDirectory,
} = require('../../src/services/StockSymbolDirectory');
const {
    buildDecision,
    simulatePortfolio,
} = require('../../src/services/MarketDecisionEngine');
const { fetchScraplingSymbolSearch } = require('../../src/services/ScraplingNewsService');
const { getStockWatchlistService } = require('../../src/services/StockWatchlistService');
const {
    PROVIDERS,
    getStockApiProviderService,
} = require('../../src/services/StockApiProviderService');
const { getUserDataPath } = require('../../src/services/UserScopedPaths');

const CACHE_TTL_MS = 45 * 1000;
const SEARCH_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_SYMBOLS = 20;
const MOST_ACTIVE_LIMIT_MAX = 50;

const cache = new Map();

const DEFAULT_SYMBOLS = ['2330.TW', '0050.TW', '2454.TW', 'AAPL', 'NVDA', 'TSM'];

const TW_FALLBACK_NAMES = {
    '2330.TW': { name: '台積電', sector: '半導體' },
    '0050.TW': { name: '元大台灣50', sector: 'ETF' },
    '0056.TW': { name: '元大高股息', sector: 'ETF' },
    '2317.TW': { name: '鴻海', sector: '電子' },
    '2454.TW': { name: '聯發科', sector: 'IC 設計' },
    '2303.TW': { name: '聯電', sector: '半導體' },
    '2412.TW': { name: '中華電', sector: '電信' },
    '2881.TW': { name: '富邦金', sector: '金融' },
    '2882.TW': { name: '國泰金', sector: '金融' },
    '2891.TW': { name: '中信金', sector: '金融' },
};
const TAIWAN_SYMBOL_RE = /^\d{4,6}[A-Z]{0,3}$/;
const TAIWAN_YAHOO_SYMBOL_RE = /^\d{4,6}[A-Z]{0,3}\.(TW|TWO)$/;
const SYMBOL_ALIASES = {
    TPEX: '^TWOII',
    TPEx: '^TWOII',
    OTC: '^TWOII',
    TAIEX: '^TWII',
    TWSE: '^TWII',
};

function createHttpError(statusCode, message) {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
}

function attachCacheMeta(value, meta) {
    if (Array.isArray(value)) {
        const nextValue = value.slice();
        Object.defineProperty(nextValue, '_cache', {
            value: meta,
            enumerable: false,
            configurable: true,
        });
        return nextValue;
    }
    if (value && typeof value === 'object') {
        return { ...value, _cache: meta };
    }
    return value;
}

function asArray(value) {
    return Array.isArray(value) ? value : [];
}

function getCached(key, options = {}) {
    const item = cache.get(key);
    if (!item) return null;
    if (Date.now() > item.expiresAt) {
        if (options.allowStale) {
            return attachCacheMeta(item.value, { isStale: true, cachedAt: item.cachedAt, expiresAt: item.expiresAt });
        }
        return null;
    }
    return attachCacheMeta(item.value, { isStale: false, cachedAt: item.cachedAt, expiresAt: item.expiresAt });
}

function setCached(key, value, ttlMs = CACHE_TTL_MS) {
    const cachedAt = new Date().toISOString();
    const expiresAt = Date.now() + ttlMs;
    cache.set(key, {
        value,
        cachedAt,
        expiresAt,
    });
    return attachCacheMeta(value, { isStale: false, cachedAt, expiresAt });
}

function toNumber(value, fallback = 0) {
    if (value === null || value === undefined || value === '') return fallback;
    const numericValue = Number(value);
    return Number.isFinite(numericValue) ? numericValue : fallback;
}

function toNullableNumber(value) {
    if (value === null || value === undefined || value === '') return null;
    const numericValue = Number(value);
    return Number.isFinite(numericValue) ? numericValue : null;
}

function toPositiveNullableNumber(value) {
    const numericValue = toNullableNumber(value);
    return numericValue && numericValue > 0 ? numericValue : null;
}

function readYahooRawValue(value) {
    if (value && typeof value === 'object' && value.raw !== undefined) {
        return value.raw;
    }
    return value;
}

function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}

function pickFirst(row, keys) {
    for (const key of keys) {
        if (row && row[key] !== undefined && row[key] !== null && row[key] !== '') {
            return row[key];
        }
    }
    return null;
}

function toLooseNumber(value) {
    if (value === null || value === undefined) return null;
    const cleaned = String(value).replace(/,/g, '').trim();
    if (!cleaned || cleaned === '--' || cleaned === '---') return null;
    const numeric = Number(cleaned);
    return Number.isFinite(numeric) ? numeric : null;
}

function normalizeSymbol(input) {
    const raw = String(input || '').trim().toUpperCase();
    if (!raw) return '';
    const cleaned = raw.replace(/\s+/g, '');
    if (SYMBOL_ALIASES[cleaned]) return SYMBOL_ALIASES[cleaned];
    if (TAIWAN_SYMBOL_RE.test(cleaned)) return `${cleaned}.TW`;
    if (TAIWAN_YAHOO_SYMBOL_RE.test(cleaned)) return cleaned;
    return cleaned.replace(/[^A-Z0-9.^=-]/g, '').slice(0, 24);
}

function isTaiwanSymbol(symbol) {
    return TAIWAN_YAHOO_SYMBOL_RE.test(symbol) || TAIWAN_SYMBOL_RE.test(symbol);
}

function getYahooSymbolCandidates(symbol) {
    const safeSymbol = normalizeSymbol(symbol);
    if (!safeSymbol) return [];
    const candidates = [safeSymbol];
    if (/\.TW$/i.test(safeSymbol)) candidates.push(safeSymbol.replace(/\.TW$/i, '.TWO'));
    if (/\.TWO$/i.test(safeSymbol)) candidates.push(safeSymbol.replace(/\.TWO$/i, '.TW'));
    return Array.from(new Set(candidates));
}

function attachResolvedSymbol(chartResult, resolvedSymbol) {
    if (!chartResult || typeof chartResult !== 'object') return chartResult;
    return {
        ...chartResult,
        _resolvedSymbol: resolvedSymbol,
    };
}

function getDisplaySymbol(symbol) {
    return symbol.replace(/\.(TW|TWO)$/i, '');
}

function inferMarket(symbol) {
    if (/\.(TW|TWO)$/.test(symbol)) return 'tw';
    return 'us';
}

async function fetchJson(url) {
    const response = await fetch(url, {
        headers: {
            'Accept': 'application/json',
            'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 GolemDashboard/1.0',
        },
    });
    const text = await response.text();
    let payload = null;
    try {
        payload = text ? JSON.parse(text) : null;
    } catch (error) {
        throw createHttpError(502, `Invalid upstream JSON: ${error.message}`);
    }
    if (!response.ok) {
        const message = payload?.chart?.error?.description || payload?.finance?.error?.description || `Upstream request failed (${response.status})`;
        throw createHttpError(response.status === 404 ? 404 : 502, message);
    }
    return payload;
}

function getQuoteName(symbol, meta) {
    const directory = getDirectory();
    const directoryItem = Array.isArray(directory?.items)
        ? directory.items.find((item) => item.yahooSymbol === symbol || item.symbol === getDisplaySymbol(symbol))
        : null;
    const fallback = TW_FALLBACK_NAMES[symbol];
    if (directoryItem?.name) return directoryItem.name;
    return meta.longName || meta.shortName || fallback?.name || getDisplaySymbol(symbol);
}

function normalizeQuote(symbol, chartResult) {
    const meta = chartResult?.meta || {};
    const timestamps = Array.isArray(chartResult?.timestamp) ? chartResult.timestamp : [];
    const quoteData = chartResult?.indicators?.quote?.[0] || {};
    const closes = Array.isArray(quoteData.close) ? quoteData.close.filter((value) => Number.isFinite(Number(value))).map(Number) : [];
    const volumes = Array.isArray(quoteData.volume) ? quoteData.volume.filter((value) => Number.isFinite(Number(value))).map(Number) : [];
    const price = toNumber(meta.regularMarketPrice, closes[closes.length - 1] || meta.previousClose || 0);
    const previousClose = toNumber(meta.chartPreviousClose ?? meta.previousClose, price);
    const change = price - previousClose;
    const changePercent = previousClose ? (change / previousClose) * 100 : 0;
    const dayHigh = toPositiveNullableNumber(meta.regularMarketDayHigh);
    const dayLow = toPositiveNullableNumber(meta.regularMarketDayLow);
    const fiftyTwoWeekHigh = toPositiveNullableNumber(meta.fiftyTwoWeekHigh);
    const fiftyTwoWeekLow = toPositiveNullableNumber(meta.fiftyTwoWeekLow);
    const volume = toNumber(meta.regularMarketVolume, volumes[volumes.length - 1] || 0);
    const directory = getDirectory();
    const directoryItem = Array.isArray(directory?.items)
        ? directory.items.find((item) => item.yahooSymbol === symbol || item.symbol === getDisplaySymbol(symbol))
        : null;
    const fallback = TW_FALLBACK_NAMES[symbol] || {};

    return {
        symbol: getDisplaySymbol(symbol),
        yahooSymbol: symbol,
        name: getQuoteName(symbol, meta),
        market: inferMarket(symbol),
        currency: meta.currency || (inferMarket(symbol) === 'tw' ? 'TWD' : 'USD'),
        exchangeName: meta.exchangeName || '',
        exchangeTimezoneName: meta.exchangeTimezoneName || '',
        price,
        previousClose,
        open: toPositiveNullableNumber(meta.regularMarketOpen),
        dayHigh,
        dayLow,
        fiftyTwoWeekHigh,
        fiftyTwoWeekLow,
        change,
        changePercent,
        volume,
        turnover: price * volume,
        marketCap: toPositiveNullableNumber(meta.marketCap),
        sector: directoryItem?.sector || fallback.sector || (inferMarket(symbol) === 'tw' ? '?啗' : 'US Equity'),
        dataSource: 'Yahoo Finance',
        lastUpdatedAt: meta.regularMarketTime
            ? new Date(Number(meta.regularMarketTime) * 1000).toISOString()
            : new Date().toISOString(),
        hasIntradayData: timestamps.length > 0,
        dataQuality: chartResult?._cache?.isStale ? 'stale-cache' : 'live',
    };
}

function calculateSma(values, period) {
    if (!Array.isArray(values) || values.length < period) return null;
    const slice = values.slice(-period);
    const total = slice.reduce((sum, value) => sum + value, 0);
    return total / period;
}

function calculateRsi(values, period = 14) {
    if (!Array.isArray(values) || values.length <= period) return null;
    const slice = values.slice(-(period + 1));
    let gains = 0;
    let losses = 0;
    for (let i = 1; i < slice.length; i += 1) {
        const diff = slice[i] - slice[i - 1];
        if (diff >= 0) gains += diff;
        else losses += Math.abs(diff);
    }
    const averageGain = gains / period;
    const averageLoss = losses / period;
    if (averageLoss === 0) return 100;
    const rs = averageGain / averageLoss;
    return 100 - (100 / (1 + rs));
}

function calculateEmaSeries(values, period) {
    if (!Array.isArray(values) || values.length === 0) return [];
    const multiplier = 2 / (period + 1);
    const result = [];
    let previous = values[0];
    for (let index = 0; index < values.length; index += 1) {
        const value = values[index];
        if (index === 0) {
            previous = value;
        } else {
            previous = (value - previous) * multiplier + previous;
        }
        result.push(previous);
    }
    return result;
}

function calculateMacd(values) {
    if (!Array.isArray(values) || values.length < 35) {
        return { macd: null, signal: null, histogram: null };
    }
    const ema12 = calculateEmaSeries(values, 12);
    const ema26 = calculateEmaSeries(values, 26);
    const macdSeries = values.map((_, index) => ema12[index] - ema26[index]);
    const signalSeries = calculateEmaSeries(macdSeries, 9);
    const macd = macdSeries[macdSeries.length - 1];
    const signal = signalSeries[signalSeries.length - 1];
    return {
        macd,
        signal,
        histogram: macd - signal,
    };
}

function calculateStochastic(points, period = 9) {
    if (!Array.isArray(points) || points.length < period) {
        return { k: null, d: null };
    }
    const kSeries = [];
    for (let index = period - 1; index < points.length; index += 1) {
        const slice = points.slice(index - period + 1, index + 1);
        const high = Math.max(...slice.map((point) => toNumber(point.high, point.close)));
        const low = Math.min(...slice.map((point) => toNumber(point.low, point.close)));
        const close = toNumber(points[index].close, 0);
        const rawK = high === low ? 50 : ((close - low) / (high - low)) * 100;
        kSeries.push(clamp(rawK, 0, 100));
    }
    const k = kSeries[kSeries.length - 1] ?? null;
    const d = calculateSma(kSeries, 3);
    return { k, d };
}

function calculateVolatility(values) {
    if (!Array.isArray(values) || values.length < 3) return null;
    const returns = [];
    for (let i = 1; i < values.length; i += 1) {
        if (!values[i - 1]) continue;
        returns.push((values[i] - values[i - 1]) / values[i - 1]);
    }
    if (!returns.length) return null;
    const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
    const variance = returns.reduce((sum, value) => sum + Math.pow(value - mean, 2), 0) / returns.length;
    return Math.sqrt(variance) * Math.sqrt(252) * 100;
}

function calculateMaxDrawdown(values) {
    if (!Array.isArray(values) || values.length < 2) return null;
    let peak = values[0];
    let maxDrawdown = 0;
    for (const value of values) {
        if (value > peak) peak = value;
        if (peak > 0) {
            maxDrawdown = Math.min(maxDrawdown, ((value - peak) / peak) * 100);
        }
    }
    return maxDrawdown;
}

function normalizeHistory(symbol, chartResult) {
    const meta = chartResult?.meta || {};
    const timestamps = Array.isArray(chartResult?.timestamp) ? chartResult.timestamp : [];
    const quoteData = chartResult?.indicators?.quote?.[0] || {};
    const closesRaw = Array.isArray(quoteData.close) ? quoteData.close : [];
    const opensRaw = Array.isArray(quoteData.open) ? quoteData.open : [];
    const highsRaw = Array.isArray(quoteData.high) ? quoteData.high : [];
    const lowsRaw = Array.isArray(quoteData.low) ? quoteData.low : [];
    const volumesRaw = Array.isArray(quoteData.volume) ? quoteData.volume : [];
    const points = [];

    for (let index = 0; index < timestamps.length; index += 1) {
        const isLastPoint = index === timestamps.length - 1;
        const fallbackClose = isLastPoint ? toPositiveNullableNumber(meta.regularMarketPrice) : null;
        const close = toPositiveNullableNumber(closesRaw[index]) ?? fallbackClose;
        if (close === null) continue;
        const open = toPositiveNullableNumber(opensRaw[index]) ?? close;
        const high = toPositiveNullableNumber(highsRaw[index]) ?? Math.max(open, close);
        const low = toPositiveNullableNumber(lowsRaw[index]) ?? Math.min(open, close);
        if (high < Math.max(open, close) || low > Math.min(open, close)) continue;
        points.push({
            time: new Date(Number(timestamps[index]) * 1000).toISOString(),
            price: close,
            close,
            open,
            high,
            low,
            volume: toNumber(volumesRaw[index], 0),
        });
    }

    const closeValues = points.map((point) => point.close);
    const last = closeValues[closeValues.length - 1] || 0;
    const sma5 = calculateSma(closeValues, 5);
    const sma20 = calculateSma(closeValues, 20);
    const macd = calculateMacd(closeValues);
    const stochastic = calculateStochastic(points, 9);
    const latestVolume = points[points.length - 1]?.volume || 0;
    const avgVolume20 = calculateSma(points.map((point) => point.volume || 0), 20);

    return {
        symbol: getDisplaySymbol(symbol),
        yahooSymbol: symbol,
        points,
        dataQuality: chartResult?._cache?.isStale ? 'stale-cache' : 'live',
        indicators: {
            sma5,
            sma20,
            rsi14: calculateRsi(closeValues, 14),
            macd: macd.macd,
            macdSignal: macd.signal,
            macdHistogram: macd.histogram,
            stochasticK: stochastic.k,
            stochasticD: stochastic.d,
            volatility: calculateVolatility(closeValues),
            maxDrawdown: calculateMaxDrawdown(closeValues),
            avgVolume20,
            volumeRatio: avgVolume20 ? latestVolume / avgVolume20 : null,
            distanceToSma20Percent: sma20 && last ? ((last - sma20) / sma20) * 100 : null,
        },
    };
}

async function fetchChart(symbol, range = '1d', interval = '5m') {
    const candidates = getYahooSymbolCandidates(symbol);
    if (!candidates.length) throw createHttpError(400, 'Missing symbol');

    let lastError = null;
    for (const candidate of candidates) {
        const cacheKey = `chart:${candidate}:${range}:${interval}`;
        const cached = getCached(cacheKey);
        if (cached) return attachResolvedSymbol(cached, cached._resolvedSymbol || candidate);

        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(candidate)}?range=${encodeURIComponent(range)}&interval=${encodeURIComponent(interval)}&includePrePost=false&events=div%2Csplits`;
        try {
            const payload = await fetchJson(url);
            const result = payload?.chart?.result?.[0];
            if (!result) {
                const message = payload?.chart?.error?.description || `No chart data for ${candidate}`;
                throw createHttpError(404, message);
            }
            const resolved = attachResolvedSymbol(result, candidate);
            setCached(cacheKey, resolved);
            if (candidate !== candidates[0]) {
                setCached(`chart:${candidates[0]}:${range}:${interval}`, resolved);
            }
            return resolved;
        } catch (error) {
            const stale = getCached(cacheKey, { allowStale: true });
            if (stale) return attachResolvedSymbol(stale, stale._resolvedSymbol || candidate);
            lastError = error;
            if (error.statusCode !== 404) throw error;
        }
    }
    throw lastError || createHttpError(404, `No chart data for ${candidates[0]}`);
}

async function fetchQuoteSummary(symbol) {
    const safeSymbol = normalizeSymbol(symbol);
    if (!safeSymbol) return {};
    const cacheKey = `summary:${safeSymbol}`;
    const cached = getCached(cacheKey);
    if (cached) return cached;

    const modules = [
        'summaryDetail',
        'defaultKeyStatistics',
        'financialData',
    ].join(',');
    const url = `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(safeSymbol)}?modules=${encodeURIComponent(modules)}`;
    try {
        const payload = await fetchJson(url);
        const result = payload?.quoteSummary?.result?.[0] || {};
        const summaryDetail = result.summaryDetail || {};
        const statistics = result.defaultKeyStatistics || {};
        const financialData = result.financialData || {};

        const summary = {
            trailingPE: toPositiveNullableNumber(readYahooRawValue(summaryDetail.trailingPE)),
            forwardPE: toPositiveNullableNumber(readYahooRawValue(summaryDetail.forwardPE)),
            priceToBook: toPositiveNullableNumber(readYahooRawValue(summaryDetail.priceToBook)),
            beta: toNullableNumber(readYahooRawValue(summaryDetail.beta)),
            dividendYield: toPositiveNullableNumber(readYahooRawValue(summaryDetail.dividendYield)),
            dividendRate: toPositiveNullableNumber(readYahooRawValue(summaryDetail.dividendRate)),
            payoutRatio: toPositiveNullableNumber(readYahooRawValue(summaryDetail.payoutRatio)),
            epsTrailingTwelveMonths: toNullableNumber(readYahooRawValue(financialData.epsTrailingTwelveMonths)),
            epsForward: toNullableNumber(readYahooRawValue(financialData.epsForward)),
            recommendationKey: summaryDetail.recommendationKey || financialData.recommendationKey || null,
            targetMeanPrice: toPositiveNullableNumber(readYahooRawValue(financialData.targetMeanPrice)),
            numberOfAnalystOpinions: toPositiveNullableNumber(readYahooRawValue(financialData.numberOfAnalystOpinions)),
            sharesOutstanding: toPositiveNullableNumber(readYahooRawValue(statistics.sharesOutstanding)),
        };
        return setCached(cacheKey, summary, CACHE_TTL_MS);
    } catch (_error) {
        return {};
    }
}

async function fetchQuote(symbol, options = {}) {
    try {
        const result = await fetchChart(symbol, '1d', '5m');
        const resolvedSymbol = result?._resolvedSymbol || normalizeSymbol(symbol);
        const summary = await fetchQuoteSummary(resolvedSymbol);
        return { ...normalizeQuote(resolvedSymbol, result), ...summary };
    } catch (error) {
        if (error.statusCode !== 404 || !options.providerService) throw error;
        const fallback = await options.providerService.fetchFallbackQuote(symbol);
        if (fallback) return fallback;
        throw error;
    }
}

async function fetchTwseMostActive(limit = 50) {
    const safeLimit = clamp(toNumber(limit, 50), 1, MOST_ACTIVE_LIMIT_MAX);
    const cacheKey = `most-active:tw:${safeLimit}`;
    const cached = getCached(cacheKey);
    if (cached) return cached;

    const payload = await fetchJson('https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL');
    const rows = Array.isArray(payload) ? payload : [];
    const normalized = rows.map((row) => {
        const symbol = String(pickFirst(row, ['Code']) || '').trim();
        const name = String(pickFirst(row, ['Name']) || symbol).trim();
        const volume = toLooseNumber(pickFirst(row, ['TradeVolume'])) || 0;
        const close = toLooseNumber(pickFirst(row, ['ClosingPrice']));
        const change = toLooseNumber(pickFirst(row, ['Change']));
        const previousClose = close !== null && change !== null ? close - change : null;
        const changePercent = close !== null && previousClose && previousClose !== 0
            ? ((close - previousClose) / previousClose) * 100
            : null;
        return {
            symbol,
            yahooSymbol: symbol ? normalizeSymbol(symbol) : '',
            name,
            volume,
            price: close,
            change,
            changePercent,
            previousClose,
            market: 'tw',
            currency: 'TWD',
            source: 'TWSE OpenAPI + Yahoo symbol normalize',
        };
    }).filter((item) => item.symbol && item.volume > 0);

    const top = normalized
        .sort((a, b) => b.volume - a.volume)
        .slice(0, safeLimit);
    return setCached(cacheKey, top, CACHE_TTL_MS);
}

async function fetchUsMostActive(limit = 50) {
    const safeLimit = clamp(toNumber(limit, 50), 1, MOST_ACTIVE_LIMIT_MAX);
    const cacheKey = `most-active:us:${safeLimit}`;
    const cached = getCached(cacheKey);
    if (cached) return cached;

    const url = `https://query1.finance.yahoo.com/v1/finance/screener/predefined/saved?count=${safeLimit}&scrIds=most_actives`;
    const payload = await fetchJson(url);
    const quotes = asArray(payload?.finance?.result?.[0]?.quotes);
    const normalized = quotes.map((quote) => {
        const symbolRaw = String(quote?.symbol || '').trim().toUpperCase();
        const symbol = getDisplaySymbol(symbolRaw);
        const yahooSymbol = normalizeSymbol(symbolRaw);
        const price = toNullableNumber(quote?.regularMarketPrice);
        const previousClose = toNullableNumber(quote?.regularMarketPreviousClose);
        const change = toNullableNumber(quote?.regularMarketChange);
        const changePercent = toNullableNumber(quote?.regularMarketChangePercent);
        const volume = toNumber(quote?.regularMarketVolume, 0);
        return {
            symbol,
            yahooSymbol,
            name: String(quote?.longName || quote?.shortName || symbol || yahooSymbol),
            volume,
            price,
            change,
            changePercent,
            previousClose,
            market: 'us',
            currency: String(quote?.currency || 'USD'),
            source: 'Yahoo Finance Screener',
        };
    }).filter((item) => item.yahooSymbol && item.volume > 0);

    return setCached(cacheKey, normalized.slice(0, safeLimit), CACHE_TTL_MS);
}

async function searchYahoo(query) {
    const safeQuery = String(query || '').trim();
    if (!safeQuery) return [];
    const cacheKey = `search:${safeQuery.toLowerCase()}`;
    const cached = getCached(cacheKey);
    if (cached) return cached;

    const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(safeQuery)}&quotesCount=12&newsCount=0`;
    const payload = await fetchJson(url);
    const quotes = Array.isArray(payload?.quotes) ? payload.quotes : [];
    const results = quotes
        .filter((quote) => quote?.symbol && ['EQUITY', 'ETF', 'INDEX'].includes(String(quote.quoteType || '').toUpperCase()))
        .slice(0, 12)
        .map((quote) => ({
            symbol: getDisplaySymbol(String(quote.symbol).toUpperCase()),
            yahooSymbol: String(quote.symbol).toUpperCase(),
            name: quote.longname || quote.shortname || quote.symbol,
            market: inferMarket(String(quote.symbol).toUpperCase()),
            exchange: quote.exchange || quote.exchDisp || '',
            type: quote.quoteType || '',
            dataSource: 'Yahoo Finance',
        }));

    return setCached(cacheKey, results, SEARCH_CACHE_TTL_MS);
}

function searchTaiwanFallback(query) {
    const normalized = String(query || '').trim().toLowerCase();
    if (!normalized) return [];
    return Object.entries(TW_FALLBACK_NAMES)
        .filter(([symbol, info]) => {
            const displaySymbol = getDisplaySymbol(symbol).toLowerCase();
            return displaySymbol.includes(normalized) ||
                String(info.name).toLowerCase().includes(normalized) ||
                String(info.sector).toLowerCase().includes(normalized);
        })
        .map(([symbol, info]) => ({
            symbol: getDisplaySymbol(symbol),
            yahooSymbol: symbol,
            name: info.name,
            market: 'tw',
            exchange: symbol.endsWith('.TWO') ? 'TPEX' : 'TWSE',
            type: 'EQUITY',
            dataSource: 'Local Taiwan symbol list',
        }));
}

function buildUnconfirmedTaiwanCandidates(query, reason = 'Yahoo Finance 找不到可確認行情') {
    const normalized = normalizeSymbol(query);
    const base = getDisplaySymbol(normalized).replace(/\.(TW|TWO)$/i, '');
    if (!/^\d{4,6}[A-Z]{0,3}$/i.test(base)) return [];
    return ['.TW', '.TWO'].map((suffix, index) => ({
        symbol: base,
        yahooSymbol: `${base}${suffix}`,
        name: base,
        market: 'tw',
        exchange: suffix === '.TWO' ? 'TPEX' : 'TWSE',
        type: 'EQUITY',
        dataSource: 'Unconfirmed Taiwan candidate',
        status: 'unconfirmed',
        confidence: index === 0 ? 0.25 : 0.2,
        reason,
    }));
}

function buildSymbolCandidates(query, scrapedResults = []) {
    const unique = new Map();
    [...asArray(scrapedResults), ...buildUnconfirmedTaiwanCandidates(query)].forEach((item) => {
        const yahooSymbol = item?.yahooSymbol || item?.symbol;
        if (!yahooSymbol || unique.has(yahooSymbol)) return;
        unique.set(yahooSymbol, {
            ...item,
            status: item.status || 'candidate',
            confidence: Number.isFinite(item.confidence) ? item.confidence : 0.45,
        });
    });
    return Array.from(unique.values()).slice(0, 8);
}

module.exports = function registerStockRoutes() {
    const router = express.Router();
    const providerService = getStockApiProviderService();
    const getUserProviderService = (req) => getStockApiProviderService({
        dbPath: getUserDataPath(req.user.id, 'stocks', 'providers.sqlite'),
    });
    const getUserWatchlistService = (req) => getStockWatchlistService({
        dbPath: getUserDataPath(req.user.id, 'stocks', 'watchlist.sqlite'),
    });

    refreshStockSymbolDirectory().catch((error) => {
        console.warn('[Stocks] Initial symbol directory refresh failed:', error.message || error);
    });

    router.get('/api/stocks/quotes', async (req, res) => {
        try {
            const symbolsRaw = String(req.query.symbols || DEFAULT_SYMBOLS.join(','));
            const symbols = symbolsRaw
                .split(',')
                .map(normalizeSymbol)
                .filter(Boolean)
                .slice(0, MAX_SYMBOLS);
            if (!symbols.length) return res.status(400).json({ error: 'No symbols provided' });

            const settled = await Promise.allSettled(symbols.map((symbol) => fetchQuote(symbol, { providerService })));
            const quotes = [];
            const errors = [];
            settled.forEach((result, index) => {
                if (result.status === 'fulfilled') quotes.push(result.value);
                else errors.push({ symbol: symbols[index], error: result.reason?.message || String(result.reason) });
            });

            return res.json({
                success: true,
                quotes,
                errors,
                dataSource: 'Yahoo Finance + enabled provider fallback',
                cacheTtlMs: CACHE_TTL_MS,
                generatedAt: new Date().toISOString(),
            });
        } catch (error) {
            console.error('[Stocks] Failed to fetch quotes:', error);
            return res.status(error.statusCode || 500).json({ error: error.message });
        }
    });

    router.get('/api/stocks/history', async (req, res) => {
        let symbol = '';
        let range = '3mo';
        let interval = '1d';
        try {
            symbol = normalizeSymbol(req.query.symbol);
            range = String(req.query.range || '3mo');
            interval = String(req.query.interval || (range === '1d' ? '5m' : '1d'));
            const allowedRanges = new Set(['1d', '5d', '1mo', '3mo', '6mo', '1y', '2y']);
            const allowedIntervals = new Set(['1m', '5m', '15m', '30m', '60m', '1d', '1wk']);
            if (!symbol) return res.status(400).json({ error: 'Missing symbol' });
            if (!allowedRanges.has(range)) return res.status(400).json({ error: 'Unsupported range' });
            if (!allowedIntervals.has(interval)) return res.status(400).json({ error: 'Unsupported interval' });

            const chart = await fetchChart(symbol, range, interval);
            const resolvedSymbol = chart?._resolvedSymbol || symbol;
            return res.json({
                success: true,
                history: normalizeHistory(resolvedSymbol, chart),
                dataSource: 'Yahoo Finance',
                requestedSymbol: symbol,
                resolvedSymbol,
                cacheTtlMs: CACHE_TTL_MS,
                generatedAt: new Date().toISOString(),
            });
        } catch (error) {
            if (error.statusCode === 404) {
                const providerHistory = await providerService.fetchFallbackHistory(symbol).catch(() => null);
                if (providerHistory) {
                    return res.json({
                        success: true,
                        history: providerHistory,
                        dataSource: providerHistory.dataSource || 'Enabled provider fallback',
                        requestedSymbol: symbol,
                        resolvedSymbol: providerHistory.yahooSymbol || symbol,
                        sourceStatus: [
                            {
                                source: 'Yahoo Finance',
                                status: 'not-found',
                                error: 'Yahoo Finance 找不到此代號，已嘗試外部 API 補強。',
                            },
                            {
                                source: providerHistory.dataSource || 'External provider',
                                status: 'ok',
                                count: providerHistory.points?.length || 0,
                            },
                        ],
                        symbolCandidates: [],
                        cacheTtlMs: CACHE_TTL_MS,
                        generatedAt: new Date().toISOString(),
                    });
                }
                let scraplingStatus = { source: 'Scrapling', status: 'skipped', count: 0 };
                let symbolCandidates = buildSymbolCandidates(symbol);
                try {
                    const scraped = await fetchScraplingSymbolSearch(getDisplaySymbol(symbol), { limit: 6 });
                    scraplingStatus = {
                        source: 'Scrapling',
                        status: scraped.status,
                        count: scraped.count,
                        ...(scraped.error ? { error: scraped.error } : {}),
                    };
                    symbolCandidates = buildSymbolCandidates(symbol, scraped.results);
                } catch (scrapeError) {
                    scraplingStatus = {
                        source: 'Scrapling',
                        status: 'error',
                        count: 0,
                        error: scrapeError.message || String(scrapeError),
                    };
                }
                return res.json({
                    success: true,
                    history: {
                        symbol: getDisplaySymbol(symbol || ''),
                        yahooSymbol: symbol,
                        points: [],
                        dataQuality: 'not-found',
                        indicators: {},
                    },
                    dataSource: 'Yahoo Finance',
                    requestedSymbol: symbol,
                    resolvedSymbol: null,
                    sourceStatus: [{
                        source: 'Yahoo Finance',
                        status: 'not-found',
                        error: 'Yahoo Finance 找不到可用歷史資料，已嘗試 .TW / .TWO fallback。',
                    }, scraplingStatus],
                    symbolCandidates,
                    cacheTtlMs: CACHE_TTL_MS,
                    generatedAt: new Date().toISOString(),
                });
            }
            console.error(`[Stocks] Failed to fetch history (symbol=${symbol || 'N/A'}, range=${range}, interval=${interval}):`, error);
            return res.status(error.statusCode || 500).json({ error: error.message });
        }
    });

    router.get('/api/stocks/search', async (req, res) => {
        try {
            const query = String(req.query.q || '').trim();
            if (!query) return res.json({ success: true, results: [] });
            const normalizedSymbol = normalizeSymbol(query);
            const [directoryResultsRaw, yahooResultsRaw, taiwanFallbackRaw] = await Promise.all([
                searchStockSymbols(query, { limit: 16 }).catch(() => []),
                searchYahoo(query).catch(() => []),
                Promise.resolve(searchTaiwanFallback(query)),
            ]);
            const directoryResults = asArray(directoryResultsRaw);
            const yahooResults = asArray(yahooResultsRaw);
            const taiwanFallback = asArray(taiwanFallbackRaw);
            const sourceStatus = [
                { source: 'Symbol Directory', status: 'ok', count: directoryResults.length },
                { source: 'Yahoo Finance', status: 'ok', count: yahooResults.length },
                { source: 'Taiwan fallback', status: 'ok', count: taiwanFallback.length },
            ];
            const directoryMatch = directoryResults.find((item) =>
                item.yahooSymbol === normalizedSymbol ||
                item.symbol === getDisplaySymbol(normalizedSymbol)
            );
            const directTaiwanSymbol = directoryMatch?.yahooSymbol || normalizedSymbol;
            const hasConfirmedTaiwanFallback = !!TW_FALLBACK_NAMES[directTaiwanSymbol];
            const shouldKeepOnlyExactYahooTaiwan = isTaiwanSymbol(normalizedSymbol) &&
                !directoryMatch &&
                !hasConfirmedTaiwanFallback &&
                taiwanFallback.length === 0;
            const yahooResultsForUnique = shouldKeepOnlyExactYahooTaiwan
                ? yahooResults.filter((item) =>
                    item?.yahooSymbol === normalizedSymbol ||
                    item?.symbol === getDisplaySymbol(normalizedSymbol)
                )
                : yahooResults;
            const directTaiwan = isTaiwanSymbol(normalizedSymbol) && (directoryMatch || hasConfirmedTaiwanFallback)
                ? [{
                    symbol: getDisplaySymbol(directTaiwanSymbol),
                    yahooSymbol: directTaiwanSymbol,
                    name: directoryMatch?.name ||
                        TW_FALLBACK_NAMES[directTaiwanSymbol]?.name ||
                        getDisplaySymbol(directTaiwanSymbol),
                    market: 'tw',
                    exchange: directTaiwanSymbol.endsWith('.TWO') ? 'TPEX' : 'TWSE',
                    type: directoryMatch?.type || 'EQUITY',
                    dataSource: directoryMatch?.dataSource || 'Taiwan symbol normalizer',
                }]
                : [];
            const unique = new Map();
            [...directTaiwan, ...directoryResults, ...taiwanFallback, ...yahooResultsForUnique].forEach((item) => {
                if (!item?.yahooSymbol || unique.has(item.yahooSymbol)) return;
                unique.set(item.yahooSymbol, item);
            });
            const needsCandidateSearch = unique.size < 3 || (isTaiwanSymbol(normalizedSymbol) && directTaiwan.length === 0);
            let scrapedResults = [];
            if (needsCandidateSearch) {
                try {
                    const scraped = await fetchScraplingSymbolSearch(query, { limit: 6 });
                    scrapedResults = asArray(scraped.results);
                    asArray(scraped.results).forEach((item) => {
                        if (!item?.yahooSymbol || unique.has(item.yahooSymbol)) return;
                        unique.set(item.yahooSymbol, item);
                    });
                    sourceStatus.push({
                        source: 'Scrapling',
                        status: scraped.status,
                        count: scraped.count,
                        ...(scraped.error ? { error: scraped.error } : {}),
                    });
                } catch (scrapeError) {
                    sourceStatus.push({ source: 'Scrapling', status: 'error', count: 0, error: scrapeError.message || String(scrapeError) });
                }
            } else {
                sourceStatus.push({ source: 'Scrapling', status: 'skipped', count: 0 });
            }
            const symbolCandidates = isTaiwanSymbol(normalizedSymbol) && directTaiwan.length === 0
                ? buildSymbolCandidates(query, scrapedResults)
                : [];

            return res.json({
                success: true,
                results: Array.from(unique.values()).slice(0, 16),
                symbolCandidates,
                sourceStatus,
                dataSource: 'Symbol directory + Yahoo Finance + Scrapling fallback',
                generatedAt: new Date().toISOString(),
            });
        } catch (error) {
            console.error('[Stocks] Failed to search symbols:', error);
            return res.status(error.statusCode || 500).json({ error: error.message });
        }
    });

    router.get('/api/stocks/providers', async (req, res) => {
        try {
            const providerService = getUserProviderService(req);
            return res.json({
                success: true,
                providers: await providerService.listProviders(),
                presets: Object.values(PROVIDERS),
                generatedAt: new Date().toISOString(),
            });
        } catch (error) {
            console.error('[Stocks] Failed to list API providers:', error);
            return res.status(500).json({ error: error.message });
        }
    });

    router.post('/api/stocks/providers', async (req, res) => {
        try {
            const providerService = getUserProviderService(req);
            return res.json({
                success: true,
                provider: await providerService.saveProvider(req.body || {}),
                providers: await providerService.listProviders(),
                generatedAt: new Date().toISOString(),
            });
        } catch (error) {
            console.error('[Stocks] Failed to save API provider:', error);
            return res.status(400).json({ error: error.message });
        }
    });

    router.put('/api/stocks/providers/:id', async (req, res) => {
        try {
            const providerService = getUserProviderService(req);
            return res.json({
                success: true,
                provider: await providerService.saveProvider({ ...(req.body || {}), id: req.params.id }),
                providers: await providerService.listProviders(),
                generatedAt: new Date().toISOString(),
            });
        } catch (error) {
            console.error('[Stocks] Failed to update API provider:', error);
            return res.status(400).json({ error: error.message });
        }
    });

    router.delete('/api/stocks/providers/:id', async (req, res) => {
        try {
            const providerService = getUserProviderService(req);
            return res.json({
                success: true,
                providers: await providerService.deleteProvider(req.params.id),
                generatedAt: new Date().toISOString(),
            });
        } catch (error) {
            console.error('[Stocks] Failed to delete API provider:', error);
            return res.status(400).json({ error: error.message });
        }
    });

    router.post('/api/stocks/providers/test', async (req, res) => {
        try {
            const providerService = getUserProviderService(req);
            const id = req.body?.id;
            let payload = req.body || {};
            if (id && !payload.apiKey) {
                const stored = await providerService.getProviderWithSecret(id);
                if (stored) {
                    payload = {
                        ...payload,
                        provider: payload.provider || stored.provider,
                        apiKey: stored.api_key,
                        testSymbol: payload.testSymbol || stored.test_symbol,
                    };
                }
            }
            return res.json({
                success: true,
                result: await providerService.testProvider(payload),
                providers: await providerService.listProviders(),
                generatedAt: new Date().toISOString(),
            });
        } catch (error) {
            console.error('[Stocks] Failed to test API provider:', error);
            return res.status(400).json({ error: error.message });
        }
    });

    router.get('/api/stocks/watchlist', async (req, res) => {
        try {
            const watchlistService = getUserWatchlistService(req);
            return res.json({
                success: true,
                groups: await watchlistService.list(),
                generatedAt: new Date().toISOString(),
            });
        } catch (error) {
            console.error('[Stocks] Failed to read watchlist:', error);
            return res.status(500).json({ error: error.message });
        }
    });

    router.post('/api/stocks/watchlist/import', async (req, res) => {
        try {
            const watchlistService = getUserWatchlistService(req);
            return res.json({
                success: true,
                groups: await watchlistService.importItems(req.body?.items || []),
                generatedAt: new Date().toISOString(),
            });
        } catch (error) {
            console.error('[Stocks] Failed to import watchlist:', error);
            return res.status(400).json({ error: error.message });
        }
    });

    router.post('/api/stocks/watchlist/groups', async (req, res) => {
        try {
            const watchlistService = getUserWatchlistService(req);
            return res.json({
                success: true,
                groups: await watchlistService.createGroup(req.body?.name),
                generatedAt: new Date().toISOString(),
            });
        } catch (error) {
            console.error('[Stocks] Failed to create watchlist group:', error);
            return res.status(400).json({ error: error.message });
        }
    });

    router.put('/api/stocks/watchlist/groups/:id', async (req, res) => {
        try {
            const watchlistService = getUserWatchlistService(req);
            return res.json({
                success: true,
                groups: await watchlistService.updateGroup(req.params.id, req.body || {}),
                generatedAt: new Date().toISOString(),
            });
        } catch (error) {
            console.error('[Stocks] Failed to update watchlist group:', error);
            return res.status(400).json({ error: error.message });
        }
    });

    router.delete('/api/stocks/watchlist/groups/:id', async (req, res) => {
        try {
            const watchlistService = getUserWatchlistService(req);
            return res.json({
                success: true,
                groups: await watchlistService.deleteGroup(req.params.id),
                generatedAt: new Date().toISOString(),
            });
        } catch (error) {
            console.error('[Stocks] Failed to delete watchlist group:', error);
            return res.status(400).json({ error: error.message });
        }
    });

    router.post('/api/stocks/watchlist/items', async (req, res) => {
        try {
            const watchlistService = getUserWatchlistService(req);
            return res.json({
                success: true,
                groups: await watchlistService.addItem(req.body || {}),
                generatedAt: new Date().toISOString(),
            });
        } catch (error) {
            console.error('[Stocks] Failed to add watchlist item:', error);
            return res.status(400).json({ error: error.message });
        }
    });

    router.put('/api/stocks/watchlist/items/:id', async (req, res) => {
        try {
            const watchlistService = getUserWatchlistService(req);
            return res.json({
                success: true,
                groups: await watchlistService.updateItem(req.params.id, req.body || {}),
                generatedAt: new Date().toISOString(),
            });
        } catch (error) {
            console.error('[Stocks] Failed to update watchlist item:', error);
            return res.status(400).json({ error: error.message });
        }
    });

    router.delete('/api/stocks/watchlist/items/:id', async (req, res) => {
        try {
            const watchlistService = getUserWatchlistService(req);
            return res.json({
                success: true,
                groups: await watchlistService.deleteItem(req.params.id),
                generatedAt: new Date().toISOString(),
            });
        } catch (error) {
            console.error('[Stocks] Failed to delete watchlist item:', error);
            return res.status(400).json({ error: error.message });
        }
    });

    router.get('/api/stocks/context', async (req, res) => {
        try {
            const symbols = String(req.query.symbols || '')
                .split(',')
                .map(normalizeSymbol)
                .filter(Boolean)
                .slice(0, 5);
            if (!symbols.length) return res.json({ success: true, items: [], errors: [] });

            const settled = await Promise.allSettled(symbols.map(async (symbol) => {
                let quote = null;
                const sourceStatus = [];
                let symbolCandidates = [];
                try {
                    quote = await fetchQuote(symbol);
                } catch (quoteError) {
                    if (quoteError.statusCode !== 404) throw quoteError;
                    sourceStatus.push({
                        source: 'Yahoo Finance',
                        status: 'not-found',
                        error: 'Yahoo Finance 找不到此代號的報價。',
                    });
                    try {
                        const scraped = await fetchScraplingSymbolSearch(getDisplaySymbol(symbol), { limit: 6 });
                        sourceStatus.push({
                            source: 'Scrapling',
                            status: scraped.status,
                            count: scraped.count,
                            ...(scraped.error ? { error: scraped.error } : {}),
                        });
                        symbolCandidates = buildSymbolCandidates(symbol, scraped.results);
                    } catch (scrapeError) {
                        sourceStatus.push({
                            source: 'Scrapling',
                            status: 'error',
                            count: 0,
                            error: scrapeError.message || String(scrapeError),
                        });
                        symbolCandidates = buildSymbolCandidates(symbol);
                    }
                }
                let history = {
                    points: [],
                    dataQuality: 'not-found',
                    indicators: {},
                };
                try {
                    const chart = await fetchChart(symbol, '3mo', '1d');
                    const resolvedSymbol = chart?._resolvedSymbol || symbol;
                    history = normalizeHistory(resolvedSymbol, chart);
                } catch (historyError) {
                    if (historyError.statusCode !== 404) throw historyError;
                    sourceStatus.push({
                        source: 'Yahoo Finance History',
                        status: 'not-found',
                        error: 'Yahoo Finance 找不到可用 K 線資料。',
                    });
                }
                let news = null;
                try {
                    news = quote ? await fetchStockNews(quote, { limit: 3 }) : { results: [], sourceStatus: [] };
                } catch (error) {
                    news = { results: [], sourceStatus: [{ source: 'news', status: 'error', error: error.message || String(error) }] };
                }
                return {
                    symbol: quote?.symbol || getDisplaySymbol(symbol),
                    yahooSymbol: quote?.yahooSymbol || symbol,
                    name: quote?.name || getDisplaySymbol(symbol),
                    market: quote?.market || inferMarket(symbol),
                    quote,
                    indicators: history.indicators,
                    history: {
                        points: history.points.slice(-30),
                        dataQuality: history.dataQuality,
                    },
                    news: {
                        results: Array.isArray(news?.results) ? news.results.slice(0, 3) : [],
                        sourceStatus: Array.isArray(news?.sourceStatus) ? news.sourceStatus : [],
                    },
                    dataQuality: quote && history.dataQuality !== 'not-found' ? history.dataQuality : 'not-found',
                    sourceStatus,
                    symbolCandidates,
                };
            }));

            const items = [];
            const errors = [];
            settled.forEach((result, index) => {
                if (result.status === 'fulfilled') items.push(result.value);
                else errors.push({ symbol: symbols[index], error: result.reason?.message || String(result.reason) });
            });
            return res.json({
                success: true,
                items,
                errors,
                generatedAt: new Date().toISOString(),
            });
        } catch (error) {
            console.error('[Stocks] Failed to build stock context:', error);
            return res.status(error.statusCode || 500).json({ error: error.message });
        }
    });

    router.post('/api/stocks/symbols/refresh', async (req, res) => {
        try {
            const directory = await refreshStockSymbolDirectory({ force: req.body?.force === true });
            return res.json({
                success: true,
                generatedAt: directory.generatedAt,
                count: Array.isArray(directory.items) ? directory.items.length : 0,
                sourceStatus: directory.sourceStatus || [],
            });
        } catch (error) {
            console.error('[Stocks] Failed to refresh symbol directory:', error);
            return res.status(error.statusCode || 500).json({ error: error.message });
        }
    });

    router.get('/api/stocks/news', async (req, res) => {
        try {
            const symbol = normalizeSymbol(req.query.symbol);
            if (!symbol) return res.status(400).json({ error: 'Missing symbol' });
            const quote = req.query.name
                ? { symbol, yahooSymbol: symbol, name: String(req.query.name || ''), market: inferMarket(symbol) }
                : null;
            const news = await fetchStockNews(quote || symbol, { limit: 6 });
            return res.json({
                success: true,
                news,
                query: buildStockNewsQuery(quote || symbol),
                generatedAt: new Date().toISOString(),
            });
        } catch (error) {
            console.error('[Stocks] Failed to fetch news:', error);
            return res.status(error.statusCode || 500).json({ error: error.message });
        }
    });

    router.get('/api/stocks/snapshot', (req, res) => {
        try {
            return res.json({
                success: true,
                snapshot: readStockSnapshot(),
            });
        } catch (error) {
            return res.status(500).json({ error: error.message });
        }
    });

    router.post('/api/stocks/snapshot', (req, res) => {
        try {
            const snapshot = saveStockSnapshot(req.body?.snapshot || req.body);
            return res.json({
                success: true,
                snapshot,
            });
        } catch (error) {
            return res.status(400).json({ error: error.message });
        }
    });

    router.post('/api/stocks/snapshot/refresh', async (req, res) => {
        try {
            const snapshot = await refreshStockSnapshot({
                snapshot: req.body?.snapshot,
                symbols: req.body?.symbols,
                selectedSymbol: req.body?.selectedSymbol,
                selectedRange: req.body?.selectedRange,
                marketFilter: req.body?.marketFilter,
                trigger: req.body?.trigger || 'dashboard-refresh',
            });
            return res.json({
                success: true,
                snapshot,
            });
        } catch (error) {
            console.error('[Stocks] Failed to refresh snapshot:', error);
            return res.status(error.statusCode || 500).json({ error: error.message });
        }
    });

    router.get('/api/stocks/most-active', async (req, res) => {
        try {
            const market = String(req.query.market || 'tw').toLowerCase();
            const limit = clamp(toNumber(req.query.limit, 50), 1, MOST_ACTIVE_LIMIT_MAX);
            const items = market === 'us'
                ? await fetchUsMostActive(limit)
                : await fetchTwseMostActive(limit);
            return res.json({
                success: true,
                market: market === 'us' ? 'us' : 'tw',
                items,
                generatedAt: new Date().toISOString(),
            });
        } catch (error) {
            console.error('[Stocks] Failed to fetch most active list:', error);
            return res.status(error.statusCode || 500).json({ error: error.message });
        }
    });

    router.post('/api/stocks/decision', (req, res) => {
        try {
            const snapshot = req.body?.snapshot || readStockSnapshot();
            const decision = buildDecision(snapshot, { mode: 'stock' });
            return res.json({
                success: true,
                decision,
            });
        } catch (error) {
            return res.status(400).json({ error: error.message });
        }
    });

    router.post('/api/stocks/simulate', (req, res) => {
        try {
            const snapshot = req.body?.snapshot || readStockSnapshot();
            const simulation = simulatePortfolio(snapshot, req.body || {});
            return res.json({
                success: true,
                simulation,
            });
        } catch (error) {
            return res.status(400).json({ error: error.message });
        }
    });

    return router;
};

module.exports._test = {
    normalizeSymbol,
    getYahooSymbolCandidates,
    inferMarket,
    buildSymbolCandidates,
    buildUnconfirmedTaiwanCandidates,
};


