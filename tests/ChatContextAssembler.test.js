const { assembleWebChatTurn, assembleChatTurn } = require('../src/services/ChatContextAssembler');

jest.mock('../src/services/ChatSessionService', () => ({
    getChatSessionService: () => ({
        listMessages: jest.fn(async () => []),
    }),
}));

jest.mock('../src/services/StockContextService', () => ({
    fetchContextForSymbols: jest.fn(async () => ({ items: [], errors: [], generatedAt: '2026-01-01T00:00:00.000Z' })),
    formatStockContextBlock: jest.fn(() => ''),
}));

describe('ChatContextAssembler', () => {
    const baseProfile = {
        agentMode: 'steady',
        memoryDepth: 'medium',
        enabledCapabilities: ['technical-brief'],
        memoryPolicy: {
            includeSessionHistory: true,
            maxHistoryMessages: 8,
        },
    };

    test('assembles greeting turn with identity system and clean user message', async () => {
        const pkg = await assembleWebChatTurn({
            displayMessage: '嗨',
            stockRefs: [],
            agentProfile: baseProfile,
            sessionId: 'sess-1',
            golemId: 'golem_A',
        });

        expect(pkg.userMessage).toBe('嗨');
        expect(pkg.system).toContain('問候回覆契約');
        expect(pkg.meta.intent).toBe('greeting');
        expect(pkg.meta.maxTokens).toBe(320);
        expect(pkg.messages).toEqual([]);
    });

    test('assembles identity turn without investment hint', async () => {
        const pkg = await assembleWebChatTurn({
            displayMessage: '你是誰',
            stockRefs: [],
            agentProfile: baseProfile,
            sessionId: 'sess-1',
            golemId: 'golem_A',
        });

        expect(pkg.userMessage).toBe('你是誰');
        expect(pkg.system).toContain('身分回覆契約');
        expect(pkg.system).not.toContain('<investment-agent>');
        expect(pkg.meta.intent).toBe('identity');
    });

    test('assembles investment turn with agent hint', async () => {
        const pkg = await assembleWebChatTurn({
            displayMessage: '分析 2330.TW',
            stockRefs: [{ name: '台積電', yahooSymbol: '2330.TW' }],
            agentProfile: baseProfile,
            sessionId: 'sess-1',
            golemId: 'golem_A',
        });

        expect(pkg.userMessage).toBe('分析 2330.TW');
        expect(pkg.system).toContain('<investment-agent>');
        expect(pkg.meta.intent).toBe('investment');
    });

    test('assembles discord greeting turn with platform hint', async () => {
        const pkg = await assembleChatTurn({
            displayMessage: '嗨',
            stockRefs: [],
            agentProfile: baseProfile,
            platform: 'discord',
        });

        expect(pkg.userMessage).toBe('嗨');
        expect(pkg.system).toContain('Discord');
        expect(pkg.meta.intent).toBe('greeting');
        expect(pkg.meta.platform).toBe('discord');
    });

    test('extracts taiwan symbols for investment turns on bots', async () => {
        const pkg = await assembleChatTurn({
            displayMessage: '幫我看 2330 現在怎麼樣',
            stockRefs: [],
            agentProfile: baseProfile,
            platform: 'discord',
        });

        expect(pkg.meta.intent).toBe('investment');
        expect(pkg.meta.stockRefs).toEqual(expect.arrayContaining([
            expect.objectContaining({ yahooSymbol: '2330.TW' }),
        ]));
    });

    test('assembles discord follow-up with recent history and continuation hint', async () => {
        const recentMessages = [
            { role: 'user', content: '2330現在怎麼樣?' },
            { role: 'assistant', content: '台積電 2330 目前報價 980 元。' },
        ];
        const pkg = await assembleChatTurn({
            displayMessage: '全部的',
            stockRefs: [],
            agentProfile: baseProfile,
            platform: 'discord',
            recentMessages,
        });

        expect(pkg.meta.intent).toBe('investment');
        expect(pkg.meta.stockRefs).toEqual(expect.arrayContaining([
            expect.objectContaining({ yahooSymbol: '2330.TW' }),
        ]));
        expect(pkg.system).toContain('延續股票話題');
        expect(pkg.messages).toHaveLength(2);
    });
});
