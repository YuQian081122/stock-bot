const stockRoutes = require('../web-dashboard/routes/api.stocks');

describe('stock route symbol fallback helpers', () => {
    test('adds Taiwan TW/TWO fallback candidates', () => {
        expect(stockRoutes._test.getYahooSymbolCandidates('5350')).toEqual(['5350.TW', '5350.TWO']);
        expect(stockRoutes._test.getYahooSymbolCandidates('5350.TW')).toEqual(['5350.TW', '5350.TWO']);
        expect(stockRoutes._test.getYahooSymbolCandidates('5350.TWO')).toEqual(['5350.TWO', '5350.TW']);
    });

    test('keeps US symbols unchanged', () => {
        expect(stockRoutes._test.getYahooSymbolCandidates('META')).toEqual(['META']);
    });

    test('builds unconfirmed Taiwan candidates without treating them as validated results', () => {
        const candidates = stockRoutes._test.buildSymbolCandidates('5350');
        expect(candidates.map((item) => item.yahooSymbol)).toEqual(['5350.TW', '5350.TWO']);
        expect(candidates.every((item) => item.status === 'unconfirmed')).toBe(true);
        expect(candidates.every((item) => item.dataSource === 'Unconfirmed Taiwan candidate')).toBe(true);
    });
});
