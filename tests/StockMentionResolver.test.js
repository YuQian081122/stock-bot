const {
    extractStockMentions,
    resolveStockMentions,
} = require('../src/services/StockMentionResolver');

describe('StockMentionResolver', () => {
    const groups = [
        {
            id: 1,
            name: '半導體',
            items: [
                { id: 1, name: '台積電', symbol: '2330', yahooSymbol: '2330.TW', market: 'tw' },
                { id: 2, name: 'NVIDIA', symbol: 'NVDA', yahooSymbol: 'NVDA', market: 'us' },
            ],
        },
    ];

    test('extracts unique stock mentions', () => {
        expect(extractStockMentions('請分析 @台積電 和 @NVDA，還有 @台積電')).toEqual(['台積電', 'NVDA']);
    });

    test('resolves by name and symbol', () => {
        const resolved = resolveStockMentions('比較 @台積電 跟 @NVDA', groups);
        expect(resolved.map((item) => item.yahooSymbol)).toEqual(['2330.TW', 'NVDA']);
    });
});
