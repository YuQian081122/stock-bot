const express = require('express');
const {
    normalizeLineEvents,
    replyLineMessage,
    verifyLineSignature,
} = require('../../src/bridges/LineGateway');
const { LineBindingService, parseLineBindingText } = require('../../src/services/LineBindingService');

/**
 * 建立 LINE 專用的 UniversalContext 相容物件：封裝 replyToken 與即時 Reply API 呼叫。
 */
function createLineContext(event, channelAccessToken) {
    let replyText = '';
    let replySent = false;

    async function deliverReply(text) {
        const message = String(text || '').trim();
        if (!message || replySent) return false;

        const replyToken = String(event.replyToken || '').trim();
        const accessToken = String(channelAccessToken || '').trim();
        if (!replyToken || !accessToken) {
            console.warn('[LINE] skip reply: missing replyToken or channel access token');
            return false;
        }

        replySent = true;
        await replyLineMessage(replyToken, message, accessToken);
        return true;
    }

    return {
        platform: 'line',
        isAdmin: false,
        text: event.text,
        messageTime: Date.now(),
        senderName: 'LINE User',
        replyToName: '',
        chatId: event.chatId,
        userId: event.userId,
        disableMemoryRecall: true,
        userScope: {
            platform: 'line',
            userId: event.userId,
            chatId: event.chatId,
        },
        reply: async (text) => {
            replyText = String(text || '');
            try {
                await deliverReply(replyText);
            } catch (error) {
                replySent = false;
                console.error('[LINE] reply failed:', error.message || error);
                throw error;
            }
        },
        getReplyText: () => replyText,
        wasReplySent: () => replySent,
        sendTyping: async () => {},
        getAttachment: async () => null,
        instance: { lineUserId: event.userId },
    };
}

/**
 * 註冊 LINE Webhook 路由：驗簽 → 解析事件 → 綁定碼或轉交 handleUnifiedMessage。
 * @param {import('express').Express} server
 */
module.exports = function registerLineWebhookRoutes(server) {
    const router = express.Router();

    router.post('/', async (req, res) => {
        const ConfigManager = require('../../src/config/index');
        const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));
        const signature = req.headers['x-line-signature'];
        const channelSecret = ConfigManager.CONFIG.LINE_CHANNEL_SECRET || process.env.LINE_CHANNEL_SECRET;
        const channelAccessToken = ConfigManager.CONFIG.LINE_CHANNEL_ACCESS_TOKEN || process.env.LINE_CHANNEL_ACCESS_TOKEN;

        if (!verifyLineSignature(rawBody, signature, channelSecret)) {
            return res.status(401).json({ success: false, error: 'invalid_line_signature' });
        }

        let payload;
        try {
            payload = JSON.parse(rawBody.toString('utf8') || '{}');
        } catch {
            return res.status(400).json({ success: false, error: 'invalid_json' });
        }

        const events = normalizeLineEvents(payload);
        res.json({ success: true, accepted: events.length });

        const index = require('../../index.js');
        const messageHandler =
            (typeof index.handleUnifiedMessage === 'function' && index.handleUnifiedMessage) ||
            (typeof global.handleUnifiedMessage === 'function' && global.handleUnifiedMessage) ||
            null;

        for (const event of events) {
            if (!messageHandler) {
                await replyLineMessage(event.replyToken, '系統尚未完成啟動，請稍後再試。', channelAccessToken).catch(() => {});
                continue;
            }

            const bindingCode = parseLineBindingText(event.text);
            if (bindingCode) {
                const result = new LineBindingService().bindLineUser(bindingCode, event.userId);
                const reply = result.success
                    ? 'LINE binding complete. You can now receive Stock Helper alerts.'
                    : 'LINE binding failed or expired. Please generate a new binding link in Stock Helper.';
                await replyLineMessage(event.replyToken, reply, channelAccessToken).catch((error) => {
                    console.error('[LINE] binding reply failed:', error.message || error);
                });
                continue;
            }

            const lineCtx = createLineContext(event, channelAccessToken);
            try {
                await messageHandler(lineCtx);
                // Fallback for handlers that set reply text synchronously before queue completion.
                if (typeof lineCtx.wasReplySent === 'function' && !lineCtx.wasReplySent() && lineCtx.getReplyText()) {
                    await replyLineMessage(event.replyToken, lineCtx.getReplyText(), channelAccessToken);
                }
            } catch (error) {
                console.error('[LINE] webhook handling failed:', error);
                await replyLineMessage(
                    event.replyToken,
                    `處理失敗：${error.message || String(error)}`,
                    channelAccessToken
                ).catch(() => {});
            }
        }
    });

    return router;
};
