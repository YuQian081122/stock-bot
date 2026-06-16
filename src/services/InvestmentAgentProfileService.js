const fs = require('fs');
const path = require('path');

const DEFAULT_FILE_PATH = path.resolve(process.cwd(), 'data', 'dashboard', 'investment-agent-profile.json');

const AGENT_MODES = {
    steady: {
        id: 'steady',
        label: '穩健助理',
        description: '適合新手與一般投資者，優先解釋趨勢、風險與資料來源。',
        defaultCapabilities: ['news-summary', 'technical-brief', 'risk-alert', 'stock-compare'],
    },
    research: {
        id: 'research',
        label: '研究分析',
        description: '適合想深入比較股票、新聞、技術指標與公開資訊的人。',
        defaultCapabilities: ['news-summary', 'technical-brief', 'financial-brief', 'risk-alert', 'stock-compare'],
    },
    trading: {
        id: 'trading',
        label: '短線觀察',
        description: '適合快速觀察價格、成交量、新聞與短期波動。',
        defaultCapabilities: ['technical-brief', 'risk-alert', 'stock-compare'],
    },
};

const MEMORY_DEPTHS = {
    short: {
        id: 'short',
        label: '短',
        description: '只保留目前聊天室重點，不主動長期保存投資偏好。',
        policy: {
            includeSessionHistory: true,
            includeLongTermMemory: false,
            saveUserPreferences: false,
            maxHistoryMessages: 8,
        },
    },
    medium: {
        id: 'medium',
        label: '中（推薦）',
        description: '保存常看股票、投資偏好與重要觀察，適合成果展預設。',
        policy: {
            includeSessionHistory: true,
            includeLongTermMemory: true,
            saveUserPreferences: true,
            maxHistoryMessages: 18,
        },
    },
    long: {
        id: 'long',
        label: '長',
        description: '跨聊天室保存更完整的投資習慣、分析方式與長期摘要。',
        policy: {
            includeSessionHistory: true,
            includeLongTermMemory: true,
            saveUserPreferences: true,
            maxHistoryMessages: 36,
        },
    },
};

const CAPABILITIES = {
    'news-summary': {
        id: 'news-summary',
        label: '新聞摘要',
        description: '整理股票新聞與公開資訊，降低切換網站的時間。',
    },
    'technical-brief': {
        id: 'technical-brief',
        label: '技術指標解讀',
        description: '用白話解釋 K 線、均線、RSI、MACD 與成交量。',
    },
    'financial-brief': {
        id: 'financial-brief',
        label: '財報重點',
        description: '整理營收、EPS、成長與風險重點。',
    },
    'risk-alert': {
        id: 'risk-alert',
        label: '風險提醒',
        description: '提醒資料不足、波動過大或來源不一致。',
    },
    'stock-compare': {
        id: 'stock-compare',
        label: '股票比較',
        description: '比較 watchlist 中多檔股票的趨勢與條件。',
    },
};

const FIREWALL_PRESETS = {
    conservative: {
        id: 'conservative',
        label: '保守保護',
        description: '保護個資、API Key、密碼與敏感金額。',
        rules: [
            { pattern: 'api key', matchMode: 'contains' },
            { pattern: 'apikey', matchMode: 'contains' },
            { pattern: 'password', matchMode: 'contains' },
            { pattern: '密碼', matchMode: 'contains' },
            { pattern: '身分證', matchMode: 'contains' },
            { pattern: '信用卡', matchMode: 'contains' },
            { pattern: 'token', matchMode: 'contains' },
        ],
    },
    balanced: {
        id: 'balanced',
        label: '標準保護',
        description: '保護帳密與 API Key，允許一般投資筆記。',
        rules: [
            { pattern: 'api key', matchMode: 'contains' },
            { pattern: 'password', matchMode: 'contains' },
            { pattern: '密碼', matchMode: 'contains' },
            { pattern: 'token', matchMode: 'contains' },
        ],
    },
    off: {
        id: 'off',
        label: '僅手動規則',
        description: '只使用你自行建立的防火牆規則。',
        rules: [],
    },
};

const DEFAULT_PROFILE = {
    agentMode: 'steady',
    memoryDepth: 'medium',
    memoryFirewallPreset: 'conservative',
    enabledCapabilities: AGENT_MODES.steady.defaultCapabilities,
};

