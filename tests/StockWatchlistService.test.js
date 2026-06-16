const fs = require('fs');
const os = require('os');
const path = require('path');
const { StockWatchlistService } = require('../src/services/StockWatchlistService');

describe('StockWatchlistService', () => {
    let tempDir;
    let service;

    beforeEach(async () => {
        tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'golem-watchlist-'));
        service = new StockWatchlistService({ dbPath: path.join(tempDir, 'watchlist.sqlite') });
        await service.init();
    });

    test('creates empty Taiwan and US auto groups without default stocks', async () => {
        const groups = await service.list();
        expect(groups.map((group) => group.name)).toEqual(['台股', '美股']);
        expect(groups.flatMap((group) => group.items)).toHaveLength(0);
    });

    test('routes items to market groups and deduplicates within each group', async () => {
        let groups = await service.addItem({
            symbol: '2330',
            yahooSymbol: '2330.TW',
            name: '台積電',
            market: 'tw',
        });
        groups = await service.addItem({
            symbol: 'NVDA',
            yahooSymbol: 'NVDA',
            name: 'NVIDIA',
            market: 'us',
        });
        groups = await service.addItem({
            symbol: '2330',
            yahooSymbol: '2330.TW',
            name: '台積電',
            market: 'tw',
        });

        const taiwan = groups.find((group) => group.name === '台股');
        const us = groups.find((group) => group.name === '美股');
        expect(taiwan.items.map((item) => item.yahooSymbol)).toEqual(['2330.TW']);
        expect(us.items.map((item) => item.yahooSymbol)).toEqual(['NVDA']);
    });

    test('migrates manual groups into market groups', async () => {
        await service.sql.run(
            'INSERT INTO watchlist_groups (name, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?)',
            ['舊分區', 9, new Date().toISOString(), new Date().toISOString()]
        );
        const manual = await service.sql.get('SELECT id FROM watchlist_groups WHERE name = ?', ['舊分區']);
        await service.insertItemDirect({
            groupId: manual.id,
            symbol: 'AAPL',
            yahooSymbol: 'AAPL',
            name: 'Apple',
            market: 'us',
            sortOrder: 0,
        });

        await service.ensureDefaultData();
        const groups = await service.list();
        expect(groups.map((group) => group.name)).toEqual(['台股', '美股']);
        expect(groups.find((group) => group.name === '美股').items.map((item) => item.yahooSymbol)).toContain('AAPL');
    });

    test('removes old seeded defaults and rebalances misplaced market items', async () => {
        const taiwan = (await service.list()).find((group) => group.name === '台股');
        await service.insertItemDirect({
            groupId: taiwan.id,
            symbol: 'NVDA',
            yahooSymbol: 'NVDA',
            name: 'NVDA',
            market: 'us',
            sortOrder: 0,
        });
        await service.insertItemDirect({
            groupId: taiwan.id,
            symbol: 'META',
            yahooSymbol: 'META',
            name: 'Meta',
            market: 'us',
            sortOrder: 1,
        });

        await service.ensureDefaultData();
        const groups = await service.list();
        expect(groups.flatMap((group) => group.items).map((item) => item.yahooSymbol)).not.toContain('NVDA');
        expect(groups.find((group) => group.name === '美股').items.map((item) => item.yahooSymbol)).toContain('META');
        expect(groups.find((group) => group.name === '台股').items.map((item) => item.yahooSymbol)).not.toContain('META');
    });
});
