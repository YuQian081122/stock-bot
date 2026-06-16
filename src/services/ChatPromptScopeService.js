const GREETING_RE = /^(嗨+|哈囉+|你好+|您好+|在嗎|在不在|早安|午安|晚安|good\s*(morning|evening|night)|hello+|hi+)[!.?。！？\s]*$/i;
const IDENTITY_RE = /(你是誰|你是什麼|你是哪位|你是哪個|自我介紹|介紹一下你自己|who\s+are\s+you|what\s+are\s+you)/i;
const DASHBOARD_LINK_RE = /(網址|網站|控制台|dashboard|哪裡看|怎麼用|怎麼進|線上版|公網)/i;
const INVESTMENT_RE = /(股票|股價|台股|美股|個股|大盤|行情|投資|交易|買進|賣出|持有|加碼|減碼|停損|停利|分析|技術|籌碼|財報|營收|殖利率|股利|etf|k\s*線|均線|sma|rsi|macd|volume|price|quote|market|stock|portfolio|watchlist|nvda|aapl|tsm|meta|msft|2330|0050|006208|\.tw|\.two)/i;
const EXPLICIT_CONTINUATION_RE = /(繼續|延續|剛剛|上一個|上一檔|這檔|那檔|它|他|這個|那個|same|continue|previous|above|that one)/i;
const IMPLICIT_FOLLOWUP_RE = /(詳細|完整|全部|都要|繼續說|多一點|展開|告訴我更多|跟我說|給我|再說)/i;
const LOW_SIGNAL_RE = /^(嗯+|恩+|喔+|哦+|好+|蛤+|蛤\?|嗨+|hi+|hello+|你媽|幹|靠|test|測試|[?.。！！？!]+)$/i;
const AT_STOCK_RE = /@[\w.-]+/;
const DETAILED_VERBOSITY_RE = /(詳細|完整|為什麼|依據|理由|說清楚|展開|深入|分析看看|幫我判斷|講清楚|給依據)/i;

const { getPublicDashboardUrl } = require('./PublicDashboardLink');

function normalizeMessage(value) {
    return String(value || '').replace(/\s+/g, ' ').trim();
}

function hasStockRefs(stockRefs) {
    return Array.isArray(stockRefs) && stockRefs.length > 0;
}

function messageReferencesStock(text, stockRefs = []) {
    if (AT_STOCK_RE.test(text)) return true;
    if (!hasStockRefs(stockRefs)) return false;
    const lowered = text.toLowerCase();
    return stockRefs.some((item) => {
        const candidates = [item.name, item.symbol, item.yahooSymbol]
            .filter(Boolean)
            .map((value) => String(value).toLowerCase());
        return candidates.some((candidate) => lowered.includes(candidate) || lowered.includes(`@${candidate}`));
    });
}

function resolveVerbosity(text, intent) {
    if (DETAILED_VERBOSITY_RE.test(text)) return 'detailed';
    if (intent === 'greeting' || intent === 'identity') return 'brief';
    if (intent === 'investment') return 'standard';
    return 'brief';
}

function recentMessagesHaveInvestmentContext(recentMessages = []) {
    if (!Array.isArray(recentMessages) || !recentMessages.length) return false;
    return recentMessages.some((item) => {
        const content = String(item && item.content ? item.content : '');
        return INVESTMENT_RE.test(content) || /\b\d{4}\b/.test(content);
    });
}

function classifyChatPromptScope(message, stockRefs = [], options = {}) {
    const text = normalizeMessage(message);
    const recentMessages = Array.isArray(options.recentMessages) ? options.recentMessages : [];
    const withStockRefs = hasStockRefs(stockRefs);
    const hasInvestmentSignal = INVESTMENT_RE.test(text);
    const asksToContinue = EXPLICIT_CONTINUATION_RE.test(text) || IMPLICIT_FOLLOWUP_RE.test(text);
    const recentHasInvestment = recentMessagesHaveInvestmentContext(recentMessages);
    const isGreeting = GREETING_RE.test(text);
    const isIdentity = IDENTITY_RE.test(text);
    const asksForDashboardLink = DASHBOARD_LINK_RE.test(text);
    const lowSignal = text.length <= 8 || LOW_SIGNAL_RE.test(text);
    const referencesStock = messageReferencesStock(text, stockRefs);
    let investmentScoped = (referencesStock || hasInvestmentSignal) && !(lowSignal && !asksToContinue);
    const inheritsInvestmentThread = asksToContinue && recentHasInvestment && !hasInvestmentSignal && !referencesStock;

    if (inheritsInvestmentThread) {
        investmentScoped = true;
    }

    let intent = 'general';
    if (investmentScoped) intent = 'investment';
    else if (asksToContinue) intent = 'continuation';
    else if (isIdentity) intent = 'identity';
    else if (isGreeting || (lowSignal && !asksToContinue && !recentHasInvestment)) intent = 'greeting';

    const verbosity = resolveVerbosity(text, intent);
    const includeSessionHistory = (investmentScoped || asksToContinue || recentHasInvestment)
        && intent !== 'greeting'
        && intent !== 'identity';

    return {
        text,
        hasStockRefs: withStockRefs,
        referencesStock,
        hasInvestmentSignal,
        asksToContinue,
        recentHasInvestment,
        inheritsInvestmentThread,
        lowSignal,
        isGreeting,
        isIdentity,
        asksForDashboardLink,
        investmentScoped,
        includeInvestmentHint: investmentScoped,
        includeSessionHistory,
        intent,
        verbosity,
    };
}

