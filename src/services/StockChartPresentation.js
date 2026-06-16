function inferMarket(symbolOrMarket) {
    const value = String(symbolOrMarket || '').trim().toLowerCase();
    if (value === 'tw' || /\.(tw|two)$/i.test(value) || /^\d{4,6}[a-z]{0,3}$/i.test(value)) return 'tw';
    return 'us';
}

function getStockMoveColors(symbolOrMarket) {
    const market = inferMarket(symbolOrMarket);
    if (market === 'tw') {
        return {
            up: '#ef4444',
            down: '#22c55e',
            neutral: '#94a3b8',
            market,
        };
    }
    return {
        up: '#22c55e',
        down: '#ef4444',
        neutral: '#94a3b8',
        market,
    };
}

function getMoveColor(symbolOrMarket, open, close) {
    const colors = getStockMoveColors(symbolOrMarket);
    const openValue = Number(open);
    const closeValue = Number(close);
    if (!Number.isFinite(openValue) || !Number.isFinite(closeValue) || openValue === closeValue) {
        return colors.neutral;
    }
    return closeValue > openValue ? colors.up : colors.down;
}

function getChartAnimationKey(symbolOrMarket, mode, points = []) {
    const safeSymbol = String(symbolOrMarket || '').trim().toUpperCase() || 'UNKNOWN';
    const safeMode = String(mode || 'candles').trim().toLowerCase();
    const list = Array.isArray(points) ? points : [];
    const first = list[0] || {};
    const last = list[list.length - 1] || {};
    const signature = [
        list.length,
        first.time || '',
        last.time || '',
        Number(last.open || 0).toFixed(4),
        Number(last.high || 0).toFixed(4),
        Number(last.low || 0).toFixed(4),
        Number(last.close || 0).toFixed(4),
        Number(last.volume || 0).toFixed(0),
    ].join(':');
    return `${safeSymbol}:${safeMode}:${signature}`;
}

module.exports = {
    inferMarket,
    getStockMoveColors,
    getMoveColor,
    getChartAnimationKey,
};
