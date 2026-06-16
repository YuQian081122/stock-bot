const GeminiApiClient = require('../src/services/GeminiApiClient');

describe('GeminiApiClient', () => {
    const originalFetch = global.fetch;

    afterEach(() => {
        global.fetch = originalFetch;
        jest.restoreAllMocks();
    });

    test('chat sends prompt to Gemini API and returns response text', async () => {
        global.fetch = jest.fn().mockResolvedValue({
            ok: true,
            json: async () => ({
                candidates: [
                    { content: { parts: [{ text: '分析完成' }] } },
                ],
            }),
        });

        const client = new GeminiApiClient({ apiKey: 'gemini-key', model: 'gemini-2.5-flash' });
        await expect(client.chat('請分析台積電')).resolves.toBe('分析完成');

        expect(global.fetch).toHaveBeenCalledWith(
            expect.stringContaining('/models/gemini-2.5-flash:generateContent?key=gemini-key'),
            expect.objectContaining({
                method: 'POST',
                body: expect.stringContaining('請分析台積電'),
            })
        );
    });

    test('chat reports invalid upstream JSON shape', async () => {
        global.fetch = jest.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ candidates: [] }),
        });

        const client = new GeminiApiClient({ apiKey: 'gemini-key' });
        await expect(client.chat('hello')).rejects.toThrow('Gemini API returned an empty response');
    });

    test('chat reports upstream errors', async () => {
        global.fetch = jest.fn().mockResolvedValue({
            ok: false,
            status: 400,
            text: async () => JSON.stringify({ error: { message: 'API key not valid' } }),
        });

        const client = new GeminiApiClient({ apiKey: 'bad-key' });
        await expect(client.chat('hello')).rejects.toThrow('API key not valid');
    });
});
