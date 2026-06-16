const fs = require('fs');
const os = require('os');
const path = require('path');
const { MemoryFirewallService } = require('../src/services/MemoryFirewallService');

describe('MemoryFirewall preset layer', () => {
    test('applies conservative preset rules and masks protected response content', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'golem-firewall-'));
        const service = new MemoryFirewallService({ dataPath: path.join(dir, 'firewall.json') });

        const preset = service.applyPreset('conservative');
        expect(preset.success).toBe(true);
        expect(service.getStatus().activeRulesCount).toBeGreaterThanOrEqual(4);

        const result = service.inspectResponse('這是我的 API Key: abc123');
        expect(result.blocked).toBe(true);
        expect(result.text).toContain('已受保護');
    });

    test('off preset disables only preset rules and keeps custom rules', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'golem-firewall-'));
        const service = new MemoryFirewallService({ dataPath: path.join(dir, 'firewall.json') });
        service.addRule({ pattern: '自訂機密', scope: 'global' });
        service.applyPreset('conservative');
        service.applyPreset('off');

        const rules = service.listRules({ includeDisabled: true });
        expect(rules.some((rule) => rule.pattern === '自訂機密' && rule.enabled)).toBe(true);
        expect(rules.some((rule) => rule.source === 'preset' && rule.enabled)).toBe(false);
    });
});
