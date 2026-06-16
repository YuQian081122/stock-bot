const fs = require('fs');
const path = require('path');

const DEFAULT_DB_PATH = path.join(process.cwd(), 'data', 'stocks', 'providers.sqlite');
const PROVIDERS = {
    yahoo: {
        id: 'yahoo',
        label: 'Yahoo Finance',
        needsApiKey: false,
        supports: ['quote', 'history', 'search'],
    },
    alphavantage: {
        id: 'alphavantage',
        label: 'Alpha Vantage',
        needsApiKey: true,
        supports: ['quote', 'history', 'search'],
    },
    finnhub: {
        id: 'finnhub',
        label: 'Finnhub',
        needsApiKey: true,
        supports: ['quote', 'search'],
    },
    twelvedata: {
        id: 'twelvedata',
        label: 'Twelve Data',
        needsApiKey: true,
        supports: ['quote', 'history', 'search'],
    },
};

let sqlite3Instance = null;

function getSqlite3() {
    if (sqlite3Instance) return sqlite3Instance;
    sqlite3Instance = require('sqlite3').verbose();
    return sqlite3Instance;
}

function nowIso() {
    return new Date().toISOString();
}

function clean(value) {
    return String(value || '').trim();
}

function toNumber(value, fallback = 0) {
    if (value === null || value === undefined || value === '') return fallback;
    const cleaned = String(value).replace(/[%,$]/g, '').trim();
    const numeric = Number(cleaned);
    return Number.isFinite(numeric) ? numeric : fallback;
}

function normalizeSymbol(input) {
    const raw = clean(input).toUpperCase().replace(/\s+/g, '');
    if (!raw) return '';
    if (/^\d{4,6}[A-Z]{0,3}$/.test(raw)) return `${raw}.TW`;
    return raw.replace(/[^A-Z0-9.^=-]/g, '').slice(0, 24);
}

function inferMarket(symbol) {
    const value = clean(symbol);
    return /\.(TW|TWO)$/i.test(value) || /^\d{4,6}[A-Z]{0,3}$/i.test(value) ? 'tw' : 'us';
}

function displaySymbol(symbol) {
    return clean(symbol).replace(/\.(TW|TWO)$/i, '');
}

function providerLabel(provider) {
    return PROVIDERS[provider]?.label || provider;
}

function maskApiKey(apiKey) {
    const value = clean(apiKey);
    if (!value) return '';
    if (value.length < 9) return '••••';
    return `${value.slice(0, 4)}••••${value.slice(-4)}`;
}

function promisifyDb(db) {
    return {
        run(sql, params = []) {
            return new Promise((resolve, reject) => {
                db.run(sql, params, function onRun(error) {
                    if (error) reject(error);
                    else resolve(this);
                });
            });
        },
        all(sql, params = []) {
            return new Promise((resolve, reject) => {
                db.all(sql, params, (error, rows) => {
                    if (error) reject(error);
                    else resolve(rows || []);
                });
            });
        },
        get(sql, params = []) {
            return new Promise((resolve, reject) => {
                db.get(sql, params, (error, row) => {
                    if (error) reject(error);
                    else resolve(row || null);
                });
            });
        },
    };
}

function serializeProvider(row) {
    return {
        id: row.id,
        provider: row.provider,
        label: providerLabel(row.provider),
        enabled: row.enabled === 1 || row.enabled === true,
        priority: Number(row.priority || 0),
        testSymbol: row.test_symbol || '',
        apiKeyMasked: maskApiKey(row.api_key),
        lastTestStatus: row.last_test_status || 'untested',
        lastTestMessage: row.last_test_message || '',
        lastTestAt: row.last_test_at || null,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        supports: PROVIDERS[row.provider]?.supports || [],
    };
}

