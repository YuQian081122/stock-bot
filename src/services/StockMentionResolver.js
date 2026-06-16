function normalizeText(value) {
    return String(value || '').trim().toLowerCase();
}

function normalizeSymbol(value) {
    return String(value || '').trim().toUpperCase().replace(/\s+/g, '');
}

function extractStockMentions(text) {
    const source = String(text || '');
    const matches = source.match(/@([^\s@,，。；;:：()（）]+)/g) || [];
    return Array.from(new Set(matches.map((item) => item.slice(1).trim()).filter(Boolean)));
}

function flattenWatchlistGroups(groups) {
    const items = [];
    for (const group of Array.isArray(groups) ? groups : []) {
        for (const item of Array.isArray(group.items) ? group.items : []) {
            items.push({
                ...item,
                groupId: group.id,
                groupName: group.name,
            });
        }
    }
    return items;
}

function resolveStockMentions(text, groups) {
    const mentions = extractStockMentions(text);
    const items = flattenWatchlistGroups(groups);
    const resolved = [];
    const seen = new Set();

    for (const mention of mentions) {
        const mentionText = normalizeText(mention);
        const mentionSymbol = normalizeSymbol(mention);
        const matched = items.find((item) => {
            const symbol = normalizeSymbol(item.yahooSymbol || item.symbol);
            const display = symbol.replace(/\.(TW|TWO)$/i, '');
            const name = normalizeText(item.name);
            return symbol === mentionSymbol ||
                display === mentionSymbol ||
                name === mentionText ||
                name.includes(mentionText);
        });
        if (!matched) continue;
        const key = normalizeSymbol(matched.yahooSymbol || matched.symbol);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        resolved.push(matched);
    }

    return resolved;
}

module.exports = {
    extractStockMentions,
    resolveStockMentions,
    flattenWatchlistGroups,
};
