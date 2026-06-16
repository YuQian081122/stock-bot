const fs = require('fs');
const os = require('os');
const path = require('path');
const { UserPreferencesService, normalizePreferences } = require('../src/services/UserPreferencesService');

describe('UserPreferencesService', () => {
    test('normalizes invalid preference values to safe defaults', () => {
        const prefs = normalizePreferences({
            language: 'jp',
            marketFocus: 'crypto',
            aiStyle: 'verbose',
            memoryDepth: 'forever',
            notifications: { frequency: 'always' },
        });

        expect(prefs.language).toBe('zh-TW');
        expect(prefs.marketFocus).toBe('both');
        expect(prefs.aiStyle).toBe('beginner');
        expect(prefs.memoryDepth).toBe('medium');
        expect(prefs.notifications.frequency).toBe('important');
    });

    test('saves and reloads preferences from disk', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stock-helper-prefs-'));
        const service = new UserPreferencesService({ filePath: path.join(dir, 'settings.json') });

        service.savePreferences({
            language: 'en',
            marketFocus: 'us',
            aiStyle: 'technical',
            memoryDepth: 'long',
            notifications: { dailyDigest: true, frequency: 'daily' },
        });

        const loaded = service.getPreferences();
        expect(loaded.language).toBe('en');
        expect(loaded.marketFocus).toBe('us');
        expect(loaded.aiStyle).toBe('technical');
        expect(loaded.memoryDepth).toBe('long');
        expect(loaded.notifications.dailyDigest).toBe(true);
        expect(loaded.notifications.frequency).toBe('daily');
    });

    test('normalizes Discord alert settings to one user id and at most five stock symbols', () => {
        const prefs = normalizePreferences({
            notifications: {
                discordUserId: '  abc-123 959012636329128016 extra ',
                discordDailyDigest: true,
                discordDigestSymbols: ['2330.tw', 'NVDA', 'AAPL', 'TSM', '0050.TW', 'MSFT', 'NVDA', ''],
            },
        });

        expect(prefs.notifications.discordUserId).toBe('959012636329128016');
        expect(prefs.notifications.discordDailyDigest).toBe(true);
        expect(prefs.notifications.discordDigestSymbols).toEqual(['2330.TW', 'NVDA', 'AAPL', 'TSM', '0050.TW']);
    });

    test('normalizes LINE alert settings to one user id and at most five stock symbols', () => {
        const prefs = normalizePreferences({
            notifications: {
                lineUserId: ' U1234567890abcdef1234567890abcdef ',
                lineLinkedAt: '2026-06-15T12:00:00.000Z',
                lineDailyDigest: true,
                lineDigestSymbols: ['2330.tw', 'NVDA', 'AAPL', 'TSM', '0050.TW', 'MSFT', 'NVDA', ''],
            },
        });

        expect(prefs.notifications.lineUserId).toBe('U1234567890abcdef1234567890abcdef');
        expect(prefs.notifications.lineLinkedAt).toBe('2026-06-15T12:00:00.000Z');
        expect(prefs.notifications.lineDailyDigest).toBe(true);
        expect(prefs.notifications.lineDigestSymbols).toEqual(['2330.TW', 'NVDA', 'AAPL', 'TSM', '0050.TW']);
    });
});
