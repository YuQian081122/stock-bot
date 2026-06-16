const crypto = require('crypto');

/** 以 timing-safe 方式比對兩個 Buffer，避免簽章比對時序攻擊。 */
function safeBufferEqual(a, b) {
    if (!Buffer.isBuffer(a) || !Buffer.isBuffer(b)) return false;
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
}

/**
 * 驗證 LINE Webhook 的 X-Line-Signature（HMAC-SHA256 + Base64）。
 * @param {Buffer|string} rawBody - 請求原始 body
 * @param {string} signature - 標頭 x-line-signature
 * @param {string} channelSecret - LINE Channel Secret
 * @returns {boolean}
 */
function verifyLineSignature(rawBody, signature, channelSecret) {
    const secret = String(channelSecret || '').trim();
    const provided = String(signature || '').trim();
    if (!secret || !provided) return false;
    const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody || ''));
    const expected = crypto.createHmac('sha256', secret).update(body).digest('base64');
    return safeBufferEqual(Buffer.from(provided), Buffer.from(expected));
}

/**
 * 將 LINE Webhook JSON 轉成內部統一事件列表（僅文字訊息）。
 * @param {object} payload - LINE events 陣列包裝的 body
 * @returns {Array<{platform, chatId, userId, text, replyToken}>}
 */
function normalizeLineEvents(payload = {}) {
    const events = Array.isArray(payload.events) ? payload.events : [];
    return events
        .filter((event) => event?.type === 'message' && event?.message?.type === 'text')
        .map((event) => {
            const source = event.source || {};
            const chatId = String(source.groupId || source.roomId || source.userId || 'line-unknown');
            const userId = String(source.userId || chatId);
            return {
                platform: 'line',
                chatId,
                userId,
                text: String(event.message?.text || ''),
                replyToken: event.replyToken || '',
                raw: event,
            };
        });
}

/**
 * 使用 LINE Reply API 回覆單則文字（replyToken 一次性，須在時限內使用）。
 */
async function replyLineMessage(replyToken, text, channelAccessToken) {
    const token = String(channelAccessToken || '').trim();
    if (!token || !replyToken) return false;
    const response = await fetch('https://api.line.me/v2/bot/message/reply', {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            replyToken,
            messages: [{ type: 'text', text: String(text || '').slice(0, 4500) }],
        }),
    });
    if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new Error(`LINE reply failed (${response.status}): ${body.slice(0, 200)}`);
    }
    return true;
}

/**
 * 使用 LINE Push API 主動推送訊息給指定 userId（不需 replyToken）。
 */
async function pushLineMessage(lineUserId, text, channelAccessToken) {
    const token = String(channelAccessToken || '').trim();
    const to = String(lineUserId || '').trim();
    if (!token || !to) return false;
    const response = await fetch('https://api.line.me/v2/bot/message/push', {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            to,
            messages: [{ type: 'text', text: String(text || '').slice(0, 4500) }],
        }),
    });
    if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new Error(`LINE push failed (${response.status}): ${body.slice(0, 200)}`);
    }
    return true;
}

module.exports = {
    verifyLineSignature,
    normalizeLineEvents,
    replyLineMessage,
    pushLineMessage,
};
