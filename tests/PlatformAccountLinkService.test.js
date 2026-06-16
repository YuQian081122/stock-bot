const fs = require('fs');
const os = require('os');
const path = require('path');
const { PlatformAccountLinkService } = require('../src/services/PlatformAccountLinkService');

test('finds dashboard users by LINE and Discord identity', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'platform-link-'));
    const file = path.join(root, 'alice', 'preferences', 'settings.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({
        notifications: {
            lineUserId: 'U1234567890abcdef1234567890abcdef',
            discordUserId: '959012636329128016',
        },
    }));

    const service = new PlatformAccountLinkService({ userDataRoot: root });
    expect(service.findDashboardUser('line', 'U1234567890abcdef1234567890abcdef')).toBe('alice');
    expect(service.findDashboardUser('discord', '959012636329128016')).toBe('alice');
    expect(service.findDashboardUser('line', 'missing')).toBe('');
});
