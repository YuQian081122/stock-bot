const {
    getStockMoveColors,
    getMoveColor,
    getChartAnimationKey,
} = require('../src/services/StockChartPresentation');

describe('StockChartPresentation', () => {
    test('uses Taiwan market colors where up is red and down is green', () => {
        const colors = getStockMoveColors('2330.TW');
        expect(colors.up).toBe('#ef4444');
        expect(colors.down).toBe('#22c55e');
        expect(getMoveColor('tw', 100, 101)).toBe(colors.up);
        expect(getMoveColor('tw', 101, 100)).toBe(colors.down);
    });

    test('uses US market colors where up is green and down is red', () => {
        const colors = getStockMoveColors('NVDA');
        expect(colors.up).toBe('#22c55e');
        expect(colors.down).toBe('#ef4444');
        expect(getMoveColor('us', 100, 101)).toBe(colors.up);
        expect(getMoveColor('us', 101, 100)).toBe(colors.down);
    });

    test('builds a different chart animation key when symbol, mode, or data changes', () => {
        const data = [
            { time: '2026-06-01T00:00:00.000Z', open: 10, high: 12, low: 9, close: 11, volume: 1000 },
            { time: '2026-06-02T00:00:00.000Z', open: 11, high: 13, low: 10, close: 12, volume: 1200 },
        ];
        const base = getChartAnimationKey('2330.TW', 'candles', data);
        expect(getChartAnimationKey('NVDA', 'candles', data)).not.toBe(base);
        expect(getChartAnimationKey('2330.TW', 'line', data)).not.toBe(base);
        expect(getChartAnimationKey('2330.TW', 'candles', data.slice(0, 1))).not.toBe(base);
    });
});
