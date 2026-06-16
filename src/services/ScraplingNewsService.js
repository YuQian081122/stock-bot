const path = require('path');
const { spawn } = require('child_process');

const DEFAULT_LIMIT = 6;
const DEFAULT_DAYS = 14;
const DEFAULT_TIMEOUT_MS = 12000;
const SIDECAR_PATH = path.resolve(process.cwd(), 'scripts', 'python', 'stock_news_scraper.py');

function clampLimit(value) {
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue)) return DEFAULT_LIMIT;
    return Math.max(1, Math.min(12, Math.floor(numericValue)));
}

function buildScraplingPayload(queryInfo = {}, options = {}) {
    const dateWindowDays = Number(queryInfo?.dateWindow?.days);
    const days = Number.isFinite(Number(options.days))
        ? Number(options.days)
        : Number.isFinite(dateWindowDays)
            ? dateWindowDays
            : DEFAULT_DAYS;

    return {
        symbol: String(queryInfo.symbol || queryInfo.yahooSymbol || '').trim(),
        name: String(queryInfo.name || '').trim(),
        market: String(queryInfo.market || '').trim() || 'tw',
        query: String(queryInfo.query || '').trim(),
        limit: clampLimit(options.limit),
        days: Math.max(1, Math.min(30, Math.floor(days))),
        ...(options.mode ? { mode: String(options.mode) } : {}),
    };
}

function sanitizeResult(item) {
    if (!item || typeof item !== 'object') return null;
    const title = String(item.title || '').trim();
    const url = String(item.url || '').trim();
    if (!title || !url) return null;

    return {
        title,
        url,
        snippet: String(item.snippet || '').trim(),
        source: String(item.source || 'Scrapling').trim(),
        publishedAt: String(item.publishedAt || '').trim(),
    };
}

function parseScraplingOutput(rawOutput, limit = DEFAULT_LIMIT) {
    let payload;
    try {
        payload = JSON.parse(String(rawOutput || '{}'));
    } catch (error) {
        return {
            source: 'Scrapling',
            status: 'error',
            count: 0,
            results: [],
            error: `Scrapling 回傳 JSON 解析失敗：${error.message}`,
            diagnostics: { rawOutput: String(rawOutput || '').slice(0, 500) },
        };
    }

    const diagnostics = payload?.diagnostics && typeof payload.diagnostics === 'object'
        ? payload.diagnostics
        : {};
    const status = String(payload?.status || diagnostics.status || 'ok');
    const results = Array.isArray(payload?.results)
        ? payload.results.map(sanitizeResult).filter(Boolean).slice(0, clampLimit(limit))
        : [];
    const error = payload?.error || diagnostics.error || null;

    return {
        source: String(payload?.source || 'Scrapling'),
        status,
        count: results.length,
        results,
        ...(error ? { error: String(error) } : {}),
        diagnostics,
    };
}

function sanitizeSymbolResult(item) {
    if (!item || typeof item !== 'object') return null;
    const symbol = String(item.symbol || '').trim().toUpperCase();
    const yahooSymbol = String(item.yahooSymbol || symbol).trim().toUpperCase();
    const name = String(item.name || '').trim();
    if (!symbol || !yahooSymbol || !name) return null;
    const market = String(item.market || (/\.(TW|TWO)$/.test(yahooSymbol) ? 'tw' : 'us')).toLowerCase() === 'tw' ? 'tw' : 'us';
    return {
        symbol,
        yahooSymbol,
        name,
        market,
        exchange: String(item.exchange || '').trim(),
        type: String(item.type || 'EQUITY').trim(),
        sector: String(item.sector || '').trim(),
        dataSource: 'Scrapling',
        url: String(item.url || '').trim(),
    };
}

