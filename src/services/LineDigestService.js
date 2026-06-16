const fs = require('fs');
const path = require('path');
const { DiscordDigestService, formatDigestMessage, MAX_SYMBOLS } = require('./DiscordDigestService');
const { normalizePreferences } = require('./UserPreferencesService');

class LineDigestService extends DiscordDigestService {
    constructor(options = {}) {
        super(options);
        this.sendLineMessage = options.sendLineMessage || null;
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
                    if (!notifications.lineUserId || !notifications.lineDailyDigest) return null;
                    if (!Array.isArray(notifications.lineDigestSymbols) || notifications.lineDigestSymbols.length === 0) return null;
                    return {
                        userId: entry.name,
                        lineUserId: notifications.lineUserId,
                        symbols: notifications.lineDigestSymbols.slice(0, MAX_SYMBOLS),
                    };
                } catch {
                    return null;
                }
            })
            .filter(Boolean);
    }

    async sendImmediateDigest({ lineUserId, symbols, generatedAt } = {}) {
        if (!lineUserId) throw new Error('Missing LINE user ID');
        const selected = Array.from(new Set((symbols || []).filter(Boolean))).slice(0, MAX_SYMBOLS);
        if (!selected.length) throw new Error('Please select at least one stock');
        if (typeof this.sendLineMessage !== 'function') throw new Error('LINE sender is not available');
        const items = await this.fetchStockContexts(selected);
        const text = formatDigestMessage(items, { generatedAt });
        await this.sendLineMessage(lineUserId, text);
        return { sent: true, count: selected.length };
    }
}

module.exports = { LineDigestService };
