const AI_API_PROVIDERS = {
    gemini: {
        id: 'gemini',
        label: 'Gemini',
        keyEnv: 'GEMINI_API_KEYS',
        modelEnv: 'GEMINI_API_MODEL',
        defaultModel: 'gemini-2.5-flash',
        models: [
            { value: 'gemini-3-flash-preview', label: 'Gemini 3 Flash Preview' },
            { value: 'gemini-3-pro-preview', label: 'Gemini 3 Pro Preview' },
            { value: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
            { value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
        ],
        docs: 'https://ai.google.dev/gemini-api/docs/models',
    },
    openai: {
        id: 'openai',
        label: 'OpenAI / GPT',
        keyEnv: 'OPENAI_API_KEY',
        modelEnv: 'OPENAI_API_MODEL',
        defaultModel: 'gpt-4.1-mini',
        models: [
            { value: 'gpt-4.1-mini', label: 'GPT-4.1 mini' },
            { value: 'gpt-4.1', label: 'GPT-4.1' },
            { value: 'gpt-4.1-nano', label: 'GPT-4.1 nano' },
            { value: 'gpt-4o-mini', label: 'GPT-4o mini' },
        ],
        docs: 'https://platform.openai.com/docs/models',
    },
    deepseek: {
        id: 'deepseek',
        label: 'DeepSeek',
        keyEnv: 'DEEPSEEK_API_KEY',
        modelEnv: 'DEEPSEEK_API_MODEL',
        defaultModel: 'deepseek-chat',
        models: [
            { value: 'deepseek-chat', label: 'DeepSeek Chat' },
            { value: 'deepseek-reasoner', label: 'DeepSeek Reasoner' },
        ],
        docs: 'https://api-docs.deepseek.com/',
    },
    claude: {
        id: 'claude',
        label: 'Claude / Anthropic',
        keyEnv: 'ANTHROPIC_API_KEY',
        modelEnv: 'ANTHROPIC_MODEL',
        defaultModel: 'claude-sonnet-4-5',
        models: [
            { value: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5' },
            { value: 'claude-haiku-4-5', label: 'Claude Haiku 4.5' },
            { value: 'claude-3-5-sonnet-latest', label: 'Claude 3.5 Sonnet' },
            { value: 'claude-3-5-haiku-latest', label: 'Claude 3.5 Haiku' },
        ],
        docs: 'https://platform.claude.com/docs/en/about-claude/models/overview',
    },
};

function clean(value) {
    return String(value || '').trim();
}

function normalizeAiProvider(value) {
    const provider = clean(value).toLowerCase();
    return AI_API_PROVIDERS[provider] ? provider : 'gemini';
}

function maskKey(value) {
    const key = clean(value);
    if (!key) return '';
    if (key.length <= 10) return `${key.slice(0, 2)}****${key.slice(-2)}`;
    return `${key.slice(0, 6)}...${key.slice(-4)}`;
}

function getProviderCatalog() {
    return Object.values(AI_API_PROVIDERS).map((provider) => ({
        id: provider.id,
        label: provider.label,
        defaultModel: provider.defaultModel,
        models: provider.models,
        docs: provider.docs,
    }));
}

function getConfiguredProvider(envVars = process.env) {
    const providerId = normalizeAiProvider(envVars.AI_API_PROVIDER || (envVars.GOLEM_BACKEND === 'gemini-api' ? 'gemini' : ''));
    const provider = AI_API_PROVIDERS[providerId];
    const apiKey = clean(envVars[provider.keyEnv] || (providerId === 'gemini' ? envVars.GEMINI_API_KEYS : '')).split(',')[0].trim();
    const model = clean(envVars[provider.modelEnv]) || provider.defaultModel;
    return {
        provider: providerId,
        label: provider.label,
        model,
        apiKeyConfigured: !!apiKey,
        apiKeyMasked: maskKey(apiKey),
    };
}

class AiApiProviderClient {
    constructor(options = {}) {
        this.provider = normalizeAiProvider(options.provider || process.env.AI_API_PROVIDER);
        const providerConfig = AI_API_PROVIDERS[this.provider];
        this.apiKey = clean(options.apiKey || process.env[providerConfig.keyEnv] || (this.provider === 'gemini' ? process.env.GEMINI_API_KEYS : '')).split(',')[0].trim();
        this.model = clean(options.model || process.env[providerConfig.modelEnv]) || providerConfig.defaultModel;
        this.timeoutMs = Math.max(1000, Number(options.timeoutMs || process.env.AI_API_TIMEOUT_MS || 60000));
        this.fetchImpl = options.fetchImpl || fetch;
    }

    async testConnection() {
        const startedAt = Date.now();
        const preview = await this.chat('請只回覆：OK', { temperature: 0 });
        return {
            success: true,
            provider: this.provider,
            model: this.model,
            latencyMs: Math.max(0, Date.now() - startedAt),
            preview: String(preview || '').slice(0, 120),
        };
    }

    async chat(prompt, options = {}) {
        if (!this.apiKey) {
            throw new Error(`${AI_API_PROVIDERS[this.provider].label} API Key 尚未設定`);
        }
        if (this.provider === 'gemini') return this._chatGemini(prompt, options);
        if (this.provider === 'claude') return this._chatClaude(prompt, options);
        return this._chatOpenAiCompatible(prompt, options);
    }

    _buildOpenAiMessages(prompt, options = {}) {
        const history = Array.isArray(options.messages) ? options.messages : [];
        const messages = [];
        if (options.system) {
            messages.push({ role: 'system', content: String(options.system) });
        }
        history.forEach((item) => {
            if (!item || (item.role !== 'user' && item.role !== 'assistant')) return;
            messages.push({ role: item.role, content: String(item.content || '') });
        });
        messages.push({ role: 'user', content: String(prompt || '') });
        return messages;
    }

    _buildGeminiContents(prompt, options = {}) {
        const history = Array.isArray(options.messages) ? options.messages : [];
        const contents = history.map((item) => ({
            role: item.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: String(item.content || '') }],
        }));
        contents.push({ role: 'user', parts: [{ text: String(prompt || '') }] });
        return contents;
    }

    async _request(url, requestOptions) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);
        try {
            const response = await this.fetchImpl(url, { ...requestOptions, signal: controller.signal });
            const text = await response.text();
            let payload = null;
            try {
                payload = text ? JSON.parse(text) : null;
            } catch {
                payload = null;
            }
            if (!response.ok) {
                const message = payload?.error?.message || payload?.message || text.slice(0, 300) || `API request failed (${response.status})`;
                throw new Error(message);
            }
            return payload;
        } catch (error) {
            if (error?.name === 'AbortError') throw new Error(`AI API 請求逾時 (${this.timeoutMs}ms)`);
            throw error;
        } finally {
            clearTimeout(timer);
        }
    }

    async _chatGemini(prompt, options = {}) {
        const model = clean(options.model || this.model || AI_API_PROVIDERS.gemini.defaultModel);
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
        const generationConfig = {
            temperature: Number.isFinite(Number(options.temperature)) ? Number(options.temperature) : 0.4,
        };
        if (Number.isFinite(Number(options.maxTokens))) {
            generationConfig.maxOutputTokens = Number(options.maxTokens);
        }
        const payload = await this._request(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                ...(options.system ? {
                    systemInstruction: { parts: [{ text: String(options.system) }] },
                } : {}),
                contents: this._buildGeminiContents(prompt, options),
                generationConfig,
            }),
        });
        const text = payload?.candidates?.[0]?.content?.parts?.map((part) => part?.text || '').join('').trim();
        if (!text) throw new Error('Gemini API 回傳空白內容');
        return text;
    }

    async _chatOpenAiCompatible(prompt, options = {}) {
        const model = clean(options.model || this.model || AI_API_PROVIDERS[this.provider].defaultModel);
        const baseUrl = this.provider === 'deepseek' ? 'https://api.deepseek.com' : 'https://api.openai.com/v1';
        const requestBody = {
            model,
            messages: this._buildOpenAiMessages(prompt, options),
            temperature: Number.isFinite(Number(options.temperature)) ? Number(options.temperature) : 0.4,
        };
        if (Number.isFinite(Number(options.maxTokens))) {
            requestBody.max_tokens = Number(options.maxTokens);
        }
        const payload = await this._request(`${baseUrl}/chat/completions`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${this.apiKey}`,
            },
            body: JSON.stringify(requestBody),
        });
        const text = payload?.choices?.[0]?.message?.content?.trim();
        if (!text) throw new Error(`${AI_API_PROVIDERS[this.provider].label} API 回傳空白內容`);
        return text;
    }

    async _chatClaude(prompt, options = {}) {
        const model = clean(options.model || this.model || AI_API_PROVIDERS.claude.defaultModel);
        const history = Array.isArray(options.messages) ? options.messages : [];
        const messages = history
            .filter((item) => item && (item.role === 'user' || item.role === 'assistant'))
            .map((item) => ({ role: item.role, content: String(item.content || '') }));
        messages.push({ role: 'user', content: String(prompt || '') });
        const payload = await this._request('https://api.anthropic.com/v1/messages', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-api-key': this.apiKey,
                'anthropic-version': '2023-06-01',
            },
            body: JSON.stringify({
                model,
                max_tokens: Number.isFinite(Number(options.maxTokens)) ? Number(options.maxTokens) : 1024,
                system: options.system ? String(options.system) : undefined,
                messages,
                temperature: Number.isFinite(Number(options.temperature)) ? Number(options.temperature) : 0.4,
            }),
        });
        const text = payload?.content?.map((part) => part?.text || '').join('').trim();
        if (!text) throw new Error('Claude API 回傳空白內容');
        return text;
    }
}

module.exports = {
    AI_API_PROVIDERS,
    AiApiProviderClient,
    getProviderCatalog,
    getConfiguredProvider,
    normalizeAiProvider,
    maskKey,
};
