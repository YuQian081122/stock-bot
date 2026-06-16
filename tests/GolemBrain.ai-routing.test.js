jest.mock('dotenv', () => ({
    config: jest.fn()
}), { virtual: true });

jest.mock('../src/services/DOMDoctor', () => {
    return jest.fn().mockImplementation(() => ({
        loadSelectors: () => ({}),
        saveSelectors: jest.fn()
    }));
});

jest.mock('../src/core/BrowserLauncher', () => ({
    launch: jest.fn()
}));

jest.mock('../src/core/PageInteractor', () => {
    return jest.fn();
});

jest.mock('../src/core/NodeRouter', () => ({
    handle: jest.fn().mockResolvedValue(null)
}));

jest.mock('../src/managers/ChatLogManager', () => {
    return jest.fn().mockImplementation(() => ({
        _isInitialized: true,
        init: jest.fn().mockResolvedValue(),
        append: jest.fn(),
        readTierAsync: jest.fn().mockResolvedValue([]),
        readRecentHourlyAsync: jest.fn().mockResolvedValue('')
    }));
});

jest.mock('../src/managers/SkillIndexManager', () => {
    return jest.fn().mockImplementation(() => ({
        sync: jest.fn().mockResolvedValue()
    }));
});

jest.mock('../src/skills/core/persona', () => ({
    exists: jest.fn(() => false),
    get: jest.fn(() => ({ skills: [] }))
}));

jest.mock('../packages/memory', () => {
    const Driver = jest.fn().mockImplementation(() => ({
        init: jest.fn().mockResolvedValue(),
        recall: jest.fn().mockResolvedValue([]),
        memorize: jest.fn().mockResolvedValue(),
        clearMemory: jest.fn().mockResolvedValue()
    }));

    return {
        LanceDBProDriver: Driver,
        SystemNativeDriver: Driver
    };
});

jest.mock('../packages/protocol', () => ({
    ProtocolFormatter: {
        _lastScanTime: 0,
        generateReqId: jest.fn(() => 'req-test'),
        buildStartTag: jest.fn(() => '[START]'),
        buildEndTag: jest.fn(() => '[END]'),
        buildEnvelope: jest.fn((text) => text),
        buildSystemPrompt: jest.fn().mockResolvedValue({ systemPrompt: 'boot', skillMemoryText: '' }),
        compress: jest.fn((text) => text)
    }
}));

const mockRoutingChat = jest.fn();
jest.mock('../src/services/AiRoutingService', () => ({
    getAiRoutingService: jest.fn(() => ({
        chat: mockRoutingChat
    }))
}));

const ConfigManager = require('../src/config');
const BrowserLauncher = require('../src/core/BrowserLauncher');
const GolemBrain = require('../src/core/GolemBrain');

describe('GolemBrain AI routing backend', () => {
    const snapshot = {};

    beforeEach(() => {
        snapshot.backend = ConfigManager.CONFIG.GOLEM_BACKEND;
        ConfigManager.CONFIG.GOLEM_BACKEND = 'gemini-api';
        mockRoutingChat.mockResolvedValue({
            text: 'ROUTED_REPLY',
            meta: { providerUsed: 'local-ollama', modelUsed: 'qwen3:8b' },
        });
        jest.clearAllMocks();
    });

    afterEach(() => {
        ConfigManager.CONFIG.GOLEM_BACKEND = snapshot.backend;
        mockRoutingChat.mockReset();
    });

    test('gemini-api backend uses AiRoutingService so local fallback can reply', async () => {
        const brain = new GolemBrain({ golemId: 'routing-test' });
        const result = await brain.sendMessage('hello routing');

        expect(result).toEqual({ text: 'ROUTED_REPLY', attachments: [] });
        expect(mockRoutingChat).toHaveBeenCalledWith('hello routing', expect.objectContaining({
            userConfig: null,
        }));
        expect(brain.lastAiRoutingMeta).toEqual(expect.objectContaining({
            providerUsed: 'local-ollama',
            modelUsed: 'qwen3:8b',
        }));
        expect(BrowserLauncher.launch).not.toHaveBeenCalled();
    });
});
