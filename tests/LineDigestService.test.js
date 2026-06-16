const fs = require('fs');
const os = require('os');
const path = require('path');
const { LineDigestService } = require('../src/services/LineDigestService');

function writePrefs(root, userId, notifications) {
    const file = path.join(root, userId, 'preferences', 'settings.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ notifications }, null, 2));
}

describe('LineDigestService', () => {
    test('discovers users with LINE digest enabled and selected symbols', () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'line-digest-'));
        writePrefs(root, 'alice', {
            lineUserId: 'U1234567890abcdef1234567890abcdef',
            lineDailyDigest: true,
            lineDigestSymbols: ['2330.TW', 'NVDA'],
        });
        writePrefs(root, 'bob', {
            lineUserId: 'U2234567890abcdef1234567890abcdef',
            lineDailyDigest: false,
            lineDigestSymbols: ['AAPL'],
        });

        const service = new LineDigestService({ userDataRoot: root });
        expect(service.listDigestTargets()).toEqual([
            {
                userId: 'alice',
                lineUserId: 'U1234567890abcdef1234567890abcdef',
                symbols: ['2330.TW', 'NVDA'],
            },
        ]);
    });

    test('sends an immediate digest to the configured LINE user', async () => {
        const sent = [];
        const service = new LineDigestService({
            fetchStockContexts: async () => [{
                symbol: 'NVDA',
                yahooSymbol: 'NVDA',
                name: 'NVIDIA',
                quote: { yahooSymbol: 'NVDA', name: 'NVIDIA', price: 100, changePercent: 1.25, currency: 'USD' },
                indicators: { rsi14: 50, macd: 1.2 },
                news: { results: [{ title: 'NVIDIA news' }] },
            }],
            sendLineMessage: async (lineUserId, text) => sent.push({ lineUserId, text }),
        });

        const result = await service.sendImmediateDigest({
            lineUserId: 'U1234567890abcdef1234567890abcdef',
            symbols: ['NVDA'],
            generatedAt: '2026-06-15T04:00:00.000Z',
        });

        expect(result).toEqual({ sent: true, count: 1 });
        expect(sent[0].lineUserId).toBe('U1234567890abcdef1234567890abcdef');
        expect(sent[0].text).toContain('NVDA');
    });
});
