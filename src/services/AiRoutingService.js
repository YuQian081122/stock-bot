const { collectGeminiApiKeys } = require('../config/index');
const { AiApiProviderClient, maskKey, normalizeAiProvider } = require('./AiApiProviderService');
const OllamaClient = require('./OllamaClient');

const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const DEFAULT_LOCAL_MODEL = 'qwen3:8b';
const DEFAULT_KEY_COOLDOWN_MS = 60_000;

function clean(value) {
    return String(value || '').trim();
}

function parseBoolean(value, fallback = true) {
    if (value === undefined || value === null || value === '') return fallback;
    return !['false', '0', 'off', 'no'].includes(clean(value).toLowerCase());
}

function parsePositiveInt(value, fallback) {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function parseGeminiKeys(env = process.env) {
    return collectGeminiApiKeys(env);
}

function isRetryableAiError(error) {
    const message = String(error?.message || error || '').toLowerCase();
    return /429|quota|rate|timeout|exceeded|temporarily|overload|unavailable/.test(message);
}

class AiKeyPool {
    constructor(options = {}) {
        this.keys = Array.isArray(options.keys) ? options.keys.filter(Boolean) : [];
        this.cooldownMs = parsePositiveInt(options.cooldownMs, DEFAULT_KEY_COOLDOWN_MS);
        this.index = 0;
        this.state = new Map();
        for (const key of this.keys) {
            this.state.set(key, {
                key,
                status: 'ready',
                failures: 0,
                successes: 0,
                cooldownUntil: 0,
                lastError: '',
            });
        }
    }

    acquire() {
        if (!this.keys.length) return null;
        const now = Date.now();
        for (let attempt = 0; attempt < this.keys.length; attempt += 1) {
            const key = this.keys[this.index % this.keys.length];
            this.index = (this.index + 1) % this.keys.length;
            const record = this.state.get(key);
            if (!record) continue;
            if (record.cooldownUntil && record.cooldownUntil > now) continue;
            if (record.cooldownUntil && record.cooldownUntil <= now) {
                record.cooldownUntil = 0;
                record.status = 'ready';
            }
            return key;
        }
        return null;
    }

    markSuccess(key) {
        const record = this.state.get(key);
        if (!record) return;
        record.status = 'ready';
        record.cooldownUntil = 0;
        record.lastError = '';
        record.successes += 1;
    }

    markFailure(key, error) {
        const record = this.state.get(key);
        if (!record) return;
        record.status = 'cooldown';
        record.cooldownUntil = Date.now() + this.cooldownMs;
        record.failures += 1;
        record.lastError = String(error?.message || error || '').slice(0, 160);
    }

    summary() {
        const now = Date.now();
        return {
            count: this.keys.length,
            keys: this.keys.map((key, index) => {
                const record = this.state.get(key) || {};
                const cooldownRemainingMs = Math.max(0, Number(record.cooldownUntil || 0) - now);
                return {
                    index: index + 1,
                    keyMasked: maskKey(key),
                    status: cooldownRemainingMs > 0 ? 'cooldown' : (record.status || 'ready'),
                    cooldownRemainingMs,
                    failures: Number(record.failures || 0),
                    successes: Number(record.successes || 0),
                    lastError: record.lastError || '',
                };
            }),
        };
    }
}

class LocalModelQueue {
    constructor(options = {}) {
        this.client = options.client || new OllamaClient(options.ollama || {});
        this.maxConcurrency = parsePositiveInt(options.maxConcurrency, 1);
        this.model = clean(options.model) || DEFAULT_LOCAL_MODEL;
        this.active = 0;
        this.queue = [];
    }

    get pending() {
        return this.queue.length;
    }

    async chat(prompt, options = {}) {
        const queuedPosition = this.queue.length + (this.active >= this.maxConcurrency ? 1 : 0);
        return new Promise((resolve, reject) => {
            const task = async () => {
                this.active += 1;
                try {
                    const text = await this.client.chat(prompt, {
                        ...options,
                        model: clean(options.model) || this.model,
                    });
                    resolve({
                        text,
                        queuePosition: queuedPosition,
                    });
                } catch (error) {
                    reject(error);
                } finally {
                    this.active -= 1;
                    this._drain();
                }
            };
            this.queue.push(task);
            this._drain();
        });
    }

    _drain() {
        while (this.active < this.maxConcurrency && this.queue.length > 0) {
            const next = this.queue.shift();
            void next();
        }
    }

    summary() {
        return {
            enabled: true,
            model: this.model,
            maxConcurrency: this.maxConcurrency,
            active: this.active,
            pending: this.pending,
        };
    }
}

class AiRoutingService {
    constructor(options = {}) {
        this.env = options.env || process.env;
        this.fetchImpl = options.fetchImpl || fetch;
        this.keyPool = new AiKeyPool({
            keys: parseGeminiKeys(this.env),
            cooldownMs: options.keyCooldownMs,
        });
        this.localFallbackEnabled = parseBoolean(this.env.AI_LOCAL_FALLBACK_ENABLED, true);
        this.localQueue = new LocalModelQueue({
            client: options.localClient,
            model: clean(this.env.GOLEM_OLLAMA_BRAIN_MODEL || this.env.OLLAMA_BRAIN_MODEL) || DEFAULT_LOCAL_MODEL,
            maxConcurrency: parsePositiveInt(this.env.AI_LOCAL_MAX_CONCURRENCY, 1),
            ollama: {
                baseUrl: this.env.GOLEM_OLLAMA_BASE_URL || this.env.OLLAMA_BASE_URL,
                timeoutMs: this.env.GOLEM_OLLAMA_TIMEOUT_MS || this.env.OLLAMA_TIMEOUT_MS,
            },
        });
    }

    async chat(prompt, options = {}) {
        const sourceStatus = [];
        const userConfig = options.userConfig || null;

        if (userConfig?.apiKey) {
            try {
                const provider = normalizeAiProvider(userConfig.provider);
                const client = new AiApiProviderClient({
                    provider,
                    apiKey: userConfig.apiKey,
                    model: userConfig.model,
                    fetchImpl: this.fetchImpl,
                });
                const text = await client.chat(prompt, options);
                return {
                    text,
                    meta: {
                        providerUsed: 'user-api',
                        provider,
                        modelUsed: userConfig.model,
                        fallbackUsed: false,
                        queuePosition: 0,
                        sourceStatus: [{ source: 'user-api', status: 'ok', provider }],
                    },
                };
            } catch (error) {
                sourceStatus.push({
                    source: 'user-api',
                    status: isRetryableAiError(error) ? 'retryable-error' : 'error',
                    error: String(error?.message || error).slice(0, 180),
                });
            }
        }

        const siteModel = clean(this.env.GEMINI_API_MODEL) || DEFAULT_GEMINI_MODEL;
        for (let attempt = 0; attempt < this.keyPool.keys.length; attempt += 1) {
            const key = this.keyPool.acquire();
            if (!key) break;
            try {
                const client = new AiApiProviderClient({
                    provider: 'gemini',
                    apiKey: key,
                    model: siteModel,
                    fetchImpl: this.fetchImpl,
                });
                const text = await client.chat(prompt, { ...options, model: siteModel });
                this.keyPool.markSuccess(key);
                return {
                    text,
                    meta: {
                        providerUsed: 'site-gemini-pool',
                        provider: 'gemini',
                        modelUsed: siteModel,
                        fallbackUsed: sourceStatus.length > 0,
                        queuePosition: 0,
                        sourceStatus: [
                            ...sourceStatus,
                            { source: 'site-gemini-pool', status: 'ok', keyMasked: maskKey(key) },
                        ],
                    },
                };
            } catch (error) {
                this.keyPool.markFailure(key, error);
                sourceStatus.push({
                    source: 'site-gemini-pool',
                    status: 'cooldown',
                    keyMasked: maskKey(key),
                    error: String(error?.message || error).slice(0, 180),
                });
            }
        }

        if (!this.localFallbackEnabled) {
            const error = new Error('AI API 暫時不可用，且本地模型備援未啟用。');
            error.sourceStatus = sourceStatus;
            throw error;
        }

        const local = await this.localQueue.chat(prompt, {
            ...options,
            model: clean(this.env.GOLEM_OLLAMA_BRAIN_MODEL || this.env.OLLAMA_BRAIN_MODEL) || DEFAULT_LOCAL_MODEL,
        });
        return {
            text: local.text,
            meta: {
                providerUsed: 'local-ollama',
                provider: 'ollama',
                modelUsed: this.localQueue.model,
                fallbackUsed: true,
                queuePosition: local.queuePosition,
                sourceStatus: [
                    ...sourceStatus,
                    { source: 'local-ollama', status: 'ok', queuePosition: local.queuePosition },
                ],
            },
        };
    }

    getSummary() {
        return {
            siteGemini: this.keyPool.summary(),
            localFallback: {
                ...this.localQueue.summary(),
                enabled: this.localFallbackEnabled,
            },
        };
    }
}

let singleton = null;

function getAiRoutingService(options = {}) {
    if (options.fresh || !singleton) singleton = new AiRoutingService(options);
    return singleton;
}

module.exports = {
    AiRoutingService,
    AiKeyPool,
    LocalModelQueue,
    getAiRoutingService,
    DEFAULT_GEMINI_MODEL,
    DEFAULT_LOCAL_MODEL,
};
