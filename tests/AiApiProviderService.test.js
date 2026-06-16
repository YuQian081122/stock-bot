const {
    AiApiProviderClient,
    getConfiguredProvider,
    getProviderCatalog,
    normalizeAiProvider,
} = require('../src/services/AiApiProviderService');

function jsonResponse(payload, ok = true, status = 200) {
    return {
        ok,
        status,
        text: async () => JSON.stringify(payload),
    };
}

describe('AiApiProviderService', () => {
    test('normalizes unknown provider to gemini', () => {
        expect(normalizeAiProvider('openai')).toBe('openai');
        expect(normalizeAiProvider('unknown')).toBe('gemini');
    });

    test('catalog exposes fixed providers', () => {
        const ids = getProviderCatalog().map((item) => item.id);
        expect(ids).toEqual(['gemini', 'openai', 'deepseek', 'claude']);
    });

    test('reads configured provider from env snapshot', () => {
        const configured = getConfiguredProvider({
            AI_API_PROVIDER: 'openai',
            OPENAI_API_KEY: 'sk-test-1234567890',
            OPENAI_API_MODEL: 'gpt-4.1-mini',
        });
        expect(configured).toMatchObject({
            provider: 'openai',
            model: 'gpt-4.1-mini',
            apiKeyConfigured: true,
        });
        expect(configured.apiKeyMasked).toContain('...');
    });

    test('builds OpenAI-compatible request for DeepSeek', async () => {
        const fetchImpl = jest.fn(async () => jsonResponse({
            choices: [{ message: { content: 'OK' } }],
        }));
        const client = new AiApiProviderClient({
            provider: 'deepseek',
            apiKey: 'deepseek-key',
            model: 'deepseek-chat',
            fetchImpl,
        });
        await expect(client.chat('ping')).resolves.toBe('OK');
        expect(fetchImpl).toHaveBeenCalledWith(
            'https://api.deepseek.com/chat/completions',
            expect.objectContaining({
                method: 'POST',
                headers: expect.objectContaining({ Authorization: 'Bearer deepseek-key' }),
            })
        );
    });

    test('builds Claude request with Anthropic headers', async () => {
        const fetchImpl = jest.fn(async () => jsonResponse({
            content: [{ type: 'text', text: 'OK' }],
        }));
        const client = new AiApiProviderClient({
            provider: 'claude',
            apiKey: 'anthropic-key',
            model: 'claude-sonnet-4-5',
            fetchImpl,
        });
        await expect(client.chat('ping')).resolves.toBe('OK');
        expect(fetchImpl).toHaveBeenCalledWith(
            'https://api.anthropic.com/v1/messages',
            expect.objectContaining({
                method: 'POST',
                headers: expect.objectContaining({
                    'x-api-key': 'anthropic-key',
                    'anthropic-version': '2023-06-01',
                }),
            })
        );
    });

    test('returns readable error when api key missing', async () => {
        const client = new AiApiProviderClient({ provider: 'openai', apiKey: '', fetchImpl: jest.fn() });
        await expect(client.chat('ping')).rejects.toThrow('API Key');
    });
});
