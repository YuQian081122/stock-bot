const fs = require('fs');
const os = require('os');
const path = require('path');
const { UserAiSettingsService } = require('../src/services/UserAiSettingsService');

function tempFile() {
    return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'golem-user-ai-')), 'settings.json');
}

describe('UserAiSettingsService', () => {
    test('uses site Gemini pool when user has no personal key', () => {
        const service = new UserAiSettingsService({ filePath: tempFile() });
        const config = service.toBrainConfig({
            GEMINI_API_KEYS: 'site-a,site-b,site-c',
            GEMINI_API_MODEL: 'gemini-2.5-flash',
        });

        expect(config).toMatchObject({
            provider: 'gemini',
            model: 'gemini-2.5-flash',
            apiKey: '',
            source: 'site-pool',
        });
    });

    test('uses personal api key before site defaults', () => {
        const service = new UserAiSettingsService({ filePath: tempFile() });
        service.saveSettings({
            aiApiProvider: 'openai',
            aiApiModel: 'gpt-4.1-mini',
            apiKey: 'user-openai-key',
        });

        const config = service.toBrainConfig({
            GEMINI_API_KEYS: 'site-a,site-b,site-c',
            GEMINI_API_MODEL: 'gemini-2.5-flash',
        });

        expect(config).toMatchObject({
            provider: 'openai',
            model: 'gpt-4.1-mini',
            apiKey: 'user-openai-key',
            source: 'user',
        });
    });
});
