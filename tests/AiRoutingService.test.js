const { AiRoutingService } = require('../src/services/AiRoutingService');

function createGeminiFetch(failKeys = new Set()) {
    return jest.fn(async (url) => {
        const key = new URL(url).searchParams.get('key');
        if (failKeys.has(key)) {
            return {
                ok: false,
                status: 429,
                text: async () => JSON.stringify({ error: { message: 'quota exceeded' } }),
            };
        }
        return {
            ok: true,
            status: 200,
            text: async () => JSON.stringify({
                candidates: [{ content: { parts: [{ text: `ok:${key}` }] } }],
            }),
        };
    });
}

describe('AiRoutingService', () => {
    test('uses user api before site Gemini pool', async () => {
        const fetchImpl = createGeminiFetch();
        const service = new AiRoutingService({
            env: { GEMINI_API_KEYS: 'site-a,site-b,site-c', GEMINI_API_MODEL: 'gemini-2.5-flash' },
            fetchImpl,
        });

        const result = await service.chat('ping', {
            userConfig: { provider: 'gemini', model: 'gemini-2.5-flash', apiKey: 'user-key', source: 'user' },
        });

        expect(result.text).toBe('ok:user-key');
        expect(result.meta.providerUsed).toBe('user-api');
        expect(fetchImpl.mock.calls[0][0]).toContain('key=user-key');
    });

    test('round-robins site Gemini keys when user key is absent', async () => {
        const fetchImpl = createGeminiFetch();
        const service = new AiRoutingService({
            env: { GEMINI_API_KEYS: 'site-a,site-b,site-c', GEMINI_API_MODEL: 'gemini-2.5-flash' },
            fetchImpl,
        });

        const first = await service.chat('one');
        const second = await service.chat('two');
        const third = await service.chat('three');

        expect(first.text).toBe('ok:site-a');
        expect(second.text).toBe('ok:site-b');
        expect(third.text).toBe('ok:site-c');
        expect(service.getSummary().siteGemini.keys).toHaveLength(3);
    });

    test('cools failing Gemini keys and tries the next key', async () => {
        const fetchImpl = createGeminiFetch(new Set(['site-a']));
        const service = new AiRoutingService({
            env: { GEMINI_API_KEYS: 'site-a,site-b,site-c', GEMINI_API_MODEL: 'gemini-2.5-flash' },
            fetchImpl,
            keyCooldownMs: 60_000,
        });

        const result = await service.chat('ping');

        expect(result.text).toBe('ok:site-b');
        expect(result.meta.providerUsed).toBe('site-gemini-pool');
        expect(result.meta.sourceStatus.some((item) => item.status === 'cooldown')).toBe(true);
        expect(service.getSummary().siteGemini.keys[0].status).toBe('cooldown');
    });

    test('falls back to local Ollama queue when all Gemini keys fail', async () => {
        const fetchImpl = createGeminiFetch(new Set(['site-a', 'site-b', 'site-c']));
        const localClient = {
            chat: jest.fn(async () => 'local ok'),
        };
        const service = new AiRoutingService({
            env: {
                GEMINI_API_KEYS: 'site-a,site-b,site-c',
                GEMINI_API_MODEL: 'gemini-2.5-flash',
                AI_LOCAL_FALLBACK_ENABLED: 'true',
                AI_LOCAL_MAX_CONCURRENCY: '1',
            },
            fetchImpl,
            localClient,
            keyCooldownMs: 60_000,
        });

        const result = await service.chat('ping');

        expect(result.text).toBe('local ok');
        expect(result.meta.providerUsed).toBe('local-ollama');
        expect(result.meta.fallbackUsed).toBe(true);
        expect(localClient.chat).toHaveBeenCalledWith('ping', expect.objectContaining({ model: 'qwen3:8b' }));
    });
});
