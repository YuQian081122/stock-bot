const {
    buildSimpleSetupResponse,
    buildEnvUpdatesFromSimpleSetup,
} = require('../src/services/SimpleSetupConfig');

describe('SimpleSetupConfig', () => {
    test('buildSimpleSetupResponse hides legacy Telegram and exposes beginner settings', () => {
        const response = buildSimpleSetupResponse({
            GOLEM_BACKEND: 'gemini-api',
            GEMINI_API_KEYS: 'abc',
            GEMINI_API_MODEL: 'gemini-3-flash-preview',
            PUBLIC_BASE_URL: 'https://golem.example.com',
            DISCORD_TOKEN: 'dc',
            LINE_CHANNEL_ACCESS_TOKEN: 'line-token',
            LINE_CHANNEL_SECRET: 'line-secret',
            TELEGRAM_TOKEN: 'legacy-token',
        });

        expect(response.ai).toMatchObject({
            backend: 'gemini-api',
            geminiApiKeyConfigured: true,
            geminiModel: 'gemini-3-flash-preview',
            apiProvider: 'gemini',
        });
        expect(response.messaging.telegramLegacyConfigured).toBe(true);
        expect(response.messaging.discordConfigured).toBe(true);
        expect(response.messaging.lineConfigured).toBe(true);
        expect(response.publicUrl).toBe('https://golem.example.com');
    });

    test('buildEnvUpdatesFromSimpleSetup maps simple payload to env keys', () => {
        const updates = buildEnvUpdatesFromSimpleSetup({
            ai: {
                geminiApiKey: ' key ',
                geminiModel: 'gemini-2.5-pro',
            },
            messaging: {
                discordToken: ' dc ',
                discordAdminId: ' 123 ',
                lineChannelAccessToken: ' line ',
                lineChannelSecret: ' secret ',
            },
            publicUrl: 'https://golem.example.com/',
        });

        expect(updates).toEqual({
            GOLEM_BACKEND: 'ai-api',
            GEMINI_API_KEYS: 'key',
            GEMINI_API_MODEL: 'gemini-2.5-pro',
            DISCORD_TOKEN: 'dc',
            DISCORD_ADMIN_ID: '123',
            LINE_CHANNEL_ACCESS_TOKEN: 'line',
            LINE_CHANNEL_SECRET: 'secret',
            PUBLIC_BASE_URL: 'https://golem.example.com',
            SYSTEM_CONFIGURED: 'true',
        });
    });

    test('buildEnvUpdatesFromSimpleSetup does not clear existing secrets when fields are blank', () => {
        const updates = buildEnvUpdatesFromSimpleSetup({
            ai: {
                geminiApiKey: '   ',
                geminiModel: '',
            },
            messaging: {
                discordToken: '',
                discordAdminId: ' ',
                lineChannelAccessToken: '',
                lineChannelSecret: '',
            },
            publicUrl: 'https://golem.example.com/',
        });

        expect(updates).toEqual({
            GOLEM_BACKEND: 'ai-api',
            GEMINI_API_MODEL: 'gemini-2.5-flash',
            PUBLIC_BASE_URL: 'https://golem.example.com',
            SYSTEM_CONFIGURED: 'true',
        });
    });
});
