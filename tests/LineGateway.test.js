const crypto = require('crypto');
const {
    verifyLineSignature,
    normalizeLineEvents,
    pushLineMessage,
} = require('../src/bridges/LineGateway');

describe('LineGateway', () => {
    test('verifyLineSignature accepts a valid LINE signature', () => {
        const body = Buffer.from(JSON.stringify({ events: [] }));
        const secret = 'line-secret';
        const signature = crypto.createHmac('sha256', secret).update(body).digest('base64');

        expect(verifyLineSignature(body, signature, secret)).toBe(true);
    });

    test('verifyLineSignature rejects invalid or missing inputs', () => {
        expect(verifyLineSignature(Buffer.from('{}'), 'bad', 'line-secret')).toBe(false);
        expect(verifyLineSignature(Buffer.from('{}'), '', 'line-secret')).toBe(false);
        expect(verifyLineSignature(Buffer.from('{}'), 'bad', '')).toBe(false);
    });

    test('normalizeLineEvents creates platform-neutral message contexts', () => {
        const events = normalizeLineEvents({
            events: [
                {
                    type: 'message',
                    replyToken: 'reply-token',
                    source: { type: 'user', userId: 'user-1' },
                    message: { type: 'text', text: '查詢台積電' },
                },
                { type: 'follow', source: { userId: 'user-2' } },
            ],
        });

        expect(events).toEqual([
            {
                platform: 'line',
                chatId: 'user-1',
                userId: 'user-1',
                text: '查詢台積電',
                replyToken: 'reply-token',
                raw: expect.any(Object),
            },
        ]);
    });

    test('pushLineMessage sends a LINE push request', async () => {
        const originalFetch = global.fetch;
        global.fetch = jest.fn().mockResolvedValue({ ok: true });
        try {
            await expect(pushLineMessage('U1234567890abcdef1234567890abcdef', 'hello', 'token')).resolves.toBe(true);
            expect(global.fetch).toHaveBeenCalledWith(
                'https://api.line.me/v2/bot/message/push',
                expect.objectContaining({
                    method: 'POST',
                    headers: expect.objectContaining({ Authorization: 'Bearer token' }),
                })
            );
        } finally {
            global.fetch = originalFetch;
        }
    });
});
