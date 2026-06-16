const {
    classifyChatPromptScope,
    buildGeneralChatGuard,
    buildGreetingSystemHint,
    buildIdentitySystemHint,
} = require('../src/services/ChatPromptScopeService');

describe('ChatPromptScopeService', () => {
    test('keeps short unrelated messages out of investment scope', () => {
        const scope = classifyChatPromptScope('嗯', []);

        expect(scope).toMatchObject({
            investmentScoped: false,
            includeInvestmentHint: false,
            includeSessionHistory: false,
            intent: 'greeting',
        });
        expect(buildGeneralChatGuard(scope)).toContain('不要沿用上一輪股票');
    });

    test('does not treat random insults as stock continuation', () => {
        const scope = classifyChatPromptScope('你媽', []);

        expect(scope.investmentScoped).toBe(false);
        expect(scope.includeSessionHistory).toBe(false);
        expect(scope.lowSignal).toBe(true);
        expect(scope.intent).toBe('greeting');
    });

    test('classifies greetings without investment scope', () => {
        const scope = classifyChatPromptScope('嗨', []);
        expect(scope).toMatchObject({
            intent: 'greeting',
            investmentScoped: false,
            verbosity: 'brief',
        });
        expect(buildGreetingSystemHint()).toContain('1～2 句');
    });

    test('classifies identity questions', () => {
        const scope = classifyChatPromptScope('你是誰?', []);
        expect(scope).toMatchObject({
            intent: 'identity',
            investmentScoped: false,
            verbosity: 'brief',
        });
        expect(buildIdentitySystemHint()).toContain('Stock Helper');
    });

    test('does not trigger investment mode from stockRefs alone on greeting', () => {
        const scope = classifyChatPromptScope('嗨', [{ name: '台積電', yahooSymbol: '2330.TW' }]);
        expect(scope.investmentScoped).toBe(false);
        expect(scope.intent).toBe('greeting');
    });

    test('uses investment scope for explicit stock references or stock language', () => {
        expect(classifyChatPromptScope('分析 2330.TW', []).investmentScoped).toBe(true);
        expect(classifyChatPromptScope('這檔 RSI 怎麼看', [{ name: '台積電', yahooSymbol: '2330.TW' }])).toMatchObject({
            investmentScoped: true,
            includeInvestmentHint: true,
            includeSessionHistory: true,
        });
    });

    test('allows explicit continuation to use session history without forcing investment mode', () => {
        const scope = classifyChatPromptScope('繼續剛剛那個', []);

        expect(scope.investmentScoped).toBe(false);
        expect(scope.includeInvestmentHint).toBe(false);
        expect(scope.includeSessionHistory).toBe(true);
        expect(scope.intent).toBe('continuation');
    });

    test('detects detailed verbosity from user wording', () => {
        const scope = classifyChatPromptScope('請詳細分析 2330', []);
        expect(scope.verbosity).toBe('detailed');
    });

    test('inherits investment thread from recent bot history on follow-up', () => {
        const recentMessages = [
            { role: 'user', content: '2330現在怎麼樣?' },
            { role: 'assistant', content: '台積電 2330 目前報價...' },
        ];
        const scope = classifyChatPromptScope('跟我說詳細資訊', [], { recentMessages });

        expect(scope).toMatchObject({
            intent: 'investment',
            investmentScoped: true,
            inheritsInvestmentThread: true,
            includeSessionHistory: true,
            verbosity: 'detailed',
        });
    });

    test('treats 全部的 as investment continuation when recent thread mentions stock', () => {
        const recentMessages = [
            { role: 'user', content: '2330現在怎麼樣?' },
            { role: 'assistant', content: '台積電 2330 報價與技術面摘要' },
        ];
        const scope = classifyChatPromptScope('全部的', [], { recentMessages });

        expect(scope.intent).toBe('investment');
        expect(scope.investmentScoped).toBe(true);
        expect(scope.intent).not.toBe('greeting');
    });

    test('flags explicit dashboard link requests', () => {
        const scope = classifyChatPromptScope('控制台網址是什麼', []);
        expect(scope.asksForDashboardLink).toBe(true);
    });
});