function buildInvestmentContinuationHint() {
    return [
        '【延續股票話題】',
        '使用者要接續上一輪同一檔或同一主題的投資討論。',
        '請直接整合對話歷史中提到的標的與資料回答，禁止再列「請選擇要哪種資訊」或只給選單。',
        '若使用者要「全部」或「詳細」，就依可見資料一次整理報價、技術面與風險重點。',
    ].join('\n');
}

function buildGeneralChatGuard(scope) {
    const lowSignalRule = scope?.lowSignal
        ? '使用者這次輸入很短、模糊或不像有效投資問題；請簡短回應或請對方補充需求。'
        : '請依使用者本次訊息正常回應。';

    return [
        '【一般聊天範圍】',
        '本次訊息沒有明確引用股票，也沒有明確股票/ETF/市場分析語意。',
        '不要沿用上一輪股票、上一個引用標的、watchlist、K 線、新聞或市場模板。',
        '除非使用者明確說要延續上一檔股票，否則不要分析任何股票。',
        lowSignalRule,
    ].join('\n');
}

function buildGreetingSystemHint() {
    return [
        '【問候回覆契約】',
        '使用者只是在打招呼或確認你在線。',
        '用繁體中文 1～2 句簡短回應，可自稱 Stock Helper。',
        '不要輸出股市看板、四段式投資報告、技術分析或市場概況。',
    ].join('\n');
}

function buildIdentitySystemHint() {
    const publicUrl = getPublicDashboardUrl();
    const urlLine = publicUrl
        ? `若合適，可順帶一句線上控制台網址：${publicUrl}（勿在一般對話每則都重複）。`
        : '';
    return [
        '【身分回覆契約】',
        '使用者想確認你是誰。',
        '用繁體中文 2～4 句介紹你是 Stock Helper 投資智慧助理，能協助股票/ETF 資料整理與風險說明。',
        '不得自稱通義千問、Qwen、ChatGPT、Gemini、Claude 或任何模型官方身分。',
        urlLine,
    ].filter(Boolean).join('\n');
}

function buildDashboardLinkSystemHint() {
    const publicUrl = getPublicDashboardUrl();
    if (!publicUrl) return '';
    return [
        '【控制台網址】',
        `使用者想取得線上控制台；在回覆中附上：${publicUrl}`,
    ].join('\n');
}

function buildVerbosityContract(verbosity) {
    if (verbosity === 'detailed') {
        return '【回覆長度】使用者要求較完整說明；可分段，但必須列出可見依據，仍禁止保證獲利。';
    }
    if (verbosity === 'standard') {
        return '【回覆長度】精簡結構：結論 + 2～3 點依據 + 1 點風險，總長約 6～10 行。';
    }
    return '【回覆長度】1～3 句，直接回答，不主動展開看板或長篇分析。';
}

function resolveMaxTokens(intent, verbosity) {
    if (intent === 'greeting' || intent === 'identity') return 320;
    if (verbosity === 'detailed') return 1024;
    if (intent === 'investment') return 512;
    if (intent === 'continuation') return 512;
    return 256;
}

module.exports = {
    classifyChatPromptScope,
    recentMessagesHaveInvestmentContext,
    buildGeneralChatGuard,
    buildGreetingSystemHint,
    buildIdentitySystemHint,
    buildDashboardLinkSystemHint,
    buildInvestmentContinuationHint,
    buildVerbosityContract,
    resolveMaxTokens,
};
