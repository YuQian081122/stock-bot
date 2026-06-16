const {
    buildScraplingPayload,
    parseScraplingSymbolSearchOutput,
    parseScraplingOutput,
} = require('../src/services/ScraplingNewsService');

describe('ScraplingNewsService', () => {
    test('buildScraplingPayload keeps the sidecar contract compact and predictable', () => {
        const payload = buildScraplingPayload({
            symbol: '2330',
            name: '台積電',
            market: 'tw',
            query: '2330 台積電 股票 新聞',
            dateWindow: { days: 14 },
        }, { limit: 6 });

        expect(payload).toEqual({
            symbol: '2330',
            name: '台積電',
            market: 'tw',
            query: '2330 台積電 股票 新聞',
            limit: 6,
            days: 14,
        });
    });

    test('parseScraplingOutput sanitizes rows and caps the result count', () => {
        const parsed = parseScraplingOutput(JSON.stringify({
            source: 'Scrapling',
            results: [
                { title: '台積電新聞', url: 'https://example.com/a', snippet: '摘要', source: 'Scrapling · example', publishedAt: '2026-06-01T00:00:00.000Z' },
                { title: '', url: 'https://example.com/empty-title' },
                { title: '第二則', url: 'https://example.com/b', source: 'example' },
            ],
            diagnostics: { status: 'ok' },
        }), 1);

        expect(parsed).toEqual({
            source: 'Scrapling',
            status: 'ok',
            count: 1,
            results: [
                {
                    title: '台積電新聞',
                    url: 'https://example.com/a',
                    snippet: '摘要',
                    source: 'Scrapling · example',
                    publishedAt: '2026-06-01T00:00:00.000Z',
                },
            ],
            diagnostics: { status: 'ok' },
        });
    });

    test('parseScraplingOutput reports unavailable sidecar without throwing', () => {
        const parsed = parseScraplingOutput(JSON.stringify({
            source: 'Scrapling',
            status: 'unavailable',
            results: [],
            diagnostics: { error: 'Scrapling is not installed' },
        }), 5);

        expect(parsed.status).toBe('unavailable');
        expect(parsed.count).toBe(0);
        expect(parsed.results).toEqual([]);
        expect(parsed.error).toBe('Scrapling is not installed');
    });

    test('parseScraplingSymbolSearchOutput sanitizes stock candidates', () => {
        const parsed = parseScraplingSymbolSearchOutput(JSON.stringify({
            source: 'Scrapling',
            status: 'ok',
            results: [
                { symbol: '2330', yahooSymbol: '2330.TW', name: '台積電', market: 'tw', exchange: 'TWSE', url: 'https://example.com/2330' },
                { symbol: '', yahooSymbol: '', name: 'bad' },
                { symbol: 'NVDA', name: 'NVIDIA Corporation', market: 'us', url: 'https://example.com/nvda' },
            ],
            diagnostics: { query: '台積電' },
        }), 5);

        expect(parsed.status).toBe('ok');
        expect(parsed.count).toBe(2);
        expect(parsed.results).toEqual([
            expect.objectContaining({ symbol: '2330', yahooSymbol: '2330.TW', name: '台積電', market: 'tw', dataSource: 'Scrapling' }),
            expect.objectContaining({ symbol: 'NVDA', yahooSymbol: 'NVDA', name: 'NVIDIA Corporation', market: 'us', dataSource: 'Scrapling' }),
        ]);
    });
});
