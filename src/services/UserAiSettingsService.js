const fs = require('fs');
const path = require('path');
const { getProviderCatalog, normalizeAiProvider, maskKey } = require('./AiApiProviderService');

const DEFAULT_SETTINGS = {
    backend: 'ai-api',
    aiApiProvider: 'gemini',
    aiApiModel: 'gemini-2.5-flash',
    apiKeys: {},
    updatedAt: null,
};

function ensureDir(filePath) {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function readJson(filePath, fallback) {
    try {
        if (!fs.existsSync(filePath)) return fallback;
        return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
        return fallback;
    }
}

function clean(value) {
    return String(value || '').trim();
}

function mergeSettings(raw = {}) {
    const provider = normalizeAiProvider(raw.aiApiProvider || raw.provider || DEFAULT_SETTINGS.aiApiProvider);
    const catalogItem = getProviderCatalog().find((item) => item.id === provider);
    return {
        ...DEFAULT_SETTINGS,
        ...raw,
        backend: 'ai-api',
        aiApiProvider: provider,
        aiApiModel: clean(raw.aiApiModel || raw.model) || catalogItem?.defaultModel || DEFAULT_SETTINGS.aiApiModel,
        apiKeys: raw.apiKeys && typeof raw.apiKeys === 'object' ? raw.apiKeys : {},
        updatedAt: raw.updatedAt || null,
    };
}

class UserAiSettingsService {
    constructor(options = {}) {
        this.filePath = options.filePath;
        if (!this.filePath) throw new Error('filePath is required');
    }

    getSettings() {
        return mergeSettings(readJson(this.filePath, DEFAULT_SETTINGS));
    }

    getPublicSettings() {
        const settings = this.getSettings();
        const currentKey = clean(settings.apiKeys[settings.aiApiProvider] || '');
        return {
            backend: settings.backend,
            golemBackend: settings.backend,
            aiApiProvider: settings.aiApiProvider,
            aiApiModel: settings.aiApiModel,
            apiKeyConfigured: !!currentKey,
            apiKeyMasked: maskKey(currentKey),
            localFallback: {
                enabled: true,
                label: '主機本地模型備援',
                description: 'API 無法使用時，系統會自動改用主機設定的本地模型。',
            },
            updatedAt: settings.updatedAt,
        };
    }

    saveSettings(patch = {}) {
        const current = this.getSettings();
        const next = mergeSettings({
            ...current,
            backend: 'ai-api',
            aiApiProvider: patch.aiApiProvider !== undefined ? patch.aiApiProvider : current.aiApiProvider,
            aiApiModel: patch.aiApiModel !== undefined ? patch.aiApiModel : current.aiApiModel,
            updatedAt: new Date().toISOString(),
        });

        const apiKeys = { ...current.apiKeys };
        const incomingProvider = normalizeAiProvider(patch.aiApiProvider || next.aiApiProvider);
        const keyedInputs = {
            gemini: patch.geminiApiKeys,
            openai: patch.openaiApiKey,
            deepseek: patch.deepseekApiKey,
            claude: patch.anthropicApiKey,
        };
        if (patch.apiKey !== undefined && clean(patch.apiKey)) apiKeys[incomingProvider] = clean(patch.apiKey);
        for (const [provider, key] of Object.entries(keyedInputs)) {
            if (key !== undefined && clean(key)) apiKeys[provider] = clean(key).split(',')[0].trim();
        }
        next.apiKeys = apiKeys;

        ensureDir(this.filePath);
        fs.writeFileSync(this.filePath, JSON.stringify(next, null, 2), 'utf8');
        return next;
    }

    toBrainConfig(envVars = process.env) {
        const settings = this.getSettings();
        const userApiKey = clean(settings.apiKeys[settings.aiApiProvider] || '');
        if (userApiKey) {
            return {
                backend: 'ai-api',
                provider: settings.aiApiProvider,
                model: settings.aiApiModel,
                apiKey: userApiKey,
                source: 'user',
                localFallbackEnabled: true,
            };
        }

        return {
            backend: 'ai-api',
            provider: 'gemini',
            model: clean(envVars.GEMINI_API_MODEL) || 'gemini-2.5-flash',
            apiKey: '',
            source: 'site-pool',
            localFallbackEnabled: true,
        };
    }
}

module.exports = {
    UserAiSettingsService,
};
