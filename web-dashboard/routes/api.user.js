const express = require('express');
const { getUserDataPath } = require('../../src/services/UserScopedPaths');
const { UserPreferencesService } = require('../../src/services/UserPreferencesService');
const { DiscordDigestService } = require('../../src/services/DiscordDigestService');
const ConfigManager = require('../../src/config/index');
const { LineBindingService } = require('../../src/services/LineBindingService');
const { LineDigestService } = require('../../src/services/LineDigestService');
const { pushLineMessage } = require('../../src/bridges/LineGateway');

function getActiveDiscordClient(server) {
    for (const ctx of server.contexts.values()) {
        if (ctx?.autonomy?.dcClient) return ctx.autonomy.dcClient;
    }
    if (typeof global.getOrCreateGolem === 'function') {
        try {
            const instance = global.getOrCreateGolem();
            if (instance?.autonomy?.dcClient) return instance.autonomy.dcClient;
        } catch {
            return null;
        }
    }
    return null;
}

async function sendDiscordDm(server, discordUserId, text) {
    const client = getActiveDiscordClient(server);
    if (!client) throw new Error('Discord bot is not running');
    const user = await client.users.fetch(discordUserId);
    if (!user) throw new Error('Discord user not found');
    await user.send(text);
}

function createLineDeepLink(text) {
    return `https://line.me/R/share?text=${encodeURIComponent(String(text || ''))}`;
}

function getLineAccessToken() {
    return ConfigManager.CONFIG.LINE_CHANNEL_ACCESS_TOKEN || process.env.LINE_CHANNEL_ACCESS_TOKEN || '';
}

module.exports = function registerUserRoutes(server) {
    const router = express.Router();

    const getPreferencesService = (req) => new UserPreferencesService({
        filePath: getUserDataPath(req.user.id, 'preferences', 'settings.json'),
    });

    router.get('/api/user/preferences', (req, res) => {
        try {
            const service = getPreferencesService(req);
            return res.json({ preferences: service.getPreferences() });
        } catch (error) {
            console.error('[User] Failed to read preferences:', error);
            return res.status(500).json({ error: error.message });
        }
    });

    router.put('/api/user/preferences', (req, res) => {
        try {
            const service = getPreferencesService(req);
            return res.json({ success: true, preferences: service.savePreferences(req.body || {}) });
        } catch (error) {
            console.error('[User] Failed to save preferences:', error);
            return res.status(500).json({ error: error.message });
        }
    });

    router.post('/api/user/discord-digest/preview', async (req, res) => {
        try {
            const service = getPreferencesService(req);
            const prefs = service.getPreferences();
            const notifications = prefs.notifications || {};
            const digest = new DiscordDigestService({
                sendDiscordMessage: (discordUserId, text) => sendDiscordDm(server, discordUserId, text),
            });
            const result = await digest.sendImmediateDigest({
                discordUserId: notifications.discordUserId,
                symbols: notifications.discordDigestSymbols,
            });
            return res.json({ success: true, ...result });
        } catch (error) {
            console.error('[User] Failed to send Discord digest preview:', error);
            return res.status(500).json({ error: error.message });
        }
    });

    router.post('/api/user/line-binding', (req, res) => {
        try {
            const binding = new LineBindingService().createBinding(req.user.id);
            const bindText = `bind ${binding.code}`;
            return res.json({
                success: true,
                code: binding.code,
                bindText,
                expiresAt: binding.expiresAt,
                deepLinkUrl: createLineDeepLink(bindText),
            });
        } catch (error) {
            console.error('[User] Failed to create LINE binding:', error);
            return res.status(500).json({ error: error.message });
        }
    });

    router.post('/api/user/line-digest/preview', async (req, res) => {
        try {
            const service = getPreferencesService(req);
            const prefs = service.getPreferences();
            const notifications = prefs.notifications || {};
            const digest = new LineDigestService({
                sendLineMessage: (lineUserId, text) => pushLineMessage(lineUserId, text, getLineAccessToken()),
            });
            const result = await digest.sendImmediateDigest({
                lineUserId: notifications.lineUserId,
                symbols: notifications.lineDigestSymbols,
            });
            return res.json({ success: true, ...result });
        } catch (error) {
            console.error('[User] Failed to send LINE digest preview:', error);
            return res.status(500).json({ error: error.message });
        }
    });

    router.delete('/api/user/line-binding', (req, res) => {
        try {
            const service = getPreferencesService(req);
            const prefs = service.getPreferences();
            prefs.notifications.lineUserId = '';
            prefs.notifications.lineLinkedAt = '';
            prefs.notifications.lineDailyDigest = false;
            service.savePreferences(prefs);
            return res.json({ success: true });
        } catch (error) {
            console.error('[User] Failed to unlink LINE:', error);
            return res.status(500).json({ error: error.message });
        }
    });

    return router;
};