function normalizeProviderQuote(provider, requestedSymbol, payload) {
    const symbol = normalizeSymbol(requestedSymbol);
    if (provider === 'alphavantage') {
        const quote = payload?.['Global Quote'] || {};
        const price = toNumber(quote['05. price']);
        const previousClose = toNumber(quote['08. previous close'], price);
        const change = toNumber(quote['09. change'], price - previousClose);
        const changePercent = toNumber(quote['10. change percent'], previousClose ? (change / previousClose) * 100 : 0);
        if (!price) throw new Error('供應商回傳格式不符');
        return buildQuote(provider, symbol, price, previousClose, change, changePercent);
    }
    if (provider === 'finnhub') {
        const price = toNumber(payload?.c);
        const previousClose = toNumber(payload?.pc, price);
        const change = toNumber(payload?.d, price - previousClose);
        const changePercent = toNumber(payload?.dp, previousClose ? (change / previousClose) * 100 : 0);
        if (!price) throw new Error('供應商回傳格式不符');
        return buildQuote(provider, symbol, price, previousClose, change, changePercent);
    }
    if (provider === 'twelvedata') {
        const price = toNumber(payload?.close || payload?.price);
        const previousClose = toNumber(payload?.previous_close, price);
        const change = toNumber(payload?.change, price - previousClose);
        const changePercent = toNumber(payload?.percent_change, previousClose ? (change / previousClose) * 100 : 0);
        if (!price) throw new Error(payload?.message || '供應商回傳格式不符');
        return buildQuote(provider, symbol, price, previousClose, change, changePercent);
    }
    throw new Error('不支援的供應商');
}

function buildQuote(provider, symbol, price, previousClose, change, changePercent) {
    return {
        symbol: displaySymbol(symbol),
        yahooSymbol: symbol,
        name: displaySymbol(symbol),
        market: inferMarket(symbol),
        currency: inferMarket(symbol) === 'tw' ? 'TWD' : 'USD',
        price,
        previousClose,
        open: null,
        dayHigh: null,
        dayLow: null,
        change,
        changePercent,
        volume: 0,
        turnover: 0,
        sector: inferMarket(symbol) === 'tw' ? '台股' : '美股',
        dataSource: providerLabel(provider),
        lastUpdatedAt: nowIso(),
        hasIntradayData: false,
        dataQuality: 'provider-fallback',
    };
}

function normalizeProviderHistory(provider, requestedSymbol, payload) {
    const symbol = normalizeSymbol(requestedSymbol);
    let rows = [];
    if (provider === 'alphavantage') {
        const series = payload?.['Time Series (Daily)'] || {};
        rows = Object.entries(series).map(([date, row]) => ({
            time: date,
            open: row['1. open'],
            high: row['2. high'],
            low: row['3. low'],
            close: row['4. close'],
            volume: row['5. volume'],
        }));
    } else if (provider === 'twelvedata') {
        rows = Array.isArray(payload?.values) ? payload.values.map((row) => ({
            time: row.datetime,
            open: row.open,
            high: row.high,
            low: row.low,
            close: row.close,
            volume: row.volume,
        })) : [];
    } else {
        rows = [];
    }
    const points = rows
        .map((row) => {
            const close = toNumber(row.close);
            const open = toNumber(row.open, close);
            const high = toNumber(row.high, Math.max(open, close));
            const low = toNumber(row.low, Math.min(open, close));
            if (!close) return null;
            return {
                time: new Date(row.time).toISOString(),
                open,
                high,
                low,
                close,
                price: close,
                volume: toNumber(row.volume),
            };
        })
        .filter(Boolean)
        .sort((a, b) => new Date(a.time) - new Date(b.time));
    if (!points.length) throw new Error('供應商回傳格式不符');
    return {
        symbol: displaySymbol(symbol),
        yahooSymbol: symbol,
        points,
        dataQuality: 'provider-fallback',
        indicators: {},
    };
}

