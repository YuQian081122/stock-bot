const fs = require('fs');
const path = require('path');

const MARKET_GROUPS = [
    { key: 'tw', name: '台股', sortOrder: 0 },
    { key: 'us', name: '美股', sortOrder: 1 },
];
const LEGACY_SEED_SYMBOLS = new Set(['2330.TW', '0050.TW', '2454.TW', 'AAPL', 'NVDA', 'TSM']);
const DEFAULT_DB_PATH = path.join(process.cwd(), 'data', 'stocks', 'watchlist.sqlite');

let sqlite3Instance = null;

function getSqlite3() {
    if (sqlite3Instance) return sqlite3Instance;
    sqlite3Instance = require('sqlite3').verbose();
    return sqlite3Instance;
}

function clean(value) {
    return String(value || '').trim();
}

function normalizeSymbol(input) {
    const raw = clean(input).toUpperCase().replace(/\s+/g, '');
    if (!raw) return '';
    if (/^\d{4,6}[A-Z]{0,3}$/.test(raw)) return `${raw}.TW`;
    return raw.replace(/[^A-Z0-9.^=-]/g, '').slice(0, 24);
}

function inferMarket(symbol) {
    const value = clean(symbol);
    return /\.(TW|TWO)$/i.test(value) || /^\d{4,6}[A-Z]{0,3}$/i.test(value) || value.toLowerCase() === 'tw' ? 'tw' : 'us';
}

function nowIso() {
    return new Date().toISOString();
}

function promisifyDb(db) {
    return {
        run(sql, params = []) {
            return new Promise((resolve, reject) => {
                db.run(sql, params, function onRun(error) {
                    if (error) reject(error);
                    else resolve(this);
                });
            });
        },
        all(sql, params = []) {
            return new Promise((resolve, reject) => {
                db.all(sql, params, (error, rows) => {
                    if (error) reject(error);
                    else resolve(rows || []);
                });
            });
        },
        get(sql, params = []) {
            return new Promise((resolve, reject) => {
                db.get(sql, params, (error, row) => {
                    if (error) reject(error);
                    else resolve(row || null);
                });
            });
        },
    };
}

class StockWatchlistService {
    constructor(options = {}) {
        this.dbPath = options.dbPath || DEFAULT_DB_PATH;
        this.db = null;
        this.sql = null;
        this.readyPromise = null;
    }

    async init() {
        if (this.readyPromise) return this.readyPromise;
        this.readyPromise = (async () => {
            fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
            const sqlite3 = getSqlite3();
            this.db = new sqlite3.Database(this.dbPath);
            this.sql = promisifyDb(this.db);
            await this.sql.run('PRAGMA journal_mode = WAL;');
            await this.sql.run('PRAGMA synchronous = NORMAL;');
            await this.sql.run(`
                CREATE TABLE IF NOT EXISTS watchlist_groups (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
            `);
            await this.sql.run(`
                CREATE TABLE IF NOT EXISTS watchlist_items (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    group_id INTEGER NOT NULL,
                    symbol TEXT NOT NULL,
                    yahoo_symbol TEXT NOT NULL,
                    name TEXT NOT NULL,
                    market TEXT NOT NULL,
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    UNIQUE(group_id, yahoo_symbol),
                    FOREIGN KEY(group_id) REFERENCES watchlist_groups(id) ON DELETE CASCADE
                );
            `);
            await this.ensureDefaultData();
        })();
        return this.readyPromise;
    }

    async ensureDefaultData() {
        const timestamp = nowIso();
        for (const group of MARKET_GROUPS) {
            const existing = await this.sql.get('SELECT id FROM watchlist_groups WHERE name = ?', [group.name]);
            if (existing) {
                await this.sql.run(
                    'UPDATE watchlist_groups SET sort_order = ?, updated_at = ? WHERE id = ?',
                    [group.sortOrder, timestamp, existing.id]
                );
            } else {
                await this.sql.run(
                    'INSERT INTO watchlist_groups (name, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?)',
                    [group.name, group.sortOrder, timestamp, timestamp]
                );
            }
        }
        await this.normalizeAutoGroups();
        await this.removeLegacySeedItems();
        await this.rebalanceMarketItems();
    }

