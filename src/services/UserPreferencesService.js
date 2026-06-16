const fs = require('fs');
const path = require('path');

const DEFAULT_PREFERENCES = {
    language: 'zh-TW',
    marketFocus: 'both',
    homeSymbol: '',
    aiStyle: 'beginner',
    memoryDepth: 'medium',
    rememberPreferences: true,
    notifications: {
        priceAlerts: true,
        newsSummary: true,
        dailyDigest: false,
        frequency: 'important',
        discordUserId: '',
        discordDailyDigest: false,
        discordDigestSymbols: [],
        lineUserId: '',
        lineLinkedAt: '',
        lineDailyDigest: false,
        lineDigestSymbols: [],
    },
};

function cloneDefaultPreferences() {
    return JSON.parse(JSON.stringify(DEFAULT_PREFERENCES));
}

function normalizePreferences(input = {}) {
    const defaults = cloneDefaultPreferences();
    const next = {
        ...defaults,
        ...input,
        notifications: {
            ...defaults.notifications,
            ...(input.notifications || {}),
        },
    };

    if (!['zh-TW', 'en'].includes(next.language)) next.language = defaults.language;
    if (!['tw', 'us', 'both'].includes(next.marketFocus)) next.marketFocus = defaults.marketFocus;
    if (!['beginner', 'summary', 'technical'].includes(next.aiStyle)) next.aiStyle = defaults.aiStyle;
    if (!['short', 'medium', 'long'].includes(next.memoryDepth)) next.memoryDepth = defaults.memoryDepth;
    if (!['instant', 'important', 'daily', 'off'].includes(next.notifications.frequency)) {
        next.notifications.frequency = defaults.notifications.frequency;
    }

    next.homeSymbol = String(next.homeSymbol || '').trim().slice(0, 32);
    next.rememberPreferences = next.rememberPreferences !== false;
    next.notifications.priceAlerts = next.notifications.priceAlerts !== false;
    next.notifications.newsSummary = next.notifications.newsSummary !== false;
    next.notifications.dailyDigest = !!next.notifications.dailyDigest;
    const discordIdMatch = String(next.notifications.discordUserId || '').match(/\d{15,25}/);
    next.notifications.discordUserId = discordIdMatch ? discordIdMatch[0] : '';
    next.notifications.discordDailyDigest = !!next.notifications.discordDailyDigest;
    next.notifications.discordDigestSymbols = normalizeDigestSymbols(next.notifications.discordDigestSymbols);
    const lineUserId = String(next.notifications.lineUserId || '').trim();
    next.notifications.lineUserId = /^U[a-fA-F0-9]{16,64}$/.test(lineUserId) ? lineUserId : '';
    const lineLinkedAt = String(next.notifications.lineLinkedAt || '').trim();
    next.notifications.lineLinkedAt = lineLinkedAt && !Number.isNaN(Date.parse(lineLinkedAt)) ? lineLinkedAt : '';
    next.notifications.lineDailyDigest = !!next.notifications.lineDailyDigest;
    next.notifications.lineDigestSymbols = normalizeDigestSymbols(next.notifications.lineDigestSymbols);

    return next;
}

function normalizeDigestSymbol(value) {
    const raw = String(value || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!raw) return '';
    if (/^\d{4,6}[A-Z]{0,3}$/.test(raw)) return `${raw}.TW`;
    if (/^\d{4,6}[A-Z]{0,3}\.(TW|TWO)$/.test(raw)) return raw;
    return raw.replace(/[^A-Z0-9.^=-]/g, '').slice(0, 24);
}

function normalizeDigestSymbols(values) {
    const source = Array.isArray(values) ? values : [];
    const seen = new Set();
    const result = [];
    for (const item of source) {
        const symbol = normalizeDigestSymbol(item);
        if (!symbol || seen.has(symbol)) continue;
        seen.add(symbol);
        result.push(symbol);
        if (result.length >= 5) break;
    }
    return result;
}

class UserPreferencesService {
    constructor(options = {}) {
        this.filePath = options.filePath;
        if (!this.filePath) throw new Error('UserPreferencesService requires filePath');
    }

    getPreferences() {
        try {
            if (!fs.existsSync(this.filePath)) return cloneDefaultPreferences();
            const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
            return normalizePreferences(parsed);
        } catch {
            return cloneDefaultPreferences();
        }
    }

    savePreferences(input = {}) {
        const next = normalizePreferences(input);
        fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
        fs.writeFileSync(this.filePath, JSON.stringify(next, null, 2), 'utf8');
        return next;
    }
}

module.exports = {
    DEFAULT_PREFERENCES,
    UserPreferencesService,
    normalizePreferences,
    normalizeDigestSymbol,
    normalizeDigestSymbols,
};
