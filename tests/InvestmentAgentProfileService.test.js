const {
    buildAgentSystemHint,
    classifyInvestmentQuestion,
    normalizeAgentProfile,
} = require('../src/services/InvestmentAgentProfileService');

describe('InvestmentAgentProfileService', () => {
    test('builds readable Traditional Chinese investment policy prompt', () => {
        const profile = normalizeAgentProfile({ agentMode: 'steady', memoryDepth: 'medium' });
        const prompt = buildAgentSystemHint(profile, {
            stockRefs: [{ name: '台積電', yahooSymbol: '2330.TW' }],
            firewallHits: 1,
        });

        expect(prompt).toContain('你是 Stock Helper 的投資資料助理');
        expect(prompt).toContain('不得保證獲利');
        expect(prompt).toContain('台積電 2330.TW');
        expect(prompt).toContain('已略過 1 段受保護資訊');
        expect(prompt).not.toMatch(/[�]/);
    });

    test('classifies investment and unrelated questions', () => {
        expect(classifyInvestmentQuestion('最近哪支股票值得投資')).toMatchObject({
            inScope: true,
            intent: 'investment-research',
        });
        expect(classifyInvestmentQuestion('可以吃午餐嗎')).toMatchObject({
            inScope: false,
            intent: 'out-of-scope',
        });
    });
});