    async getGroupByMarket(marketOrSymbol) {
        const market = inferMarket(marketOrSymbol);
        const target = market === 'tw' ? MARKET_GROUPS[0] : MARKET_GROUPS[1];
        const group = await this.sql.get('SELECT id FROM watchlist_groups WHERE name = ?', [target.name]);
        if (!group) throw new Error(`缺少${target.name}分區`);
        return group;
    }

    async normalizeAutoGroups() {
        const autoNames = new Set(MARKET_GROUPS.map((group) => group.name));
        const groups = await this.sql.all('SELECT * FROM watchlist_groups ORDER BY sort_order ASC, id ASC');
        const manualGroups = groups.filter((group) => !autoNames.has(group.name));
        for (const group of manualGroups) {
            const items = await this.sql.all('SELECT * FROM watchlist_items WHERE group_id = ? ORDER BY sort_order ASC, id ASC', [group.id]);
            for (const item of items) {
                const market = inferMarket(item.market || item.yahoo_symbol);
                const targetGroup = await this.getGroupByMarket(market);
                await this.insertItemDirect({
                    groupId: targetGroup.id,
                    symbol: item.symbol,
                    yahooSymbol: item.yahoo_symbol,
                    name: item.name,
                    market,
                    sortOrder: item.sort_order,
                });
            }
            await this.sql.run('DELETE FROM watchlist_items WHERE group_id = ?', [group.id]);
            await this.sql.run('DELETE FROM watchlist_groups WHERE id = ?', [group.id]);
        }
    }

    async removeLegacySeedItems() {
        const items = await this.sql.all('SELECT * FROM watchlist_items');
        for (const item of items) {
            if (!LEGACY_SEED_SYMBOLS.has(item.yahoo_symbol)) continue;
            const name = clean(item.name).toUpperCase();
            const symbol = clean(item.symbol).toUpperCase();
            if (name === item.yahoo_symbol.toUpperCase() || name === symbol) {
                await this.sql.run('DELETE FROM watchlist_items WHERE id = ?', [item.id]);
            }
        }
    }

    async rebalanceMarketItems() {
        const groups = await this.sql.all('SELECT * FROM watchlist_groups');
        const groupById = new Map(groups.map((group) => [group.id, group]));
        const items = await this.sql.all('SELECT * FROM watchlist_items ORDER BY sort_order ASC, id ASC');
        for (const item of items) {
            const market = inferMarket(item.yahoo_symbol || item.market);
            const targetGroup = await this.getGroupByMarket(market);
            const currentGroup = groupById.get(item.group_id);
            if (currentGroup?.id === targetGroup.id) continue;
            await this.insertItemDirect({
                groupId: targetGroup.id,
                symbol: item.symbol,
                yahooSymbol: item.yahoo_symbol,
                name: item.name,
                market,
                sortOrder: item.sort_order,
            });
            await this.sql.run('DELETE FROM watchlist_items WHERE id = ?', [item.id]);
        }
    }

    async insertItemDirect(item) {
        const timestamp = nowIso();
        await this.sql.run(`
            INSERT INTO watchlist_items (group_id, symbol, yahoo_symbol, name, market, sort_order, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(group_id, yahoo_symbol) DO UPDATE SET
                name = excluded.name,
                market = excluded.market,
                updated_at = excluded.updated_at
        `, [
            item.groupId,
            item.symbol,
            item.yahooSymbol,
            item.name,
            item.market,
            item.sortOrder,
            timestamp,
            timestamp,
        ]);
    }

    async list() {
        await this.init();
        const groups = await this.sql.all('SELECT * FROM watchlist_groups ORDER BY sort_order ASC, id ASC');
        const items = await this.sql.all('SELECT * FROM watchlist_items ORDER BY sort_order ASC, id ASC');
        return groups.map((group) => ({
            id: group.id,
            name: group.name,
            sortOrder: group.sort_order,
            createdAt: group.created_at,
            updatedAt: group.updated_at,
            items: items
                .filter((item) => item.group_id === group.id)
                .map((item) => ({
                    id: item.id,
                    groupId: item.group_id,
                    symbol: item.symbol,
                    yahooSymbol: item.yahoo_symbol,
                    name: item.name,
                    market: item.market,
                    sortOrder: item.sort_order,
                    createdAt: item.created_at,
                    updatedAt: item.updated_at,
                })),
        }));
    }

