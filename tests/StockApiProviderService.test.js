const fs = require('fs');
const os = require('os');
const path = require('path');
const {
    StockApiProviderService,
    maskApiKey,
    normalizeProviderQuote,
    normalizeProviderHistory,
} = require('../src/services/StockApiProviderService');

describe('StockApiProviderService', () => {
    test('masks api keys before returning provider records', () => {
        expect(maskApiKey('abcd1234efgh')).toBe('abcd••••efgh');
        expect(maskApiKey('short')).toBe('••••');
        expect(maskApiKey('')).toBe('');
    });

    test('normalizes quote and history payloads to the dashboard shape', () => {
        const quote = normalizeProviderQuote('alphavantage', 'NVDA', {
            'Global Quote': {
                '01. symbol': 'NVDA',
                '05. price': '123.45',
                '08. previous close': '120',
                '09. change': '3.45',
                '10. change percent': '2.875%',
            },
        });
        expect(quote).toMatchObject({
            yahooSymbol: 'NVDA',
            price: 123.45,
            previousClose: 120,
            change: 3.45,
            changePercent: 2.875,
            dataSource: 'Alpha Vantage',
        });

        const history = normalizeProviderHistory('twelvedata', 'AAPL', {
            values: [
                { datetime: '2026-06-01', open: '10', high: '12', low: '9', close: '11', volume: '1000' },
            ],
        });
        expect(history.points).toHaveLength(1);
        expect(history.points[0]).toMatchObject({ open: 10, high: 12, low: 9, close: 11, volume: 1000 });
    });

    test('persists provider records and returns masked api keys', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'golem-provider-'));
        const service = new StockApiProviderService({ dbPath: path.join(dir, 'providers.sqlite') });

        const created = await service.saveProvider({
            provider: 'alphavantage',
            apiKey: 'demo1234567890',
            testSymbol: 'NVDA',
            enabled: true,
        });

        expect(created.provider).toBe('alphavantage');
        expect(created.apiKey).toBeUndefined();
        expect(created.apiKeyMasked).toBe('demo••••7890');

        const list = await service.listProviders();
        expect(list).toHaveLength(1);
        expect(list[0]).toMatchObject({ provider: 'alphavantage', enabled: true, apiKeyMasked: 'demo••••7890' });
    });

    test('testProvider reports localized failure without throwing raw upstream errors', async () => {
        const service = new StockApiProviderService({
            fetchImpl: async () => ({
                ok: false,
                status: 401,
                text: async () => JSON.stringify({ error: 'invalid key' }),
            }),
        });

        const result = await service.testProvider({
            provider: 'finnhub',
            apiKey: 'bad-key',
            testSymbol: 'NVDA',
        });

        expect(result.success).toBe(false);
        expect(result.status).toBe('error');
        expect(result.message).toMatch(/API Key|供應商|失敗/);
    });
});