function buildProviderUrls(provider, apiKey, symbol) {
    const safeSymbol = normalizeSymbol(symbol);
    if (provider === 'alphavantage') {
        return {
            quote: `https://www.alphavantage.co/query?function=GLOBAL_QUOTE&symbol=${encodeURIComponent(safeSymbol)}&apikey=${encodeURIComponent(apiKey)}`,
            history: `https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol=${encodeURIComponent(safeSymbol)}&apikey=${encodeURIComponent(apiKey)}`,
        };
    }
    if (provider === 'finnhub') {
        return {
            quote: `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(safeSymbol)}&token=${encodeURIComponent(apiKey)}`,
        };
    }
    if (provider === 'twelvedata') {
        return {
            quote: `https://api.twelvedata.com/quote?symbol=${encodeURIComponent(safeSymbol)}&apikey=${encodeURIComponent(apiKey)}`,
            history: `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(safeSymbol)}&interval=1day&outputsize=90&apikey=${encodeURIComponent(apiKey)}`,
        };
    }
    return {};
}

class StockApiProviderService {
    constructor(options = {}) {
        this.dbPath = options.dbPath || DEFAULT_DB_PATH;
        this.fetchImpl = options.fetchImpl || global.fetch;
        this.db = null;
        this.sql = null;
        this.readyPromise = null;
    }

    async init() {
        if (this.readyPromise) return this.readyPromise;
        this.readyPromise = (async () => {
            fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
            const sqlite3 = getSqlite3();
            this.db = new sqlite3.Database(this.dbPath);
            this.sql = promisifyDb(this.db);
            await this.sql.run('PRAGMA journal_mode = WAL;');
            await this.sql.run('PRAGMA synchronous = NORMAL;');
            await this.sql.run(`
                CREATE TABLE IF NOT EXISTS stock_api_providers (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    provider TEXT NOT NULL,
                    api_key TEXT NOT NULL DEFAULT '',
                    test_symbol TEXT NOT NULL DEFAULT 'NVDA',
                    enabled INTEGER NOT NULL DEFAULT 0,
                    priority INTEGER NOT NULL DEFAULT 50,
                    last_test_status TEXT NOT NULL DEFAULT 'untested',
                    last_test_message TEXT NOT NULL DEFAULT '',
                    last_test_at TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
            `);
        })();
        return this.readyPromise;
    }

    async listProviders() {
        await this.init();
        const rows = await this.sql.all('SELECT * FROM stock_api_providers ORDER BY enabled DESC, priority ASC, id ASC');
        return rows.map(serializeProvider);
    }

    async getProviderWithSecret(id) {
        await this.init();
        return this.sql.get('SELECT * FROM stock_api_providers WHERE id = ?', [Number(id)]);
    }

    async saveProvider(input = {}) {
        await this.init();
        const provider = clean(input.provider).toLowerCase();
        if (!PROVIDERS[provider] || provider === 'yahoo') throw new Error('不支援的供應商');
        const timestamp = nowIso();
        const enabled = input.enabled === true ? 1 : 0;
        const testSymbol = normalizeSymbol(input.testSymbol || 'NVDA');
        const priority = Number.isFinite(Number(input.priority)) ? Number(input.priority) : 50;
        const id = Number(input.id || 0);
        if (id > 0) {
            const current = await this.getProviderWithSecret(id);
            if (!current) throw new Error('找不到供應商設定');
            const apiKey = clean(input.apiKey) || current.api_key;
            await this.sql.run(`
                UPDATE stock_api_providers
                SET provider = ?, api_key = ?, test_symbol = ?, enabled = ?, priority = ?, updated_at = ?
                WHERE id = ?
            `, [provider, apiKey, testSymbol, enabled, priority, timestamp, id]);
            return serializeProvider(await this.getProviderWithSecret(id));
        }
        const result = await this.sql.run(`
            INSERT INTO stock_api_providers (provider, api_key, test_symbol, enabled, priority, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `, [provider, clean(input.apiKey), testSymbol, enabled, priority, timestamp, timestamp]);
        return serializeProvider(await this.getProviderWithSecret(result.lastID));
    }

    async deleteProvider(id) {
        await this.init();
        await this.sql.run('DELETE FROM stock_api_providers WHERE id = ?', [Number(id)]);
        return this.listProviders();
    }

