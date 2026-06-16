const fs = require('fs');
const path = require('path');
const { normalizePreferences } = require('./UserPreferencesService');

class PlatformAccountLinkService {
    constructor(options = {}) {
        this.userDataRoot = options.userDataRoot || path.join(process.cwd(), 'data', 'users');
    }

    findDashboardUser(platform, externalUserId) {
        const needle = String(externalUserId || '').trim();
        if (!needle || !fs.existsSync(this.userDataRoot)) return '';
        const field = this.fieldForPlatform(platform);
        if (!field) return '';

        for (const entry of fs.readdirSync(this.userDataRoot, { withFileTypes: true })) {
            if (!entry.isDirectory()) continue;
            const settingsPath = path.join(this.userDataRoot, entry.name, 'preferences', 'settings.json');
            if (!fs.existsSync(settingsPath)) continue;
            try {
                const prefs = normalizePreferences(JSON.parse(fs.readFileSync(settingsPath, 'utf8')));
                if ((prefs.notifications || {})[field] === needle) return entry.name;
            } catch {
                continue;
            }
        }
        return '';
    }

    fieldForPlatform(platform) {
        const value = String(platform || '').toLowerCase();
        if (value === 'line') return 'lineUserId';
        if (value === 'discord') return 'discordUserId';
        return '';
    }
}

module.exports = { PlatformAccountLinkService };
