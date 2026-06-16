const express = require('express');
const { getInvestmentAgentProfileService } = require('../../src/services/InvestmentAgentProfileService');
const { getMemoryFirewallService } = require('../../src/services/MemoryFirewallService');
const { getUserDataPath } = require('../../src/services/UserScopedPaths');
const { buildOperationGuard } = require('../server/security');

module.exports = function registerAgentRoutes(server) {
    const router = express.Router();
    const requireAgentConfigUpdate = buildOperationGuard(server, 'system_config_update');
    const getUserProfileService = (req) => getInvestmentAgentProfileService({
        filePath: getUserDataPath(req.user.id, 'agent', 'profile.json'),
    });
    const getUserFirewallService = (req) => getMemoryFirewallService({
        dataPath: getUserDataPath(req.user.id, 'agent', 'memory-firewall.json'),
    });

    router.get('/api/agent/profile', (req, res) => {
        try {
            const profileService = getUserProfileService(req);
            const firewallService = getUserFirewallService(req);
            return res.json({
                success: true,
                profile: profileService.getProfile(),
                catalog: profileService.getCatalog(),
                firewallStatus: firewallService.getStatus(),
                generatedAt: new Date().toISOString(),
            });
        } catch (error) {
            console.error('[Agent] Failed to read profile:', error);
            return res.status(500).json({ error: error.message });
        }
    });

    router.put('/api/agent/profile', requireAgentConfigUpdate, (req, res) => {
        try {
            const profileService = getUserProfileService(req);
            const firewallService = getUserFirewallService(req);
            const profile = profileService.saveProfile(req.body || {});
            if (profile.memoryFirewallPreset) {
                firewallService.applyPreset(profile.memoryFirewallPreset);
            }
            return res.json({
                success: true,
                profile,
                catalog: profileService.getCatalog(),
                firewallStatus: firewallService.getStatus(),
                generatedAt: new Date().toISOString(),
            });
        } catch (error) {
            console.error('[Agent] Failed to save profile:', error);
            return res.status(400).json({ error: error.message });
        }
    });

    return router;
};