function parseScraplingSymbolSearchOutput(rawOutput, limit = DEFAULT_LIMIT) {
    const parsed = parseScraplingOutput(rawOutput, limit);
    let payload = {};
    try {
        payload = JSON.parse(String(rawOutput || '{}'));
    } catch {
        payload = {};
    }
    const results = Array.isArray(payload.results)
        ? payload.results.map(sanitizeSymbolResult).filter(Boolean).slice(0, clampLimit(limit))
        : [];
    return {
        source: 'Scrapling',
        status: parsed.status,
        count: results.length,
        results,
        ...(parsed.error ? { error: parsed.error } : {}),
        diagnostics: parsed.diagnostics,
    };
}

function getPythonCommand() {
    if (process.env.SCRAPLING_PYTHON) return process.env.SCRAPLING_PYTHON;
    return process.platform === 'win32' ? 'python' : 'python3';
}

function runSidecar(payload, options = {}) {
    return new Promise((resolve) => {
        const timeoutMs = Math.max(1000, Number(options.timeoutMs || process.env.SCRAPLING_TIMEOUT_MS || DEFAULT_TIMEOUT_MS));
        const child = spawn(getPythonCommand(), [options.sidecarPath || SIDECAR_PATH], {
            stdio: ['pipe', 'pipe', 'pipe'],
            windowsHide: true,
        });
        let stdout = '';
        let stderr = '';
        let settled = false;

        const finish = (result) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(result);
        };

        const timer = setTimeout(() => {
            child.kill();
            finish({
                source: 'Scrapling',
                status: 'timeout',
                count: 0,
                results: [],
                error: `Scrapling sidecar 超過 ${timeoutMs}ms 未回應`,
                diagnostics: { stderr: stderr.slice(0, 500) },
            });
        }, timeoutMs);

        child.stdout.on('data', (chunk) => {
            stdout += chunk.toString('utf8');
        });
        child.stderr.on('data', (chunk) => {
            stderr += chunk.toString('utf8');
        });
        child.on('error', (error) => {
            finish({
                source: 'Scrapling',
                status: 'error',
                count: 0,
                results: [],
                error: `Scrapling sidecar 啟動失敗：${error.message}`,
                diagnostics: { stderr: stderr.slice(0, 500) },
            });
        });
        child.on('close', (code) => {
            const parsed = parseScraplingOutput(stdout, payload.limit);
            if (code !== 0 && parsed.status === 'ok') {
                finish({
                    ...parsed,
                    status: 'error',
                    error: `Scrapling sidecar 結束碼 ${code}`,
                    diagnostics: { ...parsed.diagnostics, stderr: stderr.slice(0, 500) },
                });
                return;
            }
            finish({
                ...parsed,
                diagnostics: { ...parsed.diagnostics, stderr: stderr.slice(0, 500) },
            });
        });

        child.stdin.end(JSON.stringify(payload));
    });
}

async function fetchScraplingNews(queryInfo = {}, options = {}) {
    const payload = buildScraplingPayload(queryInfo, options);
    if (!payload.symbol && !payload.query) {
        return {
            source: 'Scrapling',
            status: 'skipped',
            count: 0,
            results: [],
            error: '缺少股票代號或查詢字串',
            diagnostics: {},
        };
    }
    return runSidecar(payload, options);
}

async function fetchScraplingSymbolSearch(query, options = {}) {
    const payload = buildScraplingPayload({
        symbol: String(query || ''),
        name: String(query || ''),
        market: options.market || 'tw',
        query: `${String(query || '').trim()} 股票 代號 公司`,
        dateWindow: { days: 14 },
    }, { ...options, mode: 'symbol-search' });
    const result = await runSidecar(payload, options);
    if (result.status === 'ok' && Array.isArray(result.results)) {
        return parseScraplingSymbolSearchOutput(JSON.stringify(result), payload.limit);
    }
    return {
        source: 'Scrapling',
        status: result.status,
        count: 0,
        results: [],
        ...(result.error ? { error: result.error } : {}),
        diagnostics: result.diagnostics || {},
    };
}

module.exports = {
    SIDECAR_PATH,
    buildScraplingPayload,
    parseScraplingOutput,
    parseScraplingSymbolSearchOutput,
    fetchScraplingNews,
    fetchScraplingSymbolSearch,
};
