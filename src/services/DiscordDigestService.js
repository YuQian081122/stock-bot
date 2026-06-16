const fs = require('fs');
const path = require('path');
const { fetchQuoteFromYahoo, fetchStockHistoryBundle, fetchStockNews } = require('./StockDashboardSnapshot');
const { normalizePreferences } = require('./UserPreferencesService');

const DEFAULT_USER_DATA_ROOT = path.join(process.cwd(), 'data', 'users');
const MAX_SYMBOLS = 5;
const MAX_DISCORD_MESSAGE_LENGTH = 1850;

function formatNumber(value, digits = 2) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return '--';
    return numeric.toLocaleString('zh-TW', {
        maximumFractionDigits: digits,
        minimumFractionDigits: digits,
    });
}

function formatSignedPercent(value) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return '--';
    const sign = numeric > 0 ? '+' : '';
    return `${sign}${formatNumber(numeric)}%`;
}

function truncateDiscordMessage(text) {
    const value = String(text || '');
    if (value.length <= MAX_DISCORD_MESSAGE_LENGTH) return value;
    return `${value.slice(0, MAX_DISCORD_MESSAGE_LENGTH - 20)}\n...已截短`;
}

function pickNewsTitle(item) {
    return String(item?.title || item?.name || '').trim();
}

function formatDigestMessage(items, options = {}) {
    const generatedAt = options.generatedAt ? new Date(options.generatedAt) : new Date();
    const timeText = generatedAt.toLocaleString('zh-TW', {
        timeZone: 'Asia/Taipei',
        hour12: false,
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
    });
    const lines = [
        `📈 AI股神每日關注清單 (${timeText})`,
        '',
    ];

    for (const item of items.slice(0, MAX_SYMBOLS)) {
        const quote = item.quote || item;
        const code = quote.yahooSymbol || item.yahooSymbol || item.symbol || quote.symbol;
        const name = quote.name || item.name || code;
        const currency = quote.currency || '';
        const indicators = item.indicators || {};
        const newsTitle = pickNewsTitle(item.news?.results?.[0]);

        lines.push(`**${code} ${name}**`);
        lines.push(`價格：${formatNumber(quote.price)} ${currency} (${formatSignedPercent(quote.changePercent)})`);
        if (Number.isFinite(Number(indicators.rsi14))) {
            lines.push(`RSI(14)：${formatNumber(indicators.rsi14)}`);
        }
        if (Number.isFinite(Number(indicators.macd))) {
            lines.push(`MACD：${formatNumber(indicators.macd, 3)}`);
        }
        if (newsTitle) {
            lines.push(`新聞：${newsTitle}`);
        }
        lines.push('');
    }

    lines.push('⚠️ 以上為資料整理，非投資建議。');
    return truncateDiscordMessage(lines.join('\n'));
}

class DiscordDigestService {
    constructor(options = {}) {
        this.userDataRoot = options.userDataRoot || DEFAULT_USER_DATA_ROOT;
        this.fetchStockContexts = options.fetchStockContexts || this.fetchStockContexts.bind(this);
        this.sendDiscordMessage = options.sendDiscordMessage || null;
    }

    listDigestTargets() {
        if (!fs.existsSync(this.userDataRoot)) return [];
        return fs.readdirSync(this.userDataRoot, { withFileTypes: true })
            .filter((entry) => entry.isDirectory())
            .map((entry) => {
                const settingsPath = path.join(this.userDataRoot, entry.name, 'preferences', 'settings.json');
                if (!fs.existsSync(settingsPath)) return null;
                try {
                    const prefs = normalizePreferences(JSON.parse(fs.readFileSync(settingsPath, 'utf8')));
                    const notifications = prefs.notifications || {};
                    if (!notifications.discordUserId || !notifications.discordDailyDigest) return null;
                    if (!Array.isArray(notifications.discordDigestSymbols) || notifications.discordDigestSymbols.length === 0) return null;
                    return {
                        userId: entry.name,
                        discordUserId: notifications.discordUserId,
                        symbols: notifications.discordDigestSymbols.slice(0, MAX_SYMBOLS),
                    };
                } catch {
                    return null;
                }
            })
            .filter(Boolean);
    }

    async fetchStockContexts(symbols) {
        const selected = Array.from(new Set((symbols || []).filter(Boolean))).slice(0, MAX_SYMBOLS);
        const settled = await Promise.allSettled(selected.map(async (symbol) => {
            const quote = await fetchQuoteFromYahoo(symbol);
            let indicators = {};
            let news = { results: [] };
            try {
                indicators = (await fetchStockHistoryBundle(quote.yahooSymbol || symbol, '3mo', '1d')).indicators || {};
            } catch {
                indicators = {};
            }
            try {
                news = await fetchStockNews(quote, { limit: 1 });
            } catch {
                news = { results: [] };
            }
            return {
                symbol,
                yahooSymbol: quote.yahooSymbol || symbol,
                name: quote.name || symbol,
                quote,
                indicators,
                news,
            };
        }));

        return settled.map((result, index) => {
            if (result.status === 'fulfilled') return result.value;
            return {
                symbol: selected[index],
                name: selected[index],
                quote: { symbol: selected[index], price: null, changePercent: null },
                indicators: {},
                news: { results: [{ title: `資料更新失敗：${result.reason?.message || String(result.reason)}` }] },
            };
        });
    }

    async sendImmediateDigest({ discordUserId, symbols, generatedAt } = {}) {
        if (!discordUserId) throw new Error('Missing Discord user ID');
        const selected = Array.from(new Set((symbols || []).filter(Boolean))).slice(0, MAX_SYMBOLS);
        if (!selected.length) throw new Error('Please select at least one stock');
        if (typeof this.sendDiscordMessage !== 'function') throw new Error('Discord sender is not available');

        const items = await this.fetchStockContexts(selected);
        const text = formatDigestMessage(items, { generatedAt });
        await this.sendDiscordMessage(discordUserId, text);
        return { sent: true, count: selected.length };
    }

    async sendDailyDigests(options = {}) {
        const targets = this.listDigestTargets();
        const results = [];
        for (const target of targets) {
            try {
                const result = await this.sendImmediateDigest(target);
                results.push({ ...target, success: true, count: result.count });
            } catch (error) {
                results.push({ ...target, success: false, error: error.message || String(error) });
            }
        }
        if (options.logger && targets.length) {
            options.logger(`[DiscordDigest] Daily digest targets=${targets.length} sent=${results.filter((item) => item.success).length}`);
        }
        return results;
    }
}

module.exports = {
    DiscordDigestService,
    formatDigestMessage,
    truncateDiscordMessage,
    MAX_SYMBOLS,
};
