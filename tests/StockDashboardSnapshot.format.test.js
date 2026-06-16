const test = require('node:test');
const assert = require('node:assert/strict');
const { formatStockSnapshotForHuman } = require('../src/services/StockDashboardSnapshot');

const sampleSnapshot = {
    dataStatus: 'live-market-data',
    selectedRange: '3M',
    selected: {
        symbol: 'ALL',
        yahooSymbol: 'ALL',
        name: 'The Allstate Corporation',
        market: 'us',
        currency: 'USD',
        price: 221.63,
        previousClose: 219.57,
        dayHigh: 221.94,
        dayLow: 218.29,
        fiftyTwoWeekHigh: 227.62,
        fiftyTwoWeekLow: 188.08,
        change: 2.06,
        changePercent: 0.938,
        volume: 1018463,
        lastUpdatedAt: '2026-06-12T20:00:02.000Z',
    },
    indicators: {
        sma5: 219.35,
        sma20: 215.34,
        rsi14: 55.26,
        macd: 1.37,
        macdSignal: 0.27,
        macdHistogram: 1.1,
        stochasticK: 80.82,
        stochasticD: 82.58,
        volatility: 23.28,
        maxDrawdown: -8.23,
        volumeRatio: 0.6,
        distanceToSma20Percent: 2.92,
    },
    breadth: { advancers: 4, decliners: 2, averageMove: 0.42, count: 6 },
    watchlist: [
        { yahooSymbol: 'NVDA', name: 'NVIDIA', changePercent: 2.1 },
        { yahooSymbol: '2330.TW', name: '台積電', changePercent: -0.8 },
    ],
    news: {
        results: [
            { title: '安盛保險公布最新財報展望', publishedAt: '2026-06-12T08:00:00.000Z' },
        ],
    },
};

test('formatStockSnapshotForHuman returns readable zh-TW summary without JSON', () => {
    const text = formatStockSnapshotForHuman(sampleSnapshot);
    assert.match(text, /股市看板摘要/);
    assert.match(text, /ALL/);
    assert.match(text, /安盛|The Allstate/);
    assert.match(text, /RSI/);
    assert.match(text, /近期新聞/);
    assert.doesNotMatch(text, /"selectedRange"/);
    assert.doesNotMatch(text, /dashboard-stock-analysis/);
});

test('formatStockSnapshotForHuman handles missing snapshot', () => {
    const text = formatStockSnapshotForHuman(null);
    assert.match(text, /沒有可用的看板資料/);
});
