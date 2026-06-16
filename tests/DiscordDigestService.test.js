const fs = require('fs');
const os = require('os');
const path = require('path');
const { DiscordDigestService } = require('../src/services/DiscordDigestService');

describe('DiscordDigestService', () => {
    test('discovers users with Discord digest enabled and selected symbols', () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stock-helper-digest-'));
        const userDir = path.join(root, 'user-a', 'preferences');
        fs.mkdirSync(userDir, { recursive: true });
        fs.writeFileSync(path.join(userDir, 'settings.json'), JSON.stringify({
            notifications: {
                discordUserId: '959012636329128016',
                discordDailyDigest: true,
                discordDigestSymbols: ['2330.TW', 'NVDA', 'AAPL', 'TSM', '0050.TW', 'MSFT'],
            },
        }));

        const service = new DiscordDigestService({ userDataRoot: root });
        const targets = service.listDigestTargets();

        expect(targets).toEqual([{
            userId: 'user-a',
            discordUserId: '959012636329128016',
            symbols: ['2330.TW', 'NVDA', 'AAPL', 'TSM', '0050.TW'],
        }]);
    });

    test('sends an immediate digest to the configured Discord user', async () => {
        const sent = [];
        const service = new DiscordDigestService({
            fetchStockContexts: async (symbols) => symbols.map((symbol, index) => ({
                symbol,
                name: `Stock ${index + 1}`,
                quote: {
                    price: 100 + index,
                    change: index,
                    changePercent: index + 0.5,
                    currency: 'USD',
                },
                indicators: {
                    rsi14: 55 + index,
                    macd: 0.12,
                    macdSignal: 0.08,
                },
                news: { results: [{ title: `News ${index + 1}` }] },
            })),
            sendDiscordMessage: async (discordUserId, text) => sent.push({ discordUserId, text }),
        });

        await service.sendImmediateDigest({
            discordUserId: '959012636329128016',
            symbols: ['NVDA', 'AAPL'],
        });

        expect(sent).toHaveLength(1);
        expect(sent[0].discordUserId).toBe('959012636329128016');
        expect(sent[0].text).toContain('NVDA');
        expect(sent[0].text).toContain('AAPL');
        expect(sent[0].text).toContain('非投資建議');
    });
});
