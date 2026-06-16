const { getChatSessionService } = require('./ChatSessionService');
const {
    classifyChatPromptScope,
    buildGeneralChatGuard,
    buildGreetingSystemHint,
    buildIdentitySystemHint,
    buildDashboardLinkSystemHint,
    buildInvestmentContinuationHint,
    buildVerbosityContract,
    resolveMaxTokens,
} = require('./ChatPromptScopeService');
const {
    buildAgentSystemHint,
} = require('./InvestmentAgentProfileService');
const {
    fetchContextForSymbols,
    formatStockContextBlock,
} = require('./StockContextService');

function mapSessionMessages(messages = []) {
    return messages
        .filter((item) => item && !item.isThinking && (item.role === 'user' || item.role === 'assistant'))
        .map((item) => ({
            role: item.role === 'assistant' ? 'assistant' : 'user',
            content: String(item.content || '').slice(0, 1200),
        }));
}

function buildPlatformSystemHint(platform) {
    if (platform === 'discord') {
        return '【平台】使用者透過 Discord 與 Stock Helper 對話；預設繁體中文、簡短自然。';
    }
    if (platform === 'line') {
        return '【平台】使用者透過 LINE 與 Stock Helper 對話；預設繁體中文、簡短自然。';
    }
    if (platform === 'telegram') {
        return '【平台】使用者透過 Telegram 與 Stock Helper 對話；預設繁體中文、簡短自然。';
    }
    return '';
}

function extractStockRefsFromMessage(message) {
    const text = String(message || '');
    const refs = [];
    const seen = new Set();
    for (const match of text.matchAll(/\b(\d{4})(?:\.(?:TW|TWO))?\b/gi)) {
        const yahooSymbol = `${match[1]}.TW`;
        if (seen.has(yahooSymbol)) continue;
        seen.add(yahooSymbol);
        refs.push({
            symbol: match[1],
            yahooSymbol,
            name: match[1],
            market: 'tw',
        });
    }
    return refs.slice(0, 5);
}

function extractStockRefsFromRecentMessages(recentMessages = []) {
    const refs = [];
    const seen = new Set();
    for (const item of recentMessages) {
        const extracted = extractStockRefsFromMessage(item && item.content ? item.content : '');
        for (const ref of extracted) {
            const key = ref.yahooSymbol || ref.symbol;
            if (!key || seen.has(key)) continue;
            seen.add(key);
            refs.push(ref);
        }
    }
    return refs.slice(0, 5);
}

async function assembleChatTurn(input = {}) {
    const displayMessage = String(input.displayMessage || '').trim();
    const platform = String(input.platform || 'web').toLowerCase();
    let stockRefs = Array.isArray(input.stockRefs) ? input.stockRefs : [];
    const agentProfile = input.agentProfile || {};
    const locale = input.locale === 'en' ? 'en' : 'zh-TW';
    const capabilityHints = Array.isArray(input.capabilityHints) ? input.capabilityHints : [];
    const recentMessages = Array.isArray(input.recentMessages) ? input.recentMessages : [];

    const promptScope = input.promptScope || classifyChatPromptScope(displayMessage, stockRefs, { recentMessages });
    if (!stockRefs.length && promptScope.investmentScoped) {
        stockRefs = extractStockRefsFromMessage(displayMessage);
    }
    if (!stockRefs.length && promptScope.inheritsInvestmentThread) {
        stockRefs = extractStockRefsFromRecentMessages(recentMessages);
    }

    const systemParts = [];
    const platformHint = buildPlatformSystemHint(platform);
    if (platformHint) systemParts.push(platformHint);

    if (promptScope.intent === 'greeting') {
        systemParts.push(buildGreetingSystemHint());
    } else if (promptScope.intent === 'identity') {
        systemParts.push(buildIdentitySystemHint());
    } else if (promptScope.investmentScoped) {
        systemParts.push(buildAgentSystemHint(agentProfile, {
            stockRefs,
            firewallHits: Number(input.firewallHits || 0),
            verbosity: promptScope.verbosity,
        }));
        if (promptScope.inheritsInvestmentThread) {
            systemParts.push(buildInvestmentContinuationHint());
        }
    } else {
        systemParts.push(buildGeneralChatGuard(promptScope));
    }

    systemParts.push(buildVerbosityContract(promptScope.verbosity));

    if (promptScope.asksForDashboardLink) {
        const dashboardHint = buildDashboardLinkSystemHint();
        if (dashboardHint) systemParts.push(dashboardHint);
    }

    if (capabilityHints.length) {
        systemParts.push(`本次可用能力：${capabilityHints.join('、')}`);
    }

    let stockContextBlock = '';
    if (promptScope.investmentScoped && stockRefs.length) {
        const symbols = stockRefs.map((item) => item.yahooSymbol || item.symbol).filter(Boolean);
        const context = await fetchContextForSymbols(symbols);
        stockContextBlock = formatStockContextBlock(context.items, {
            locale,
            generatedAt: context.generatedAt,
        });
        if (context.errors.length) {
            systemParts.push(`部分股票資料讀取失敗：${context.errors.map((item) => item.symbol).join('、')}`);
        }
    }

    let messages = [];
    const maxHistory = Number(agentProfile.memoryPolicy?.maxHistoryMessages) || 12;
    if (recentMessages.length && promptScope.includeSessionHistory) {
        messages = recentMessages.slice(-maxHistory);
    } else if (promptScope.includeSessionHistory && input.sessionId && agentProfile.memoryPolicy?.includeSessionHistory !== false) {
        const chatSessions = getChatSessionService();
        const history = await chatSessions.listMessages(input.sessionId, {
            limit: 200,
            golemId: input.golemId,
        });
        messages = mapSessionMessages(history).slice(-maxHistory);
    }

    const userBlocks = [displayMessage];
    if (stockContextBlock) {
        userBlocks.push('', stockContextBlock);
    }

    return {
        system: systemParts.filter(Boolean).join('\n\n'),
        messages,
        userMessage: userBlocks.filter(Boolean).join('\n'),
        meta: {
            intent: promptScope.intent,
            verbosity: promptScope.verbosity,
            investmentScoped: promptScope.investmentScoped,
            includeSessionHistory: promptScope.includeSessionHistory,
            maxTokens: resolveMaxTokens(promptScope.intent, promptScope.verbosity),
            stockRefs,
            platform,
        },
    };
}

async function assembleWebChatTurn(input = {}) {
    return assembleChatTurn({ ...input, platform: input.platform || 'web' });
}

module.exports = {
    assembleChatTurn,
    assembleWebChatTurn,
    mapSessionMessages,
    extractStockRefsFromMessage,
    buildPlatformSystemHint,
};