    async updateTestResult(id, result) {
        if (!id) return;
        await this.init();
        await this.sql.run(`
            UPDATE stock_api_providers
            SET last_test_status = ?, last_test_message = ?, last_test_at = ?, updated_at = ?
            WHERE id = ?
        `, [result.status || 'error', result.message || '', nowIso(), nowIso(), Number(id)]);
    }

    async fetchJson(url) {
        if (typeof this.fetchImpl !== 'function') throw new Error('目前環境無法呼叫外部 API');
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10000);
        try {
            const response = await this.fetchImpl(url, {
                headers: { Accept: 'application/json', 'User-Agent': 'GolemDashboard/1.0' },
                signal: controller.signal,
            });
            const text = await response.text();
            let payload = null;
            try {
                payload = text ? JSON.parse(text) : null;
            } catch (_error) {
                throw new Error('供應商回傳格式不符');
            }
            if (!response.ok) {
                if (response.status === 401 || response.status === 403) throw new Error('API Key 無效或權限不足');
                throw new Error(`供應商呼叫失敗 (${response.status})`);
            }
            return payload;
        } finally {
            clearTimeout(timer);
        }
    }

    async testProvider(input = {}) {
        const provider = clean(input.provider).toLowerCase();
        const apiKey = clean(input.apiKey);
        const symbol = normalizeSymbol(input.testSymbol || 'NVDA');
        if (!PROVIDERS[provider] || provider === 'yahoo') {
            return { success: false, status: 'error', message: '不支援的供應商' };
        }
        if (!apiKey) {
            return { success: false, status: 'error', message: '請先輸入 API Key' };
        }
        try {
            const urls = buildProviderUrls(provider, apiKey, symbol);
            const quotePayload = await this.fetchJson(urls.quote);
            const quote = normalizeProviderQuote(provider, symbol, quotePayload);
            let history = null;
            if (urls.history) {
                try {
                    history = normalizeProviderHistory(provider, symbol, await this.fetchJson(urls.history));
                } catch (_error) {
                    history = null;
                }
            }
            const result = {
                success: true,
                status: 'ok',
                message: history ? '報價與歷史資料測試成功' : '報價測試成功，歷史資料未啟用或權限不足',
                quote,
                historyPoints: history?.points?.length || 0,
                supports: PROVIDERS[provider].supports,
            };
            await this.updateTestResult(input.id, result);
            return result;
        } catch (error) {
            const result = {
                success: false,
                status: 'error',
                message: error.message || '供應商測試失敗',
            };
            await this.updateTestResult(input.id, result);
            return result;
        }
    }

    async getEnabledProviders() {
        await this.init();
        return this.sql.all('SELECT * FROM stock_api_providers WHERE enabled = 1 ORDER BY priority ASC, id ASC');
    }

    async fetchFallbackQuote(symbol) {
        const providers = await this.getEnabledProviders();
        for (const provider of providers) {
            try {
                const urls = buildProviderUrls(provider.provider, provider.api_key, symbol);
                if (!urls.quote) continue;
                return normalizeProviderQuote(provider.provider, symbol, await this.fetchJson(urls.quote));
            } catch (_error) {
                continue;
            }
        }
        return null;
    }

    async fetchFallbackHistory(symbol) {
        const providers = await this.getEnabledProviders();
        for (const provider of providers) {
            try {
                const urls = buildProviderUrls(provider.provider, provider.api_key, symbol);
                if (!urls.history) continue;
                return normalizeProviderHistory(provider.provider, symbol, await this.fetchJson(urls.history));
            } catch (_error) {
                continue;
            }
        }
        return null;
    }
}

let defaultService = null;

function getStockApiProviderService(options = {}) {
    if (options.dbPath || options.fetchImpl) return new StockApiProviderService(options);
    if (!defaultService) defaultService = new StockApiProviderService();
    return defaultService;
}

module.exports = {
    StockApiProviderService,
    getStockApiProviderService,
    PROVIDERS,
    DEFAULT_DB_PATH,
    maskApiKey,
    normalizeProviderQuote,
    normalizeProviderHistory,
    normalizeSymbol,
    inferMarket,
};
