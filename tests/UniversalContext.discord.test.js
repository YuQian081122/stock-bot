const { CONFIG } = require('../src/config');
const UniversalContext = require('../src/core/UniversalContext');

function makeDiscordContext(userId, dcAuthMode = 'PUBLIC') {
    return new UniversalContext(
        'discord',
        {
            id: 'message-1',
            content: '分析 2330',
            author: { id: userId, username: 'tester' },
            channelId: 'channel-1',
            guildId: 'guild-1',
            channel: { id: 'channel-1' },
            attachments: { first: () => null },
        },
        {
            golemConfig: { dcAuthMode },
            user: { id: 'bot-1' },
        }
    );
}

describe('UniversalContext Discord auth', () => {
    const originalDiscordAuthMode = CONFIG.DISCORD_AUTH_MODE;
    const originalAdminIds = [...CONFIG.ADMIN_IDS];

    afterEach(() => {
        CONFIG.DISCORD_AUTH_MODE = originalDiscordAuthMode;
        CONFIG.ADMIN_IDS.length = 0;
        CONFIG.ADMIN_IDS.push(...originalAdminIds);
    });

    test('PUBLIC mode lets Discord users be non-admin instead of blocking all chat', () => {
        CONFIG.DISCORD_AUTH_MODE = 'PUBLIC';
        CONFIG.ADMIN_IDS.length = 0;
        CONFIG.ADMIN_IDS.push('admin-user');

        const ctx = makeDiscordContext('regular-user');

        expect(ctx.authMode).toBe('PUBLIC');
        expect(ctx.isAdmin).toBe(false);
        expect(ctx.text).toBe('分析 2330');
    });

    test('PUBLIC mode still recognizes configured Discord admins', () => {
        CONFIG.DISCORD_AUTH_MODE = 'PUBLIC';
        CONFIG.ADMIN_IDS.length = 0;
        CONFIG.ADMIN_IDS.push('admin-user');

        const ctx = makeDiscordContext('admin-user');

        expect(ctx.authMode).toBe('PUBLIC');
        expect(ctx.isAdmin).toBe(true);
    });

    test('slash command interactions map to /help text', () => {
        const ctx = new UniversalContext(
            'discord',
            {
                id: 'interaction-1',
                commandName: 'help',
                isChatInputCommand: () => true,
                isButton: () => false,
                isCommand: () => true,
                channelId: 'channel-1',
                user: { id: 'user-1', username: 'tester' },
                options: { data: [] },
                createdTimestamp: Date.now(),
            },
            { golemConfig: { dcAuthMode: 'PUBLIC' }, user: { id: 'bot-1' } }
        );

        expect(ctx.isInteraction).toBe(true);
        expect(ctx.text).toBe('/help');
    });
});