function ensureDir(filePath) {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function safeReadJson(filePath) {
    try {
        if (!fs.existsSync(filePath)) return null;
        return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (_) {
        return null;
    }
}

function uniqueKnownCapabilities(values, fallback) {
    const fallbackList = Array.isArray(fallback) ? fallback : DEFAULT_PROFILE.enabledCapabilities;
    const source = Array.isArray(values) ? values : fallbackList;
    const seen = new Set();
    const result = [];
    for (const item of source) {
        const id = String(item || '').trim();
        if (!CAPABILITIES[id] || seen.has(id)) continue;
        seen.add(id);
        result.push(id);
    }
    return result.length ? result : fallbackList.filter((id) => CAPABILITIES[id]);
}

function normalizeAgentProfile(input = {}) {
    const requestedMode = String(input.agentMode || DEFAULT_PROFILE.agentMode).trim();
    const agentMode = AGENT_MODES[requestedMode] ? requestedMode : DEFAULT_PROFILE.agentMode;
    const requestedMemoryDepth = String(input.memoryDepth || DEFAULT_PROFILE.memoryDepth).trim();
    const memoryDepth = MEMORY_DEPTHS[requestedMemoryDepth] ? requestedMemoryDepth : DEFAULT_PROFILE.memoryDepth;
    const requestedPreset = String(input.memoryFirewallPreset || DEFAULT_PROFILE.memoryFirewallPreset).trim();
    const memoryFirewallPreset = FIREWALL_PRESETS[requestedPreset] ? requestedPreset : DEFAULT_PROFILE.memoryFirewallPreset;
    const mode = AGENT_MODES[agentMode];
    const depth = MEMORY_DEPTHS[memoryDepth];
    const preset = FIREWALL_PRESETS[memoryFirewallPreset];
    const enabledCapabilities = uniqueKnownCapabilities(input.enabledCapabilities, mode.defaultCapabilities);

    return {
        agentMode,
        memoryDepth,
        memoryFirewallPreset,
        enabledCapabilities,
        memoryPolicy: { ...depth.policy },
        statusSummary: {
            agentModeLabel: mode.label,
            memoryDepthLabel: depth.label,
            dataProtectionLabel: preset.label,
            enabledCapabilityLabels: enabledCapabilities.map((id) => CAPABILITIES[id].label),
        },
        updatedAt: input.updatedAt || new Date().toISOString(),
    };
}

function buildAgentSystemHint(profile, context = {}) {
    const normalized = normalizeAgentProfile(profile);
    const mode = AGENT_MODES[normalized.agentMode];
    const depth = MEMORY_DEPTHS[normalized.memoryDepth];
    const capabilities = normalized.enabledCapabilities.map((id) => CAPABILITIES[id]?.label).filter(Boolean);
    const stockRefs = Array.isArray(context.stockRefs) ? context.stockRefs : [];
    const stockLine = stockRefs.length
        ? `本次引用股票：${stockRefs.map((item) => `${item.name || item.symbol || item.yahooSymbol} ${item.yahooSymbol || item.symbol || ''}`.trim()).join('、')}`
        : '本次沒有明確引用股票。';
    const firewallHits = Number(context.firewallHits || 0);
    const firewallLine = firewallHits > 0 ? `已略過 ${firewallHits} 段受保護資訊。` : '資料保護正常。';

    return [
        '<investment-agent>',
        '你是 Stock Helper 的投資資料助理，只協助整理股票、ETF、市場新聞、技術指標、風險與使用者關注清單。',
        `目前模式：${mode.label}`,
        `模式目標：${mode.description}`,
        `記憶深度：${depth.label}。${depth.description}`,
        `可用能力：${capabilities.join('、') || '基本問答'}`,
        stockLine,
        firewallLine,
        '投資邊界：你可以提出值得進一步研究的候選股票，但不得保證獲利、不得給精準買賣點、不得把回覆包裝成個人化財務建議。',
        '資料規則：回答必須引用可見資料，例如價格變化、K 線趨勢、成交量、SMA、RSI、MACD、新聞摘要或資料時間；資料不足時必須明確說「資料不足」，不得編造。',
        '回答規則：若已提供股票報價或指標資料，直接引用並回答，不得只列出可選項目讓使用者再選。',
        '透明規則：推薦或比較股票時要列出每檔的理由與風險，不顯示不可解釋的神秘分數，也不要埋藏未說明的策略因子。',
        '互動規則：使用者打招呼、確認你是否在線、詢問為什麼沒有回覆、詢問如何使用本系統時，這些屬於系統使用問題，請正常簡短回答，並引導到可分析的股票或市場問題。',
        '拒答規則：如果問題與投資、股市、ETF、金融資料、關注清單或本系統使用無關，請禮貌拒答，並引導使用者改問投資資料相關問題。',
        buildInvestmentOutputContract(context.verbosity || 'standard'),
        '語言規則：預設用繁體中文；若使用者切換英文介面或明確要求英文，才使用英文。',
        '</investment-agent>',
    ].join('\n');
}

function buildInvestmentOutputContract(verbosity = 'standard') {
    if (verbosity === 'detailed') {
        return '回答格式：簡短結論 → 依據資料（含資料時間/指標/新聞）→ 風險或限制 → 下一步可觀察項目。';
    }
    return '回答格式：精簡結論 + 2～3 點依據 + 1 點風險，避免冗長四段式展開。';
}

function classifyInvestmentQuestion(message) {
    const text = String(message || '').toLowerCase();
    const investmentKeywords = [
        '股票', '台股', '美股', 'etf', '股價', '投資', '買', '賣', '值得', '推薦',
        'k線', 'k 線', '成交量', '均線', 'sma', 'rsi', 'macd', '新聞', '財報',
        'watchlist', '關注清單', '2330', '0050', 'nvda', 'aapl', '.tw', '.two',
        'stock', 'market', 'quote', 'price', 'volume', 'portfolio',
    ];
    const outOfScopeKeywords = [
        '午餐', '晚餐', '早餐', '天氣', '作業', '遊戲', '電影', '戀愛', '旅遊',
        'lunch', 'dinner', 'weather', 'movie', 'game',
    ];
    const hasInvestmentSignal = investmentKeywords.some((keyword) => text.includes(keyword));
    if (hasInvestmentSignal) {
        return { inScope: true, intent: /值得|推薦|投資|買|賣|candidate|recommend/.test(text) ? 'investment-research' : 'market-question' };
    }
    if (outOfScopeKeywords.some((keyword) => text.includes(keyword))) {
        return { inScope: false, intent: 'out-of-scope' };
    }
    return { inScope: true, intent: 'general-system-question' };
}

class InvestmentAgentProfileService {
    constructor(options = {}) {
        this.filePath = options.filePath || DEFAULT_FILE_PATH;
    }

    getProfile() {
        const raw = safeReadJson(this.filePath);
        return normalizeAgentProfile(raw || DEFAULT_PROFILE);
    }

    saveProfile(input = {}) {
        ensureDir(this.filePath);
        const profile = normalizeAgentProfile({
            ...this.getProfile(),
            ...input,
            updatedAt: new Date().toISOString(),
        });
        fs.writeFileSync(this.filePath, JSON.stringify(profile, null, 2), 'utf8');
        return profile;
    }

    getCatalog() {
        return {
            agentModes: Object.values(AGENT_MODES),
            memoryDepths: Object.values(MEMORY_DEPTHS).map((item) => ({
                id: item.id,
                label: item.label,
                description: item.description,
            })),
            capabilities: Object.values(CAPABILITIES),
            memoryFirewallPresets: Object.values(FIREWALL_PRESETS).map((item) => ({
                id: item.id,
                label: item.label,
                description: item.description,
            })),
        };
    }
}

let singleton = null;

function getInvestmentAgentProfileService(options = {}) {
    if (options.filePath) return new InvestmentAgentProfileService(options);
    if (!singleton) singleton = new InvestmentAgentProfileService();
    return singleton;
}

module.exports = {
    InvestmentAgentProfileService,
    getInvestmentAgentProfileService,
    normalizeAgentProfile,
    buildAgentSystemHint,
    buildInvestmentOutputContract,
    classifyInvestmentQuestion,
    AGENT_MODES,
    MEMORY_DEPTHS,
    CAPABILITIES,
    FIREWALL_PRESETS,
    DEFAULT_FILE_PATH,
};
