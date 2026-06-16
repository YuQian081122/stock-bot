const {
    normalizeSymbol,
    fetchQuoteFromYahoo,
    fetchStockHistoryBundle,
    fetchStockNews,
} = require('./StockDashboardSnapshot');

function formatNumber(value, digits = 2) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return '—';
    return numeric.toLocaleString('zh-TW', {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    });
}

function formatSignedPercent(value) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return '—';
    const sign = numeric > 0 ? '+' : '';
    return `${sign}${numeric.toFixed(2)}%`;
}

function formatStockContextItem(item, options = {}) {
    const locale = options.locale === 'en' ? 'en' : 'zh-TW';
    if (!item || typeof item !== 'object') {
        return locale === 'en' ? 'No stock context available.' : '目前沒有可用股票資料。';
    }

    const quote = item.quote || {};
    const indicators = item.indicators || {};
    const news = Array.isArray(item.news?.results) ? item.news.results.slice(0, 3) : [];
    const lines = [];

    if (locale === 'en') {
        lines.push(`Stock: ${item.name || ''} ${item.yahooSymbol || item.symbol || ''} (${item.market || 'unknown'})`);
        lines.push(`Data quality: ${item.dataQuality || 'unknown'}`);
        if (quote.price !== undefined) {
            lines.push(`Quote: ${quote.price} ${quote.currency || ''}; change ${quote.change ?? 'n/a'} (${formatSignedPercent(quote.changePercent)})`);
        } else {
            lines.push('Quote: unavailable');
        }
        if (indicators.rsi14 != null) lines.push(`RSI(14): ${formatNumber(indicators.rsi14)}`);
        if (indicators.sma20 != null) lines.push(`SMA20: ${formatNumber(indicators.sma20)}`);
        if (news.length) {
            lines.push(`News: ${news.map((entry) => `${entry.source || 'Source'} - ${entry.title || ''}`).join('; ')}`);
        }
        return lines.join('\n');
    }

    lines.push(`股票：${item.name || '—'} ${item.yahooSymbol || item.symbol || ''}（${item.market === 'tw' ? '台股' : '美股'}）`);
    lines.push(`資料品質：${item.dataQuality || 'unknown'}`);
    if (quote.price !== undefined) {
        lines.push(`報價：${formatNumber(quote.price)} ${quote.currency || ''}，漲跌 ${formatNumber(quote.change)}（${formatSignedPercent(quote.changePercent)}）`);
    } else {
        lines.push('報價：目前沒有可用行情');
    }
    if (indicators.rsi14 != null) lines.push(`RSI(14)：${formatNumber(indicators.rsi14)}`);
    if (indicators.sma20 != null) lines.push(`SMA20：${formatNumber(indicators.sma20)}`);
    if (indicators.macd != null) lines.push(`MACD：${formatNumber(indicators.macd)}`);
    if (news.length) {
        lines.push(`新聞：${news.map((entry) => `${entry.source || '來源'} - ${entry.title || ''}`).join('；')}`);
    }
    return lines.join('\n');
}

function formatStockContextBlock(items, options = {}) {
    const rows = Array.isArray(items) ? items : [];
    if (!rows.length) return '';
    const locale = options.locale === 'en' ? 'en' : 'zh-TW';
    const body = rows.map((item) => formatStockContextItem(item, { locale })).join('\n\n');
    const updatedAt = options.generatedAt || new Date().toISOString();
    return [
        `<stock-context updated="${updatedAt}" scope="referenced-symbols">`,
        locale === 'en'
            ? 'Use the following stock context for this turn. If data quality is not-found or quote is missing, say so clearly. Do not fabricate prices or news.'
            : '以下是使用者本次引用股票的背景資料。若資料品質為 not-found 或報價缺失，請明確說明來源不足，不要假造行情。',
        body,
        '</stock-context>',
    ].join('\n');
}

async function fetchContextForSymbols(symbols = []) {
    const normalized = Array.from(new Set(
        (Array.isArray(symbols) ? symbols : [])
            .map((value) => normalizeSymbol(typeof value === 'string' ? value : (value?.yahooSymbol || value?.symbol || '')))
            .filter(Boolean)
    )).slice(0, 5);

    if (!normalized.length) {
        return { items: [], errors: [], generatedAt: new Date().toISOString() };
    }

    const settled = await Promise.allSettled(normalized.map(async (symbol) => {
        let quote = null;
        try {
            quote = await fetchQuoteFromYahoo(symbol);
        } catch (quoteError) {
            if (quoteError.statusCode !== 404) throw quoteError;
        }

        let history = { points: [], dataQuality: 'not-found', indicators: {} };
        try {
            history = await fetchStockHistoryBundle(symbol, '3mo', '1d');
        } catch (historyError) {
            if (historyError.statusCode !== 404) throw historyError;
        }

        let news = { results: [], sourceStatus: [] };
        try {
            news = quote ? await fetchStockNews(quote, { limit: 3 }) : news;
        } catch (error) {
            news = { results: [], sourceStatus: [{ source: 'news', status: 'error', error: error.message || String(error) }] };
        }

        return {
            symbol: quote?.symbol || symbol.replace(/\.(TW|TWO)$/i, ''),
            yahooSymbol: quote?.yahooSymbol || symbol,
            name: quote?.name || symbol,
            market: quote?.market || (/\.(TW|TWO)$/i.test(symbol) ? 'tw' : 'us'),
            quote,
            indicators: history.indicators || {},
            history: {
                points: Array.isArray(history.points) ? history.points.slice(-30) : [],
                dataQuality: history.dataQuality || 'not-found',
            },
            news: {
                results: Array.isArray(news?.results) ? news.results.slice(0, 3) : [],
                sourceStatus: Array.isArray(news?.sourceStatus) ? news.sourceStatus : [],
            },
            dataQuality: quote && history.dataQuality !== 'not-found' ? history.dataQuality : 'not-found',
        };
    }));

    const items = [];
    const errors = [];
    settled.forEach((result, index) => {
        if (result.status === 'fulfilled') items.push(result.value);
        else errors.push({ symbol: normalized[index], error: result.reason?.message || String(result.reason) });
    });

    return {
        items,
        errors,
        generatedAt: new Date().toISOString(),
    };
}

module.exports = {
    formatStockContextItem,
    formatStockContextBlock,
    fetchContextForSymbols,
};
