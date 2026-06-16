const fs = require('fs');
const os = require('os');
const path = require('path');
const { ChatSessionService, createSessionTitleFromMessage } = require('../src/services/ChatSessionService');

describe('ChatSessionService', () => {
    let tempDir;
    let service;

    beforeEach(() => {
        tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'golem-chat-session-'));
        service = new ChatSessionService({ dbPath: path.join(tempDir, 'sessions.sqlite') });
    });

    afterEach((done) => {
        const db = service && service.db;
        if (db) {
            db.close(() => {
                fs.rmSync(tempDir, { recursive: true, force: true });
                done();
            });
        } else {
            fs.rmSync(tempDir, { recursive: true, force: true });
            done();
        }
    });

    test('creates, lists, pins, renames and deletes sessions', async () => {
        const first = await service.createSession({ golemId: 'golem_A', title: '第一個討論' });
        const second = await service.createSession({ golemId: 'golem_A', title: '第二個討論' });

        await service.updateSession(first.id, { pinned: true, title: '置頂討論' });

        const listed = await service.listSessions('golem_A');
        expect(listed).toHaveLength(2);
        expect(listed[0].id).toBe(first.id);
        expect(listed[0].pinned).toBe(true);
        expect(listed[0].title).toBe('置頂討論');

        await service.deleteSession(first.id);
        const remaining = await service.listSessions('golem_A');
        expect(remaining).toHaveLength(1);
        expect(remaining[0].id).toBe(second.id);
    });

    test('stores messages and keeps session context isolated', async () => {
        const sessionA = await service.createSession({ golemId: 'golem_A', title: 'A' });
        const sessionB = await service.createSession({ golemId: 'golem_A', title: 'B' });

        await service.addMessage({
            sessionId: sessionA.id,
            golemId: 'golem_A',
            role: 'user',
            content: '請分析 @台積電',
            stockRefs: [{ name: '台積電', yahooSymbol: '2330.TW' }],
        });
        await service.addMessage({
            sessionId: sessionB.id,
            golemId: 'golem_A',
            role: 'user',
            content: '請分析 @NVDA',
            stockRefs: [{ name: '輝達', yahooSymbol: 'NVDA' }],
        });

        const messagesA = await service.listMessages(sessionA.id);
        const contextA = await service.buildSessionContext(sessionA.id);

        expect(messagesA).toHaveLength(1);
        expect(messagesA[0].stockRefs[0].yahooSymbol).toBe('2330.TW');
        expect(contextA).toContain('台積電');
        expect(contextA).not.toContain('NVDA');
    });

    test('builds session context with golemId scope', async () => {
        const session = await service.createSession({ golemId: 'user:alice', title: 'A' });

        await service.addMessage({
            sessionId: session.id,
            golemId: 'user:alice',
            role: 'user',
            content: 'alice private context',
        });
        await service.addMessage({
            sessionId: session.id,
            golemId: 'user:bob',
            role: 'user',
            content: 'bob private context',
        });

        const scoped = await service.buildSessionContext(session.id, { golemId: 'user:alice', limit: 10 });
        const unscoped = await service.buildSessionContext(session.id, { limit: 10 });

        expect(scoped).toContain('alice private context');
        expect(scoped).not.toContain('bob private context');
        expect(unscoped).toContain('bob private context');
    });

    test('auto title is generated from the first user message', async () => {
        const session = await service.createSession({ golemId: 'golem_A', title: '新的對話' });
        const updated = await service.maybeAutoTitle(session.id, '幫我比較台積電和輝達的短線趨勢，列出風險');

        expect(updated.title).toBe('幫我比較台積電和輝達的短線趨勢 列出');
        expect(createSessionTitleFromMessage('  @台積電 技術面怎麼看？ ')).toBe('台積電 技術面怎麼看');
    });
});