    async createGroup() {
        await this.init();
        return this.list();
    }

    async updateGroup() {
        await this.init();
        return this.list();
    }

    async deleteGroup() {
        await this.init();
        return this.list();
    }

    async addItem(item = {}) {
        await this.init();
        const yahooSymbol = normalizeSymbol(item.yahooSymbol || item.symbol);
        if (!yahooSymbol) throw new Error('Missing stock symbol');
        const market = inferMarket(item.market || yahooSymbol);
        const group = await this.getGroupByMarket(market);
        const symbol = clean(item.symbol || yahooSymbol.replace(/\.(TW|TWO)$/i, '')) || yahooSymbol;
        const name = clean(item.name) || yahooSymbol;
        const max = await this.sql.get('SELECT COALESCE(MAX(sort_order), -1) AS maxOrder FROM watchlist_items WHERE group_id = ?', [group.id]);
        const sortOrder = item.sortOrder !== undefined ? Number(item.sortOrder) : Number(max?.maxOrder || -1) + 1;
        await this.insertItemDirect({
            groupId: group.id,
            symbol,
            yahooSymbol,
            name,
            market,
            sortOrder: Number.isFinite(sortOrder) ? sortOrder : 0,
        });
        return this.list();
    }

    async updateItem(id, patch = {}) {
        await this.init();
        const itemId = Number(id);
        const current = await this.sql.get('SELECT * FROM watchlist_items WHERE id = ?', [itemId]);
        if (!current) throw new Error('Watchlist item not found');
        const yahooSymbol = patch.yahooSymbol !== undefined || patch.symbol !== undefined
            ? normalizeSymbol(patch.yahooSymbol || patch.symbol)
            : current.yahoo_symbol;
        const market = inferMarket(patch.market || yahooSymbol);
        const targetGroup = await this.getGroupByMarket(market);
        const symbol = patch.symbol !== undefined ? clean(patch.symbol) : current.symbol;
        const name = patch.name !== undefined ? clean(patch.name) || current.name : current.name;
        const sortOrder = patch.sortOrder !== undefined ? Number(patch.sortOrder) : current.sort_order;
        await this.sql.run(`
            UPDATE watchlist_items
            SET group_id = ?, symbol = ?, yahoo_symbol = ?, name = ?, market = ?, sort_order = ?, updated_at = ?
            WHERE id = ?
        `, [
            targetGroup.id,
            symbol || yahooSymbol.replace(/\.(TW|TWO)$/i, ''),
            yahooSymbol,
            name,
            market,
            Number.isFinite(sortOrder) ? sortOrder : current.sort_order,
            nowIso(),
            itemId,
        ]);
        return this.list();
    }

    async deleteItem(id) {
        await this.init();
        await this.sql.run('DELETE FROM watchlist_items WHERE id = ?', [Number(id)]);
        return this.list();
    }

    async importItems(items = []) {
        await this.init();
        for (const raw of Array.isArray(items) ? items : []) {
            const symbol = typeof raw === 'string' ? raw : raw.yahooSymbol || raw.symbol;
            if (!symbol) continue;
            await this.addItem({
                symbol,
                yahooSymbol: symbol,
                name: typeof raw === 'string' ? symbol : raw.name || symbol,
                market: typeof raw === 'string' ? inferMarket(symbol) : raw.market || inferMarket(symbol),
            });
        }
        return this.list();
    }
}

let defaultService = null;

function getStockWatchlistService(options = {}) {
    if (options.dbPath) return new StockWatchlistService(options);
    if (!defaultService) defaultService = new StockWatchlistService();
    return defaultService;
}

module.exports = {
    StockWatchlistService,
    getStockWatchlistService,
    normalizeSymbol,
    inferMarket,
    DEFAULT_DB_PATH,
    MARKET_GROUPS,
    LEGACY_SEED_SYMBOLS,
};
