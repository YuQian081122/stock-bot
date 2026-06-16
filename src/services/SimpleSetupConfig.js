function clean(value) {
    return String(value || '').trim();
}

function trimTrailingSlash(value) {
    return clean(value).replace(/\/+$/, '');
}

function isConfigured(value) {
    return clean(value).length > 0;
}

function normalizeBackend(value) {
    const backend = clean(value).toLowerCase();
    if (backend === 'ai-api') return 'ai-api';
    if (backend === 'gemini-api') return 'gemini-api';
    if (backend === 'ollama' || backend === 'lmstudio' || backend === 'gemini' || backend === 'perplexity') return backend;
    return 'ai-api';
}

function normalizeAiProvider(value) {
    const provider = clean(value).toLowerCase();
    if (provider === 'gemini' || provider === 'openai' || provider === 'deepseek' || provider === 'claude') return provider;
    return 'gemini';
}

function buildSimpleSetupResponse(envVars = {}) {
    const publicUrl = trimTrailingSlash(envVars.PUBLIC_BASE_URL);
    return {
        ai: {
            backend: normalizeBackend(envVars.GOLEM_BACKEND),
            apiProvider: normalizeAiProvider(envVars.AI_API_PROVIDER),
            apiModel: clean(envVars.AI_API_MODEL) || clean(envVars.GEMINI_API_MODEL) || 'gemini-2.5-flash',
            geminiApiKeyConfigured: isConfigured(envVars.GEMINI_API_KEYS),
            openaiApiKeyConfigured: isConfigured(envVars.OPENAI_API_KEY),
            deepseekApiKeyConfigured: isConfigured(envVars.DEEPSEEK_API_KEY),
            claudeApiKeyConfigured: isConfigured(envVars.ANTHROPIC_API_KEY),
            geminiModel: clean(envVars.GEMINI_API_MODEL) || 'gemini-2.5-flash',
        },
        stocks: {
            quoteSource: 'Yahoo Finance',
            cacheTtlSeconds: 45,
            autoRefreshSeconds: 60,
        },
        scraping: {
            enabled: true,
            provider: 'Scrapling',
            purpose: ['news', 'symbol-search'],
        },
        messaging: {
            discordConfigured: isConfigured(envVars.DISCORD_TOKEN),
            discordAdminConfigured: isConfigured(envVars.DISCORD_ADMIN_ID),
            lineConfigured: isConfigured(envVars.LINE_CHANNEL_ACCESS_TOKEN) && isConfigured(envVars.LINE_CHANNEL_SECRET),
            telegramLegacyConfigured: isConfigured(envVars.TELEGRAM_TOKEN),
        },
        publicUrl,
        webhookUrls: {
            line: publicUrl ? `${publicUrl}/webhooks/line` : '',
            discord: publicUrl ? `${publicUrl}/dashboard/settings` : '',
        },
    };
}

function buildEnvUpdatesFromSimpleSetup(payload = {}) {
    const updates = {};
    const ai = payload.ai || {};
    const messaging = payload.messaging || {};
    updates.GOLEM_BACKEND = clean(ai.backend) || 'ai-api';
    if (ai.apiProvider !== undefined) updates.AI_API_PROVIDER = normalizeAiProvider(ai.apiProvider);
    if (ai.apiModel !== undefined) updates.AI_API_MODEL = clean(ai.apiModel) || 'gemini-2.5-flash';
    if (clean(ai.geminiApiKey)) updates.GEMINI_API_KEYS = clean(ai.geminiApiKey);
    if (ai.geminiModel !== undefined) updates.GEMINI_API_MODEL = clean(ai.geminiModel) || 'gemini-2.5-flash';
    if (clean(ai.openaiApiKey)) updates.OPENAI_API_KEY = clean(ai.openaiApiKey);
    if (ai.openaiModel !== undefined) updates.OPENAI_API_MODEL = clean(ai.openaiModel) || 'gpt-4.1-mini';
    if (clean(ai.deepseekApiKey)) updates.DEEPSEEK_API_KEY = clean(ai.deepseekApiKey);
    if (ai.deepseekModel !== undefined) updates.DEEPSEEK_API_MODEL = clean(ai.deepseekModel) || 'deepseek-chat';
    if (clean(ai.claudeApiKey)) updates.ANTHROPIC_API_KEY = clean(ai.claudeApiKey);
    if (ai.claudeModel !== undefined) updates.ANTHROPIC_MODEL = clean(ai.claudeModel) || 'claude-sonnet-4-5';
    if (clean(messaging.discordToken)) updates.DISCORD_TOKEN = clean(messaging.discordToken);
    if (clean(messaging.discordAdminId)) updates.DISCORD_ADMIN_ID = clean(messaging.discordAdminId);
    if (clean(messaging.lineChannelAccessToken)) updates.LINE_CHANNEL_ACCESS_TOKEN = clean(messaging.lineChannelAccessToken);
    if (clean(messaging.lineChannelSecret)) updates.LINE_CHANNEL_SECRET = clean(messaging.lineChannelSecret);
    if (payload.publicUrl !== undefined) updates.PUBLIC_BASE_URL = trimTrailingSlash(payload.publicUrl);
    updates.SYSTEM_CONFIGURED = 'true';

    return Object.fromEntries(Object.entries(updates).filter(([, value]) => value !== undefined));
}

module.exports = {
    buildSimpleSetupResponse,
    buildEnvUpdatesFromSimpleSetup,
    normalizeBackend,
};
