const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { UserPreferencesService } = require('./UserPreferencesService');

const DEFAULT_BINDING_ROOT = path.join(process.cwd(), 'data', 'line-bindings');
const DEFAULT_USER_DATA_ROOT = path.join(process.cwd(), 'data', 'users');
const CODE_TTL_MS = 30 * 60 * 1000;

function normalizeCode(value) {
    const raw = String(value || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (/^[A-Z0-9]{6}$/.test(raw)) return `LINE-${raw}`;
    if (/^LINE-[A-Z0-9]{6}$/.test(raw)) return raw;
    return '';
}

function parseLineBindingText(text) {
    const match = String(text || '').trim().match(/^(?:bind|line)\s+(LINE-)?([A-Z0-9]{6})$/i);
    if (!match) return '';
    return `LINE-${match[2].toUpperCase()}`;
}

class LineBindingService {
    constructor(options = {}) {
        this.bindingRoot = options.bindingRoot || DEFAULT_BINDING_ROOT;
        this.userDataRoot = options.userDataRoot || DEFAULT_USER_DATA_ROOT;
        this.now = options.now || (() => new Date());
        this.randomBytes = options.randomBytes || crypto.randomBytes;
    }

    createBinding(dashboardUserId) {
        const userId = String(dashboardUserId || '').trim();
        if (!userId) throw new Error('Missing dashboard user ID');
        fs.mkdirSync(this.bindingRoot, { recursive: true });
        this.invalidateUserBindings(userId);

        const code = this.createCode();
        const now = this.now();
        const record = {
            code,
            dashboardUserId: userId,
            createdAt: now.toISOString(),
            expiresAt: new Date(now.getTime() + CODE_TTL_MS).toISOString(),
            usedAt: null,
        };
        fs.writeFileSync(this.recordPath(code), JSON.stringify(record, null, 2), 'utf8');
        return record;
    }

    createCode() {
        for (let attempt = 0; attempt < 20; attempt += 1) {
            const raw = this.randomBytes(4).toString('hex').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6).padEnd(6, '0');
            const code = `LINE-${raw}`;
            if (!fs.existsSync(this.recordPath(code))) return code;
        }
        throw new Error('Failed to create unique LINE binding code');
    }

    invalidateUserBindings(dashboardUserId) {
        if (!fs.existsSync(this.bindingRoot)) return;
        for (const file of fs.readdirSync(this.bindingRoot)) {
            if (!file.endsWith('.json')) continue;
            const fullPath = path.join(this.bindingRoot, file);
            try {
                const record = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
                if (record.dashboardUserId === dashboardUserId && !record.usedAt) {
                    record.usedAt = this.now().toISOString();
                    record.invalidatedAt = record.usedAt;
                    fs.writeFileSync(fullPath, JSON.stringify(record, null, 2), 'utf8');
                }
            } catch {
                continue;
            }
        }
    }

    resolveCode(inputCode) {
        const code = normalizeCode(inputCode);
        if (!code) return null;
        const fullPath = this.recordPath(code);
        if (!fs.existsSync(fullPath)) return null;
        try {
            const record = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
            if (record.usedAt) return null;
            if (Date.parse(record.expiresAt) <= this.now().getTime()) return null;
            return record;
        } catch {
            return null;
        }
    }

    bindLineUser(inputCode, lineUserId) {
        const cleanLineUserId = String(lineUserId || '').trim();
        if (!/^U[a-fA-F0-9]{16,64}$/.test(cleanLineUserId)) return { success: false, error: 'invalid_line_user_id' };
        const record = this.resolveCode(inputCode);
        if (!record) return { success: false, error: 'invalid_or_expired_code' };

        const preferencesPath = path.join(this.userDataRoot, record.dashboardUserId, 'preferences', 'settings.json');
        const service = new UserPreferencesService({ filePath: preferencesPath });
        const prefs = service.getPreferences();
        prefs.notifications.lineUserId = cleanLineUserId;
        prefs.notifications.lineLinkedAt = this.now().toISOString();
        service.savePreferences(prefs);

        record.usedAt = this.now().toISOString();
        record.lineUserId = cleanLineUserId;
        fs.writeFileSync(this.recordPath(record.code), JSON.stringify(record, null, 2), 'utf8');
        return { success: true, dashboardUserId: record.dashboardUserId };
    }

    recordPath(code) {
        return path.join(this.bindingRoot, `${normalizeCode(code)}.json`);
    }
}

module.exports = {
    LineBindingService,
    parseLineBindingText,
    normalizeCode,
    CODE_TTL_MS,
};
