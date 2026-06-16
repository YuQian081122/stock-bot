const fs = require('fs');
const os = require('os');
const path = require('path');
const { LineBindingService, parseLineBindingText } = require('../src/services/LineBindingService');

describe('LineBindingService', () => {
    let root;

    beforeEach(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'line-bind-'));
    });

    test('generates a short lived binding code and invalidates older codes for the user', () => {
        const service = new LineBindingService({ bindingRoot: root, now: () => new Date('2026-06-15T12:00:00.000Z') });
        const first = service.createBinding('alice');
        const second = service.createBinding('alice');

        expect(first.code).toMatch(/^LINE-[A-Z0-9]{6}$/);
        expect(second.code).toMatch(/^LINE-[A-Z0-9]{6}$/);
        expect(second.code).not.toBe(first.code);
        expect(service.resolveCode(first.code)).toBeNull();
        expect(service.resolveCode(second.code).dashboardUserId).toBe('alice');
    });

    test('binds a LINE user id once and marks the code used', () => {
        const prefsPath = path.join(root, 'users', 'alice', 'preferences', 'settings.json');
        const service = new LineBindingService({
            bindingRoot: path.join(root, 'bindings'),
            userDataRoot: path.join(root, 'users'),
            now: () => new Date('2026-06-15T12:00:00.000Z'),
        });
        const binding = service.createBinding('alice');
        const result = service.bindLineUser(binding.code, 'U1234567890abcdef1234567890abcdef');

        expect(result.success).toBe(true);
        const prefs = JSON.parse(fs.readFileSync(prefsPath, 'utf8'));
        expect(prefs.notifications.lineUserId).toBe('U1234567890abcdef1234567890abcdef');
        expect(service.bindLineUser(binding.code, 'U1234567890abcdef1234567890abcdef').success).toBe(false);
    });

    test('rejects expired binding code', () => {
        let now = new Date('2026-06-15T12:00:00.000Z');
        const service = new LineBindingService({ bindingRoot: root, now: () => now });
        const binding = service.createBinding('alice');
        now = new Date('2026-06-15T12:31:00.000Z');

        expect(service.resolveCode(binding.code)).toBeNull();
    });

    test('parses supported LINE binding messages', () => {
        expect(parseLineBindingText('bind LINE-8K2FQ9')).toBe('LINE-8K2FQ9');
        expect(parseLineBindingText('bind 8K2FQ9')).toBe('LINE-8K2FQ9');
        expect(parseLineBindingText('line LINE-8K2FQ9')).toBe('LINE-8K2FQ9');
        expect(parseLineBindingText('hello')).toBe('');
    });
});
