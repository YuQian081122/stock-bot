const express = require('express');
const fs = require('fs');
const path = require('path');
const { getChatSessionService } = require('../../src/services/ChatSessionService');
const {
    getInvestmentAgentProfileService,
    normalizeAgentProfile,
} = require('../../src/services/InvestmentAgentProfileService');
const { UserAiSettingsService } = require('../../src/services/UserAiSettingsService');
const { getUserDataPath, getUserScopedGolemId } = require('../../src/services/UserScopedPaths');
const { getAiRoutingService } = require('../../src/services/AiRoutingService');
const { classifyChatPromptScope } = require('../../src/services/ChatPromptScopeService');
const { assembleWebChatTurn } = require('../../src/services/ChatContextAssembler');

module.exports = function(server) {
    const router = express.Router();
    const chatSessions = getChatSessionService();

    const resolveConvoManager = (instance) => instance?.convoManager || instance?.conversationManager || null;
    const getUserAgentProfileService = (req) => getInvestmentAgentProfileService({
        filePath: getUserDataPath(req.user.id, 'agent', 'profile.json'),
    });
    const getUserAiSettingsService = (req) => new UserAiSettingsService({
        filePath: getUserDataPath(req.user.id, 'ai', 'settings.json'),
    });
    const assertOwnedSession = async (req, sessionId) => {
        const golemId = getUserScopedGolemId(req);
        const session = await chatSessions.getSession(sessionId);
        if (!session || session.deleted || session.golemId !== golemId) {
            const error = new Error('找不到這個聊天室');
            error.statusCode = 404;
            throw error;
        }
        return { session, golemId };
    };

    router.get('/api/chat/sessions', async (req, res) => {
        try {
            const golemId = getUserScopedGolemId(req);
            const sessions = await chatSessions.listSessions(golemId);
            return res.json({ success: true, sessions });
        } catch (e) {
            console.error('Failed to list chat sessions:', e);
            return res.status(500).json({ error: e.message });
        }
    });

    router.post('/api/chat/sessions', async (req, res) => {
        try {
            const { title } = req.body || {};
            const golemId = getUserScopedGolemId(req);
            const session = await chatSessions.createSession({ golemId, title: title || '新的對話' });
            return res.json({ success: true, session });
        } catch (e) {
            console.error('Failed to create chat session:', e);
            return res.status(500).json({ error: e.message });
        }
    });

    router.put('/api/chat/sessions/:id', async (req, res) => {
        try {
            await assertOwnedSession(req, req.params.id);
            const session = await chatSessions.updateSession(req.params.id, req.body || {});
            return res.json({ success: true, session });
        } catch (e) {
            console.error('Failed to update chat session:', e);
            const status = e && e.message === 'Session not found' ? 404 : 500;
            return res.status(status).json({ error: e.message });
        }
    });

    router.delete('/api/chat/sessions/:id', async (req, res) => {
        try {
            await assertOwnedSession(req, req.params.id);
            await chatSessions.deleteSession(req.params.id);
            return res.json({ success: true });
        } catch (e) {
            console.error('Failed to delete chat session:', e);
            return res.status(500).json({ error: e.message });
        }
    });

    router.get('/api/chat/sessions/:id/messages', async (req, res) => {
        try {
            await assertOwnedSession(req, req.params.id);
            const messages = await chatSessions.listMessages(req.params.id, {
                limit: req.query.limit ? Number(req.query.limit) : 200,
            });
            return res.json({ success: true, messages });
        } catch (e) {
            console.error('Failed to list chat messages:', e);
            return res.status(500).json({ error: e.message });
        }
    });

    router.post('/api/chat', async (req, res) => {
        try {
            const {
                message,
                displayMessage,
                attachment: attachmentData,
                sessionId,
                stockRefs,
                agentMode,
                memoryDepth,
                enabledCapabilities,
                capabilityHints,
            } = req.body || {};
            const golemId = getUserScopedGolemId(req);

            if (!displayMessage && !message && !attachmentData) {
                return res.status(400).json({ error: '請輸入訊息或附件' });
            }
            if (sessionId) await assertOwnedSession(req, sessionId);

            const index = require('../../index.js');
            const dashboardMessageHandler =
                (typeof index.handleDashboardMessage === 'function' && index.handleDashboardMessage) ||
                (typeof index.handleUnifiedMessage === 'function' && index.handleUnifiedMessage) ||
                (typeof global.handleDashboardMessage === 'function' && global.handleDashboardMessage) ||
                null;

            if (!dashboardMessageHandler) {
                return res.status(503).json({ error: 'Dashboard message handler not ready' });
            }

            let finalMimeType = attachmentData ? attachmentData.mimeType : null;
            if (attachmentData && !finalMimeType && attachmentData.url) {
                const ext = String(attachmentData.url).split('.').pop().toLowerCase();
                const mimeMap = {
                    jpg: 'image/jpeg',
                    jpeg: 'image/jpeg',
                    png: 'image/png',
                    gif: 'image/gif',
                    webp: 'image/webp',
                    pdf: 'application/pdf',
                    txt: 'text/plain',
                    md: 'text/markdown',
                    sh: 'text/x-sh',
                    js: 'text/javascript',
                };
                finalMimeType = mimeMap[ext] || 'application/octet-stream';
            }

            const attachment = attachmentData ? {
                isNative: true,
                path: attachmentData.path,
                url: attachmentData.url,
                mimeType: finalMimeType || 'application/octet-stream',
            } : null;

            if (attachment && attachment.path) {
                const uploadRoot = path.resolve(process.cwd(), 'data', 'temp_uploads');
                const resolvedPath = path.resolve(String(attachment.path));
                const isInsideUploadDir = resolvedPath === uploadRoot || resolvedPath.startsWith(`${uploadRoot}${path.sep}`);
                if (!isInsideUploadDir || !fs.existsSync(resolvedPath)) {
                    return res.status(400).json({ error: 'Invalid attachment path' });
                }
                attachment.path = resolvedPath;
            }

            const session = await chatSessions.ensureSession({ sessionId, golemId, title: '新的對話' });
            const stockRefsPayload = Array.isArray(stockRefs) ? stockRefs : [];
            const displayText = String(displayMessage || message || '').trim();
            const promptScope = classifyChatPromptScope(displayText, stockRefsPayload);
            const agentProfileService = getUserAgentProfileService(req);
            const userAiSettings = getUserAiSettingsService(req);
            const agentProfile = normalizeAgentProfile({
                ...agentProfileService.getProfile(),
                ...(agentMode ? { agentMode } : {}),
                ...(memoryDepth ? { memoryDepth } : {}),
                ...(Array.isArray(enabledCapabilities) ? { enabledCapabilities } : {}),
            });
            const chatTurnPackage = await assembleWebChatTurn({
                displayMessage: displayText,
                stockRefs: stockRefsPayload,
                agentProfile,
                promptScope,
                sessionId: session.id,
                golemId,
                capabilityHints: Array.isArray(capabilityHints) ? capabilityHints : [],
            });
            const agentMeta = {
                agentMode: agentProfile.agentMode,
                agentModeLabel: agentProfile.statusSummary.agentModeLabel,
                memoryDepth: agentProfile.memoryDepth,
                memoryDepthLabel: agentProfile.statusSummary.memoryDepthLabel,
                enabledCapabilities: agentProfile.enabledCapabilities,
                enabledCapabilityLabels: agentProfile.statusSummary.enabledCapabilityLabels,
                stockRefs: stockRefsPayload,
                firewallHits: 0,
                promptScope: {
                    intent: chatTurnPackage.meta.intent,
                    investmentScoped: chatTurnPackage.meta.investmentScoped,
                    includeSessionHistory: chatTurnPackage.meta.includeSessionHistory,
                    verbosity: chatTurnPackage.meta.verbosity,
                },
                aiRouting: {
                    preferredSource: userAiSettings.toBrainConfig().source === 'user' ? 'user-api' : 'site-gemini-pool',
                    summary: getAiRoutingService().getSummary(),
                },
            };

            await chatSessions.addMessage({
                sessionId: session.id,
                golemId,
                role: 'user',
                content: displayText || (attachment ? '[附件]' : ''),
                attachments: attachment ? [{ url: attachment.url, path: attachment.path, mimeType: attachment.mimeType }] : [],
                stockRefs: stockRefsPayload,
            });
            const titledSession = await chatSessions.maybeAutoTitle(session.id, displayText || '');

            const mockContext = {
                platform: 'web',
                isAdmin: req.user?.isAdmin === true,
                text: displayText,
                chatTurnPackage,
                messageTime: Date.now(),
                senderName: 'User',
                replyToName: '',
                chatId: `web-dashboard:${session.id}`,
                reply: async (text, options) => {
                    let payloadType = 'agent';
                    let actionData = null;

                    if (options && options.reply_markup && options.reply_markup.inline_keyboard) {
                        payloadType = 'approval';
                        actionData = options.reply_markup.inline_keyboard[0];
                    }

                    server.broadcastLog({
                        time: new Date().toLocaleTimeString('zh-TW', { hour12: false }),
                        msg: `[${golemId}] ${text}`,
                        type: payloadType,
                        raw: text,
                        actionData,
                        golemId,
                        sessionId: session.id,
                    });

                    await chatSessions.addMessage({
                        sessionId: session.id,
                        golemId,
                        role: payloadType === 'approval' ? 'system' : 'assistant',
                        content: String(text || ''),
                        stockRefs: stockRefsPayload,
                    }).catch((err) => {
                        console.warn('[WebServer] Failed to persist chat reply:', err.message);
                    });
                },
                sendTyping: async () => {},
                getAttachment: async () => attachment,
                instance: { username: golemId },
                aiApiConfig: userAiSettings.toBrainConfig(),
                disableMemoryRecall: true,
                userScope: {
                    userId: req.user.id,
                    username: req.user.username,
                    golemId,
                    sessionId: session.id,
                },
            };

            server.broadcastLog({
                time: new Date().toLocaleTimeString(),
                msg: `[User] ${displayText || (attachment ? '[附件]' : '')}`,
                type: 'agent',
                raw: `[User] ${displayText || '[附件]'}`,
                golemId,
                sessionId: session.id,
                attachment: attachment ? { url: attachment.url, mimeType: attachment.mimeType } : null,
            });

            server.broadcastLog({
                time: new Date().toLocaleTimeString(),
                msg: `[${golemId}] ...`,
                type: 'thinking',
                raw: '...',
                golemId,
                sessionId: session.id,
            });

            dashboardMessageHandler(mockContext, golemId).catch((exp) => {
                console.error('[WebServer] Direct chat error:', exp);
            });

            return res.json({ success: true, session: titledSession || session, agentMeta });
        } catch (e) {
            console.error('Failed to send chat message:', e);
            return res.status(500).json({ error: e.message });
        }
    });

    router.post('/api/chat/callback', async (req, res) => {
        try {
            const { callback_data } = req.body || {};
            const golemId = getUserScopedGolemId(req);
            const userAiSettings = getUserAiSettingsService(req);
            if (!callback_data) {
                return res.status(400).json({ error: 'Missing callback_data' });
            }

            const index = require('../../index.js');
            const mockContext = {
                platform: 'web',
                isAdmin: req.user?.isAdmin === true,
                data: callback_data,
                messageTime: Date.now(),
                senderName: 'User',
                replyToName: '',
                chatId: 'web-dashboard',
                reply: async (text, options) => {
                    let payloadType = 'agent';
                    let actionData = null;
                    if (options && options.reply_markup && options.reply_markup.inline_keyboard) {
                        payloadType = 'approval';
                        actionData = options.reply_markup.inline_keyboard[0];
                    }
                    server.broadcastLog({
                        time: new Date().toLocaleTimeString('zh-TW', { hour12: false }),
                        msg: `[${golemId}] ${text}`,
                        type: payloadType,
                        raw: text,
                        actionData,
                        golemId,
                    });
                },
                answerCallbackQuery: async () => {},
                sendTyping: async () => {},
                instance: { username: golemId },
                aiApiConfig: userAiSettings.toBrainConfig(),
                disableMemoryRecall: true,
                userScope: {
                    userId: req.user.id,
                    username: req.user.username,
                    golemId,
                },
            };

            let translatedMsg = callback_data;
            let displayType = 'agent';
            if (callback_data.includes('_')) {
                const [action, taskId] = callback_data.split('_');
                const isApprove = action === 'APPROVE';
                const isDeny = action === 'DENY';
                if (isApprove || isDeny) {
                    translatedMsg = isApprove ? '已核准操作' : '已拒絕操作';
                    try {
                        const instance = index.getOrCreateGolem ? index.getOrCreateGolem(golemId) : null;
                        const task = instance?.controller?.pendingTasks?.get(taskId);
                        const step = task?.steps?.[task.nextIndex];
                        const cmd = step?.cmd || step?.parameter || step?.command || '';
                        if (cmd) translatedMsg += `: \`${cmd.length > 50 ? `${cmd.substring(0, 47)}...` : cmd}\``;
                    } catch (err) {
                        console.warn('[WebServer] Failed to inspect pending task:', err.message);
                    }
                }
            }

            server.broadcastLog({
                time: new Date().toLocaleTimeString(),
                msg: `[WebUser] ${translatedMsg}`,
                type: displayType,
                raw: `[User] ${translatedMsg}`,
                golemId,
            });

            server.broadcastLog({
                time: new Date().toLocaleTimeString(),
                msg: `[${golemId}] ...`,
                type: 'thinking',
                raw: '...',
                golemId,
            });

            setTimeout(() => {
                const callbackHandler =
                    (typeof index.handleUnifiedCallback === 'function' && index.handleUnifiedCallback) ||
                    (typeof global.handleUnifiedCallback === 'function' && global.handleUnifiedCallback) ||
                    null;

                if (callbackHandler) {
                    callbackHandler(mockContext, callback_data, golemId).catch(console.error);
                } else {
                    console.error('[WebServer] handleUnifiedCallback not found in index.js exports or global');
                }
            }, 100);

            return res.json({ success: true });
        } catch (e) {
            console.error('Failed to send callback query:', e);
            return res.status(500).json({ error: e.message });
        }
    });

    router.get('/api/chat/history', (req, res) => {
        try {
            const golemId = getUserScopedGolemId(req);
            if (!golemId) return res.status(400).json({ error: 'golemId required' });
            const history = server.chatHistory ? (server.chatHistory.get(golemId) || []) : [];
            return res.json({ success: true, history });
        } catch (e) {
            console.error('Failed to fetch chat history:', e);
            return res.status(500).json({ error: e.message });
        }
    });

    router.get('/api/commands', (req, res) => {
        try {
            const commandsPath = require.resolve('../../src/config/commands.js');
            delete require.cache[commandsPath];
            const commands = require(commandsPath);
            return res.json({ success: true, commands });
        } catch (e) {
            console.error('Failed to fetch commands:', e);
            return res.status(500).json({ error: e.message });
        }
    });

    router.get('/api/metacognition/stats', async (req, res) => {
        try {
            const golemId = getUserScopedGolemId(req);
            if (!golemId) return res.status(400).json({ error: 'golemId required' });
            const index = require('../../index.js');
            const instance = index.getOrCreateGolem ? index.getOrCreateGolem(golemId) : null;
            const convoManager = resolveConvoManager(instance);
            if (!convoManager || !convoManager.confidenceTracker) {
                return res.status(404).json({ error: 'ConfidenceTracker not found for this golem instance' });
            }
            const stats = await convoManager.confidenceTracker.getStats();
            return res.json({ success: true, stats });
        } catch (e) {
            console.error('Failed to fetch metacognition stats:', e);
            return res.status(500).json({ error: e.message });
        }
    });

    router.get('/api/metacognition/history', async (req, res) => {
        try {
            const { limit } = req.query;
            const golemId = getUserScopedGolemId(req);
            const index = require('../../index.js');
            const instance = index.getOrCreateGolem ? index.getOrCreateGolem(golemId) : null;
            const convoManager = resolveConvoManager(instance);
            if (!convoManager || !convoManager.confidenceTracker) {
                return res.status(404).json({ error: 'ConfidenceTracker not found for this golem instance' });
            }
            const rawLimit = limit ? parseInt(limit, 10) : 20;
            const parsedLimit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(rawLimit, 500)) : 20;
            const history = await convoManager.confidenceTracker.getHistory(parsedLimit);
            return res.json({ success: true, history });
        } catch (e) {
            console.error('Failed to fetch metacognition history:', e);
            return res.status(500).json({ error: e.message });
        }
    });

    return router;
};



